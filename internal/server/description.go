package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"html"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"app/internal/library"
)

type bookDescription struct {
	Text   string `json:"text"`
	Source string `json:"source"`
	URL    string `json:"url"`
}

var synopsisClient = &http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
var metaTag = regexp.MustCompile(`(?is)<meta\s[^>]{1,999}>`)
var metaAttribute = regexp.MustCompile(`(?is)\s(name|property|content)\s*=\s*(?:"([^"]*)"|'([^']*)')`)
var markup = regexp.MustCompile(`<[^>]+>`)

func summaryText(s string) string {
	text := strings.Join(strings.Fields(markup.ReplaceAllString(html.UnescapeString(s), " ")), " ")
	if len(text) < 35 {
		return ""
	}
	if chars := []rune(text); len(chars) > 900 {
		text = string(chars[:899]) + "…"
	}
	return text
}

func publisherSummary(body []byte) string {
	for _, tag := range metaTag.FindAll(body, 150) {
		var match bool
		var content string
		for _, attr := range metaAttribute.FindAllStringSubmatch(string(tag), -1) {
			value := attr[2] + attr[3]
			if strings.EqualFold(attr[1], "content") {
				content = value
			} else if value == "description" || value == "og:description" {
				match = true
			}
		}
		if match {
			if text := summaryText(content); text != "" {
				return text
			}
		}
	}
	return ""
}

// Only use volume pages from saved publisher reports. Never fetch a URL
// supplied in a request or follow redirects to a different catalog.
func volumePublisher(link string) string {
	u, err := url.Parse(link)
	if err != nil || u.Scheme != "https" || u.User != nil {
		return ""
	}
	switch u.Host {
	case "yenpress.com":
		if strings.HasPrefix(u.Path, "/titles/") {
			return "Yen Press"
		}
	case "www.viz.com":
		if strings.Contains(u.Path, "/product/") {
			return "VIZ"
		}
	case "www.penguinrandomhouse.com":
		if strings.HasPrefix(u.Path, "/books/") {
			return "Penguin Random House"
		}
	case "prhcomics.com":
		if u.Path == "/book/" {
			return "PRH Comics"
		}
	case "www.normaeditorial.com":
		if strings.HasPrefix(u.Path, "/ficha/") {
			return "Norma Editorial"
		}
	case "sevenseasentertainment.com":
		if strings.HasPrefix(u.Path, "/books/") {
			return "Seven Seas"
		}
	}
	return ""
}

func descriptionData(ctx context.Context, link string) []byte {
	req, err := http.NewRequestWithContext(ctx, "GET", link, nil)
	if err != nil {
		return nil
	}
	req.Header.Set("User-Agent", "MangaShelf/1.0 (personal book catalog)")
	res, err := synopsisClient.Do(req)
	if err != nil {
		return nil
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil
	}
	data, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	return data
}

func descriptionFor(ctx context.Context, isbn, link, language string) bookDescription {
	if source := volumePublisher(link); source != "" {
		if text := publisherSummary(descriptionData(ctx, link)); text != "" {
			return bookDescription{text, source, link}
		}
	}
	if !library.ValidISBN(isbn) {
		return bookDescription{}
	}
	var google struct {
		Items []struct {
			VolumeInfo struct {
				Language, Description string
				IndustryIdentifiers   []struct{ Identifier string }
			}
		}
	}
	data := descriptionData(ctx, "https://www.googleapis.com/books/v1/volumes?q=isbn:"+isbn)
	if json.Unmarshal(data, &google) == nil {
		for _, item := range google.Items {
			info := item.VolumeInfo
			if language != "" && info.Language != "" && info.Language != language {
				continue
			}
			for _, code := range info.IndustryIdentifiers {
				if code.Identifier == isbn {
					if text := summaryText(info.Description); text != "" {
						return bookDescription{text, "Google Books", "https://books.google.com/books?vid=ISBN" + isbn}
					}
				}
			}
		}
	}
	var edition struct {
		Description json.RawMessage
		Codes       []string `json:"isbn_13"`
	}
	link = "https://openlibrary.org/isbn/" + isbn
	if json.Unmarshal(descriptionData(ctx, link+".json"), &edition) == nil {
		for _, code := range edition.Codes {
			if code != isbn {
				continue
			}
			var value struct{ Value string }
			if json.Unmarshal(edition.Description, &value) != nil {
				_ = json.Unmarshal(edition.Description, &value.Value)
			}
			if text := summaryText(value.Value); text != "" {
				return bookDescription{text, "Open Library", link}
			}
		}
	}
	return bookDescription{}
}

func descriptionMatch(report Report, volume, isbn string) (string, string) {
	if volume != "" {
		for _, v := range report.Releases {
			label := v.Volume
			if label == "" {
				label = strconv.Itoa(v.Number)
			}
			if library.VolumeKey(label) != library.VolumeKey(volume) || (isbn != "" && v.ISBN != isbn) {
				continue
			}
			return v.ISBN, v.URL
		}
	}
	return isbn, ""
}

func (s *shelf) description(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 {
		problem(w, 400, "Invalid volume.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	var isbn, language, volume string
	var data []byte
	err = s.DB.QueryRowContext(ctx, library.GroupedBooks+`SELECT v.isbn,v.language,v.volume,c.report FROM volumes v JOIN grouped g USING(id)
 LEFT JOIN collections c ON (lower(v.title),lower(g.effective),v.language,v.kind)=(c.title,c.edition,c.language,c.kind)
 WHERE v.id=$1`, id).Scan(&isbn, &language, &volume, &data)
	if err == sql.ErrNoRows {
		problem(w, 404, "Book not found.")
		return
	}
	if err != nil {
		problem(w, 500, "Could not read the book.")
		return
	}
	var report Report
	if len(data) > 0 {
		_ = json.Unmarshal(data, &report)
	}
	code, link := descriptionMatch(report, volume, isbn)
	reply(w, 200, descriptionFor(ctx, code, link, language))
}
