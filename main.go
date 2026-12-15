package main

import (
	"context"
	"database/sql"
	"embed"
	"encoding/json"
	"io/fs"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"

	laravel "go.laravel.com"
	"go.laravel.com/config"
	"go.laravel.com/inertia"
	"go.laravel.com/middleware"
	"go.laravel.com/routing"
	"go.laravel.com/web"
)

//go:embed resources/views
var pages embed.FS

type shelf struct {
	db              *sql.DB
	defaultProvider string
	providers       map[string]provider
	scanning        chan struct{}
	pairing         phoneAccess
}

func main() {
	db, err := sql.Open("pgx", os.Getenv("SHELF_DB"))
	must(err)
	defer db.Close()
	db.SetMaxOpenConns(6)
	_, err = db.Exec(schema + wishSchema + accountSchema + artworkSchema + marketplaceSchema + notificationSchema + valuationSchema + pinSchema + trackingSchema + inventorySchema)
	must(err)
	if len(os.Args) > 1 && os.Args[1] == "set-password" {
		must(setPassword(db))
		return
	}
	must(initNotifications(db))
	account := &account{db: db}
	selected, all, err := providers()
	must(err)
	s := &shelf{db: db, defaultProvider: selected, providers: all, scanning: make(chan struct{}, 1)}
	host := os.Getenv("SHELF_HOST")
	hosted := host != ""
	addr := "127.0.0.1:7480"
	trusted := []string{"localhost", "127.0.0.1", lanIP().String()}
	if hosted {
		addr = ":7480"
		trusted = []string{host}
	} else {
		host = addr
	}
	views, _ := fs.Sub(pages, "resources/views")
	app, err := laravel.New(laravel.Options{
		Views: views,
		Middleware: func(m *laravel.Middleware, _ *config.Config) {
			m.Global.Replace(middleware.TrustHosts{Hosts: trusted})
			m.Web.Append(inertia.Middleware{})
		},
		Routes: laravel.Routes{Web: func(r *routing.Router, _ *config.Config) {
			r.Get("/", func(req *web.Request) *web.Response {
				var username string
				if hosted {
					var err error
					username, err = account.username(req.Request)
					if err != nil {
						return web.Fail(err)
					}
					if username == "" {
						return inertia.Render("Login", inertia.Props{})
					}
				}
				books, err := s.list(req.Context())
				if err != nil {
					return web.Fail(err)
				}
				var region string
				var value valuation
				var pins shelfPins
				if err := db.QueryRowContext(req.Context(), "SELECT marketplace,valuation,pins FROM shelf_preferences WHERE singleton").Scan(&region, &value, &pins); err != nil {
					return web.Fail(err)
				}
				return inertia.Render("Library", inertia.Props{
					"pins": pins, "valuation": value, "marketplace": region, "marketplaces": marketplaces,
					"books": books, "providers": s.providers, "defaultProvider": s.defaultProvider,
					"username": username, "hosted": hosted, "desktop": !hosted && req.TLS == nil,
				})
			})
		}},
	})
	must(err)
	defer app.Close()
	mux := http.NewServeMux()
	mux.Handle("GET /{$}", app)
	api := http.NewServeMux()
	if hosted {
		mux.HandleFunc("GET /api/mobile/info", func(w http.ResponseWriter, _ *http.Request) {
			reply(w, http.StatusOK, map[string]any{"app": "manga-shelf", "version": 1})
		})
		mux.HandleFunc("POST /api/login", account.authenticate)
		api.HandleFunc("POST /api/password", account.authenticate)
		api.HandleFunc("POST /api/logout", account.logout)
		mux.Handle("/api/", account.protect(api))
	} else {
		mux.Handle("/api/", api)
	}
	for _, method := range []string{"GET", "PUT", "DELETE"} {
		api.HandleFunc(method+" /api/notifications", s.notifications)
	}
	api.HandleFunc("GET /api/tracking", s.tracking)
	api.HandleFunc("PUT /api/books/{id}/tracking", s.saveTracking)
	api.HandleFunc("GET /api/inventory", s.inventory)
	api.HandleFunc("PUT /api/inventory", s.inventory)
	api.HandleFunc("GET /api/pins", s.pins)
	api.HandleFunc("PUT /api/pins", s.pins)
	api.HandleFunc("GET /api/marketplace", s.marketplace)
	api.HandleFunc("PUT /api/marketplace", s.marketplace)
	api.HandleFunc("GET /api/books", s.library)
	api.HandleFunc("GET /api/wishlist", s.wishes)
	api.HandleFunc("GET /api/wishlist/{id}/cover", s.wishCover)
	api.HandleFunc("POST /api/wishlist", s.addWish)
	api.HandleFunc("DELETE /api/wishlist/{id}", s.removeWish)
	api.HandleFunc("PUT /api/valuation", s.saveValuation)
	api.HandleFunc("GET /api/export", s.exportBooks)
	api.HandleFunc("POST /api/import", s.importBooks)
	api.HandleFunc("POST /api/books", logOperation("save", s.save))
	api.HandleFunc("PUT /api/books/{id}", s.update)
	api.HandleFunc("PUT /api/books/{id}/isbn", s.attachISBN)
	api.HandleFunc("DELETE /api/books/{id}", s.remove)
	api.HandleFunc("PUT /api/books/{id}/collection", s.organize)
	api.HandleFunc("POST /api/books/{id}/retry-cover", s.retryCover)
	api.HandleFunc("POST /api/books/{id}/check", s.check)
	for _, method := range []string{"GET", "PUT", "DELETE"} {
		api.HandleFunc(method+" /api/books/{id}/cover", s.cover)
	}
	api.HandleFunc("GET /api/suggest", s.suggest)
	api.HandleFunc("GET /api/isbn/{isbn}", logOperation("isbn", s.lookup))
	api.HandleFunc("POST /api/scan", s.scan)
	if !hosted {
		mux.HandleFunc("POST /api/pair", s.pairing.start(mux))
		mux.HandleFunc("POST /api/revoke", s.pairing.revoke)
	}
	mux.Handle("/", http.FileServer(http.Dir("public")))
	go s.notificationWorker(context.Background())
	go s.artworkWorker(context.Background())
	go s.releaseWorker(context.Background())
	log.Println("Manga Shelf listening on", addr)
	must(server(addr, secure(mux, host)).ListenAndServe())
}
func server(addr string, h http.Handler) *http.Server {
	return &http.Server{Addr: addr, Handler: h, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 40 * time.Second, WriteTimeout: 130 * time.Second, IdleTimeout: 60 * time.Second}
}
func secure(next http.Handler, host string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Cache-Control", "no-store")
		scripts := "'self' 'wasm-unsafe-eval'"
		if r.TLS != nil {
			// Only the self-signed local phone pairing page uses a bootstrap script.
			scripts += " 'unsafe-inline'"
		}
		w.Header().Set("Content-Security-Policy", "default-src 'self'; font-src 'self' data:; img-src 'self' blob: data: https://covers.openlibrary.org https://archive.org https://*.archive.org https://dw9to29mmj727.cloudfront.net https://www.normaeditorial.com https://www.editorialivrea.com https://images.yenpress.com https://images.penguinrandomhouse.com; script-src "+scripts+"; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
		if (r.Host != host && !(host == "127.0.0.1:7480" && r.Host == "localhost:7480")) || (r.Method != "GET" && r.Method != "HEAD" && r.Header.Get("X-Shelf") != "1") || r.Header.Get("Sec-Fetch-Site") == "cross-site" && strings.HasPrefix(r.URL.Path, "/api/") {
			problem(w, 403, "Open Manga Shelf directly and try again.")
			return
		}
		next.ServeHTTP(w, r)
	})
}
func must(err error) {
	if err != nil {
		log.Fatal(err)
	}
}
func reply(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}
func problem(w http.ResponseWriter, status int, msg string) {
	reply(w, status, map[string]string{"error": msg})
}
func (s *shelf) library(w http.ResponseWriter, r *http.Request) {
	b, err := s.list(r.Context())
	if err != nil {
		problem(w, 500, "Could not load your library.")
		return
	}
	reply(w, 200, b)
}
func (s *shelf) list(ctx context.Context) ([]Book, error) {
	rows, err := s.db.QueryContext(ctx, groupedBooks+`SELECT id,v.title,volume,v.edition,coalesce(nullif(g.effective,v.edition),''),isbn,v.language,v.kind,v.binding,coalesce(c.label,''),coalesce(c.genre,''),coalesce(c.rating,''),coalesce(v.artwork_url,''),CASE WHEN v.cover IS NOT NULL THEN v.cover_version ELSE 0 END,v.artwork IS NOT NULL, coalesce(v.artwork_url LIKE 'https://covers.openlibrary.org/%',false),
 CASE WHEN v.artwork IS NULL AND v.cover IS NULL AND v.next_lookup>now() THEN coalesce(nullif(v.lookup_issue,''),'unmatched') ELSE '' END, coalesce(extract(epoch from v.next_lookup)::bigint,0),
 CASE WHEN row_number() OVER (PARTITION BY lower(v.title),lower(g.effective),v.language,v.kind ORDER BY id DESC)=1 THEN c.report END
 FROM volumes v JOIN grouped g USING (id) LEFT JOIN collections c ON (lower(v.title),lower(g.effective),v.language,v.kind)=(c.title,c.edition,c.language,c.kind) ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	books := []Book{}
	for rows.Next() {
		var b Book
		var data []byte
		if err := rows.Scan(&b.ID, &b.Title, &b.Volume, &b.Edition, &b.Inferred, &b.ISBN, &b.Language, &b.Kind, &b.Binding, &b.Label, &b.Genre, &b.Rating, &b.artworkURL, &b.Cover, &b.Artwork, &b.FallbackArt, &b.LookupIssue, &b.RetryAt, &data); err != nil {
			return nil, err
		}
		if len(data) > 0 {
			if err := json.Unmarshal(data, &b.Report); err != nil {
				return nil, err
			}
		}
		b.Standalone = b.Volume == ""
		books = append(books, b)
	}
	return books, rows.Err()
}

// Log only the operation name, result and timing. Never log codes, bodies or headers.
type operationResponse struct {
	http.ResponseWriter
	code int
}

func (w *operationResponse) WriteHeader(code int) { w.code = code; w.ResponseWriter.WriteHeader(code) }
func logOperation(op string, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		out := &operationResponse{ResponseWriter: w, code: 200}
		next(out, r)
		log.Printf("operation=%s status=%d elapsed_ms=%d", op, out.code, time.Since(start).Milliseconds())
	}
}
