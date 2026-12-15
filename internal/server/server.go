package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"io/fs"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"app/internal/assistant"
	"app/internal/library"

	_ "github.com/jackc/pgx/v5/stdlib"
	laravel "go.laravel.com"
	"go.laravel.com/config"
	"go.laravel.com/inertia"
	"go.laravel.com/middleware"
	"go.laravel.com/routing"
	"go.laravel.com/web"
)

type shelf struct {
	library.Store
	defaultProvider string
	providers       map[string]provider
	scanning        chan struct{}
	asking          chan struct{}
	assistant       assistant.Provider
	pairing         phoneAccess
	checks          releaseJobs
	pieceChanges    collectibleChanges
}

// OpenDatabase prepares the schema for the web app and account provisioning.
func OpenDatabase(dsn string) (*sql.DB, error) {
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(6)
	_, err = db.Exec(schema + wishSchema + accountSchema + artworkSchema + marketplaceSchema + notificationSchema + valuationSchema + pinSchema + trackingSchema + inventorySchema + collectibleSchema)
	if err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func Run(db *sql.DB, views fs.FS) error {
	if err := initNotifications(db); err != nil {
		return err
	}
	account := &account{db: db}
	selected, all, err := providers()
	if err != nil {
		return err
	}
	chat, err := configuredAssistant()
	if err != nil {
		return err
	}
	s := &shelf{assistant: chat, Store: library.Store{DB: db}, defaultProvider: selected, providers: all, scanning: make(chan struct{}, 1), asking: make(chan struct{}, 1)}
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
				books, err := s.Books(req.Context())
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
					"assistantModel": chat.Model, "books": books, "providers": s.providers, "defaultProvider": s.defaultProvider,
					"username": username, "hosted": hosted, "desktop": !hosted && req.TLS == nil,
				})
			})
		}},
	})
	if err != nil {
		return err
	}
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
	api.HandleFunc("GET /api/collectibles", s.collectibles)
	api.HandleFunc("GET /api/collectibles/changes", s.pieceChanges.wait)
	api.HandleFunc("POST /api/collectibles", s.changeCollectible)
	api.HandleFunc("POST /api/collectibles/batch", s.batchCollectibles)
	api.HandleFunc("PUT /api/collectibles/{id}", s.changeCollectible)
	api.HandleFunc("DELETE /api/collectibles/{id}", s.changeCollectible)
	api.HandleFunc("GET /api/collectibles/{id}/photo", s.collectiblePhoto)
	api.HandleFunc("GET /api/collectibles/search", searchCollectibles)
	api.HandleFunc("POST /api/collectibles/research", s.researchCollectible)
	api.HandleFunc("GET /api/collectibles/art", collectibleArt)
	api.HandleFunc("GET /api/inventory", s.inventory)
	api.HandleFunc("PUT /api/inventory", s.inventory)
	api.HandleFunc("GET /api/pins", s.pins)
	api.HandleFunc("PUT /api/pins", s.pins)
	api.HandleFunc("GET /api/marketplace", s.marketplace)
	api.HandleFunc("PUT /api/marketplace", s.marketplace)
	api.HandleFunc("GET /api/books", s.library)
	api.HandleFunc("GET /api/books/{id}/description", s.description)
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
	api.HandleFunc("GET /api/books/{id}/check-status", s.releaseStatus)
	for _, method := range []string{"GET", "PUT", "DELETE"} {
		api.HandleFunc(method+" /api/books/{id}/cover", s.cover)
	}
	api.HandleFunc("GET /api/suggest", logOperation("suggest", s.suggest))
	api.HandleFunc("GET /api/isbn/{isbn}", logOperation("isbn", s.lookup))
	api.HandleFunc("POST /api/scan", s.scan)
	api.HandleFunc("POST /api/assistant", s.ask)
	if !hosted {
		mux.HandleFunc("POST /api/pair", s.pairing.start(mux))
		mux.HandleFunc("POST /api/revoke", s.pairing.revoke)
	}
	mux.Handle("/", http.FileServer(http.Dir("public")))
	go s.notificationWorker(context.Background())
	go s.artworkWorker(context.Background())
	go s.releaseWorker(context.Background())
	log.Println("Manga Shelf listening on", addr)
	return server(addr, secure(mux, host)).ListenAndServe()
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

func reply(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}

func problem(w http.ResponseWriter, status int, msg string) {
	reply(w, status, map[string]string{"error": msg})
}

func (s *shelf) library(w http.ResponseWriter, r *http.Request) {
	b, err := s.Books(r.Context())
	if err != nil {
		problem(w, 500, "Could not load your library.")
		return
	}
	reply(w, 200, b)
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
