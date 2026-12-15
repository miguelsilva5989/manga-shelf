package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	_ "golang.org/x/image/webp"
	"image"
	_ "image/jpeg"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// Catalog downloads are separate from photos. Invalidate only the catalog
// copy when a book's identifying fields change.
const artworkSchema = `
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS artwork bytea;
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS artwork_url text;
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS next_lookup timestamptz;
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS lookup_issue text NOT NULL DEFAULT '';
`

func allowedArtwork(u *url.URL) bool {
	if u.Scheme != "https" || u.User != nil || u.Port() != "" {
		return false
	}
	switch u.Host {
	case "www.editorialivrea.com", "covers.openlibrary.org", "dw9to29mmj727.cloudfront.net", "www.normaeditorial.com", "images.penguinrandomhouse.com", "images.yenpress.com", "archive.org":
		return true
	}
	return strings.HasSuffix(u.Host, ".archive.org")
}

var artClient = &http.Client{Timeout: 14 * time.Second, CheckRedirect: func(r *http.Request, via []*http.Request) error {
	if len(via) > 4 || !allowedArtwork(r.URL) {
		return http.ErrUseLastResponse
	}
	return nil
}}

func fetchJacket(ctx context.Context, address string) []byte {
	req, err := http.NewRequestWithContext(ctx, "GET", address, nil)
	if err != nil || !allowedArtwork(req.URL) {
		return nil
	}
	req.Header.Set("User-Agent", "MangaShelf/1.0 (personal cover cache)")
	resp, err := artClient.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width < 70 || cfg.Height < 100 || cfg.Height < cfg.Width || cfg.Width > 2400 || cfg.Height > 3200 {
		return nil
	}
	if format != "jpeg" && format != "webp" {
		return nil
	}
	if _, _, err = image.Decode(bytes.NewReader(data)); err != nil {
		return nil
	}
	return data
}

type jacketIndex map[string][]string
type jacketResult struct {
	Docs []struct {
		Subject  []string
		Editions struct {
			Docs []struct {
				Title          string
				Publisher      []string
				Language, ISBN []string
				Cover          int64 `json:"cover_i"`
			}
		}
	}
}

var coverSuffix = regexp.MustCompile(`(?i)^(.*?)(?:[\s,:-]+)(?:(?:vol(?:ume|umen)?|tomo|n[º°o]?)\.?\s*|#)?([0-9]{1,4})$`)

func indexedArt(result jacketResult, title, lang string) jacketIndex {
	index := jacketIndex{}
	wanted := slug(title)
	if wanted == "" {
		return index
	}
	for _, work := range result.Docs {
		for _, e := range work.Editions.Docs {
			m := coverSuffix.FindStringSubmatch(standardNumber(e.Title))
			if len(e.Language) != 1 || e.Language[0] != lang {
				continue
			}
			n := ""
			if slug(e.Title) != wanted {
				if m == nil || slug(m[1]) != wanted {
					continue
				}
				n = zeros.ReplaceAllString(m[2], "$1")
			}
			if e.Cover > 0 {
				index[n] = append(index[n], fmt.Sprintf("https://covers.openlibrary.org/b/id/%d-M.jpg?default=false", e.Cover))
			}
			for _, isbn := range e.ISBN {
				if validISBN(isbn) {
					index[n] = append(index[n], isbnArt(isbn))
					break
				}
			}
		}
	}
	return index
}
func isbnArt(code string) string {
	return "https://covers.openlibrary.org/b/isbn/" + code + "-M.jpg?default=false"
}
func lookupArt(ctx context.Context, b Book) jacketIndex {
	lang := b.Language
	if lang == "" {
		lang = "en"
	} // Artwork suggestion only. Never assign a language or ISBN.
	code := languages[lang]
	if code == "" {
		return nil
	}
	query := url.Values{"q": {fmt.Sprintf("title:%q AND language:%s", b.Title, code)}, "lang": {lang}, "fields": {"key,title,editions,editions.*"}, "limit": {"100"}}
	req, err := http.NewRequestWithContext(ctx, "GET", "https://openlibrary.org/search.json?"+query.Encode(), nil)
	if err != nil {
		return nil
	}
	req.Header.Set("User-Agent", "MangaShelf/1.0 (personal cover cache)")
	res, err := (&http.Client{Timeout: 16 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}).Do(req)
	if err != nil {
		return nil
	}
	defer res.Body.Close()
	var result jacketResult
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(&result) != nil {
		return nil
	}
	return indexedArt(result, b.Title, code)
}

