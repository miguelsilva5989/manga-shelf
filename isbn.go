package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"
)

var parenthesizedVolume = regexp.MustCompile(`(?i)^(.+?)\s+\((?:(?:vol(?:ume|umen)?|tomo)\.?\s*)?([0-9]{1,3})\)$`)

func standardNumber(title string) string {
	return parenthesizedVolume.ReplaceAllString(strings.TrimSpace(title), "$1 Vol. $2")
}

var numbered = regexp.MustCompile(`(?i)^(.+?)[\s,:#-]+(?:(?:vol(?:ume|umen)?|tomo|n[º°o]?)\.?\s*|#)?([0-9]{1,4})(?:\s*[:(,-].*)?$`)

func fromTitle(title, edition, isbn string) Book {
	b := Book{ISBN: isbn, Edition: edition, Title: title, Kind: catalogType(title, edition, nil)}
	if b.Kind == "Art book" {
		parseArtBook(&b)
	} else if m := rangeTitle.FindStringSubmatch(title); m != nil {
		b.Title, b.Volume = m[1], volumeKey(m[2])
	} else if m := numbered.FindStringSubmatch(standardNumber(title)); m != nil {
		b.Title = m[1]
		b.Volume = m[2]
	}
	if b.Kind == "Book" && len(edition) == 0 {
		b.Kind = "Manga"
	}
	b.Standalone = b.Standalone || b.Volume == "" && (b.Kind == "Novel" || b.Kind == "Book")
	b.normalize()
	return b
}
func catalog(ctx context.Context, url string, target any) bool {
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", url, nil)
	req.Header.Set("User-Agent", "MangaShelf/0.1 (personal local ISBN lookup)")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	return res.StatusCode == 200 && json.NewDecoder(io.LimitReader(res.Body, 2<<20)).Decode(target) == nil
}
func (s *shelf) lookup(w http.ResponseWriter, r *http.Request) {
	code := r.PathValue("isbn")
	if !validISBN(code) {
		problem(w, 400, "Use the 13-digit ISBN beginning with 978 or 979.")
		return
	}
	if choices := printChoices(code, "en"); len(choices) == 1 {
		reply(w, 200, choices[0].Book)
		return
	}
	var ol struct {
		Title      string
		Publishers []string
		Languages  []struct{ Key string }
	}
	if catalog(r.Context(), "https://openlibrary.org/isbn/"+code+".json", &ol) && ol.Title != "" {
		b := fromTitle(ol.Title, strings.Join(ol.Publishers, ", "), code)
		if len(ol.Languages) == 1 {
			for k, v := range languages {
				if ol.Languages[0].Key == "/languages/"+v {
					b.Language = k
				}
			}
		}
		canonicalEdition(&b)
		reply(w, 200, b)
		return
	}
	var google struct {
		Items []struct {
			VolumeInfo struct {
				Title, Publisher, Language string
				IndustryIdentifiers        []struct{ Identifier string }
			}
		}
	}
	if catalog(r.Context(), "https://www.googleapis.com/books/v1/volumes?q=isbn:"+code, &google) {
		for _, item := range google.Items {
			v := item.VolumeInfo
			for _, id := range v.IndustryIdentifiers {
				if id.Identifier == code {
					b := fromTitle(v.Title, v.Publisher, code)
					if languages[v.Language] != "" {
						b.Language = v.Language
					}
					canonicalEdition(&b)
					reply(w, 200, b)
					return
				}
			}
		}
	}
	reply(w, 200, Book{ISBN: code})
}
