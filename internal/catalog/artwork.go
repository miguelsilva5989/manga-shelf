package catalog

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	_ "image/jpeg"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"app/internal/library"

	_ "golang.org/x/image/webp"
)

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

func FetchJacket(ctx context.Context, address string) []byte {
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

type JacketIndex map[string][]string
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

func indexedArt(result jacketResult, title, lang string) JacketIndex {
	index := JacketIndex{}
	wanted := Slug(title)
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
			if Slug(e.Title) != wanted {
				if m == nil || Slug(m[1]) != wanted {
					continue
				}
				n = library.VolumeKey(m[2])
			}
			if e.Cover > 0 {
				index[n] = append(index[n], fmt.Sprintf("https://covers.openlibrary.org/b/id/%d-M.jpg?default=false", e.Cover))
			}
			for _, isbn := range e.ISBN {
				if library.ValidISBN(isbn) {
					index[n] = append(index[n], ISBNArt(isbn))
					break
				}
			}
		}
	}
	return index
}

func ISBNArt(code string) string {
	return "https://covers.openlibrary.org/b/isbn/" + code + "-M.jpg?default=false"
}

func lookupArt(ctx context.Context, b Book) JacketIndex {
	lang := b.Language
	if lang == "" {
		lang = "en"
	} // Artwork suggestion only. Never assign a language or ISBN.
	code := library.Languages[lang]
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