// One worker shares title searches across a batch. Failed lookups back off
// across restarts. Book edits during a download invalidate its result.
func (s *shelf) artworkWorker(ctx context.Context) {
	for ctx.Err() == nil {
		if err := s.downloadArtwork(ctx); err != nil && ctx.Err() == nil {
			log.Print("Artwork refresh unavailable")
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(12 * time.Second):
		}
	}
}
func (s *shelf) downloadArtwork(ctx context.Context) error {
	// A title-search cover may arrive before the publisher report. Prefer a
	// verified jacket for the same edition without ever discarding a custom photo.
	rows, err := s.db.QueryContext(ctx, `SELECT v.id,v.title,v.volume,v.edition,v.isbn,v.language,v.kind,
 coalesce(r.url,''),coalesce(r.code,''),v.artwork IS NOT NULL
 FROM volumes v LEFT JOIN collections c ON (lower(v.title),lower(v.edition),v.language,v.kind)=(c.title,c.edition,c.language,c.kind)
 LEFT JOIN LATERAL (
   SELECT entry->>'cover' AS url, entry->>'isbn' AS code
   FROM jsonb_array_elements(c.report->'releases') entry
   WHERE coalesce(entry->>'volume',entry->>'number')=regexp_replace(v.volume,'[[:space:]]*[-–—][[:space:]]*','-') AND (v.isbn='' OR v.isbn=entry->>'isbn') LIMIT 1
 ) r ON true
 WHERE v.cover IS NULL AND (v.next_lookup IS NULL OR v.next_lookup<=now())
 AND (v.artwork IS NULL OR (v.artwork_url LIKE 'https://covers.openlibrary.org/%'
   AND c.report->>'source'<>'Open Library' AND r.url LIKE 'https://%' AND r.url NOT LIKE 'https://covers.openlibrary.org/%'))
 ORDER BY (v.artwork IS NULL) DESC, v.id DESC LIMIT 100`)
	if err != nil {
		return err
	}
	defer rows.Close()
	type candidate struct {
		Book
		fromReport string
	}
	var batch []candidate
	for rows.Next() {
		var b candidate
		var code string
		if err = rows.Scan(&b.ID, &b.Title, &b.Volume, &b.Edition, &b.ISBN, &b.Language, &b.Kind, &b.fromReport, &code, &b.Artwork); err != nil {
			return err
		}
		if b.fromReport == "" && validISBN(code) {
			b.fromReport = isbnArt(code)
		}
		batch = append(batch, b)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	cache := map[string]jacketIndex{}
	pages := map[string]string{}
	for _, b := range batch {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		var data []byte
		var source, issue string
		if b.Artwork {
			source = b.fromReport
			data = fetchJacket(ctx, source)
		} else {
			data, source, issue = findJacket(ctx, b.Book, b.fromReport, cache, pages)
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		_, err = s.db.ExecContext(ctx, `UPDATE volumes SET lookup_issue=$10,artwork=coalesce($1::bytea,artwork),artwork_url=CASE WHEN $1::bytea IS NULL THEN artwork_url ELSE $2 END,next_lookup=CASE WHEN $1::bytea IS NOT NULL THEN NULL WHEN next_lookup IS NULL THEN now()+interval '2 minutes' ELSE now()+interval '6 hours' END
 WHERE id=$3 AND (title,volume,edition,isbn,language,kind)=($4,$5,$6,$7,$8,$9) AND cover IS NULL
 AND (artwork IS NULL OR ($11 AND artwork_url LIKE 'https://covers.openlibrary.org/%'))`, data, source, b.ID, b.Title, b.Volume, b.Edition, b.ISBN, b.Language, b.Kind, issue, b.Artwork)
		if err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Second):
		}
	}
	return nil
}
