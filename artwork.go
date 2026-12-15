package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image/jpeg"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Catalog downloads are separate from photos. Invalidate only the catalog
// copy when a book's identifying fields change.
const artworkSchema = `
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS artwork bytea;
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS artwork_url text;
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS next_lookup timestamptz;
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
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width < 70 || cfg.Height < 100 || cfg.Height < cfg.Width || cfg.Width > 2400 || cfg.Height > 3200 {
		return nil
	}
	if _, err = jpeg.Decode(bytes.NewReader(data)); err != nil {
		return nil
	}
	return data
}

type jacketIndex map[string][]string
type jacketResult struct {
	Docs []struct {
		Editions struct {
			Docs []struct {
				Title          string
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
			if m == nil || slug(m[1]) != wanted || len(e.Language) != 1 || e.Language[0] != lang {
				continue
			}
			n := zeros.ReplaceAllString(m[2], "$1")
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
	rows, err := s.db.QueryContext(ctx, `SELECT v.id,v.title,v.volume,v.edition,v.isbn,v.language,v.kind,coalesce(c.report->'releases','[]'::jsonb)
 FROM volumes v LEFT JOIN collections c ON (lower(v.title),lower(v.edition),v.language,v.kind)=(c.title,c.edition,c.language,c.kind)
 WHERE v.cover IS NULL AND v.artwork IS NULL AND (v.next_lookup IS NULL OR v.next_lookup<=now())
 ORDER BY v.id DESC LIMIT 100`)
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
		var data []byte
		if err = rows.Scan(&b.ID, &b.Title, &b.Volume, &b.Edition, &b.ISBN, &b.Language, &b.Kind, &data); err != nil {
			return err
		}
		var releases []Release
		if err = json.Unmarshal(data, &releases); err != nil {
			return err
		}
		for _, v := range releases {
			if strconv.Itoa(v.Number) == b.Volume && (b.ISBN == "" || b.ISBN == v.ISBN) {
				b.fromReport = v.Cover
				if b.fromReport == "" && validISBN(v.ISBN) {
					b.fromReport = isbnArt(v.ISBN)
				}
				break
			}
		}
		batch = append(batch, b)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	cache := map[string]jacketIndex{}
	for _, b := range batch {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		urls := []string{}
		if b.fromReport != "" {
			urls = append(urls, b.fromReport)
		}
		if b.ISBN != "" {
			urls = append(urls, isbnArt(b.ISBN))
		}
		if len(urls) == 0 {
			key := b.Language + "|" + b.Title
			if _, ok := cache[key]; !ok {
				cache[key] = lookupArt(ctx, b.Book)
			}
			urls = cache[key][b.Volume]
		}
		var data []byte
		var source string
		for _, u := range urls[:min(3, len(urls))] {
			if data = fetchJacket(ctx, u); len(data) > 0 {
				source = u
				break
			}
		}
		_, err = s.db.ExecContext(ctx, `UPDATE volumes SET artwork=$1,artwork_url=$2,next_lookup=CASE WHEN $1::bytea IS NOT NULL THEN NULL WHEN next_lookup IS NULL THEN now()+interval '10 minutes' ELSE now()+interval '12 hours' END
 WHERE id=$3 AND (title,volume,edition,isbn,language,kind)=($4,$5,$6,$7,$8,$9) AND cover IS NULL AND artwork IS NULL`, data, source, b.ID, b.Title, b.Volume, b.Edition, b.ISBN, b.Language, b.Kind)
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
