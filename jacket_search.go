package main

import (
	"context"
	"html"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

// Read thumbnails from the listing itself. A full release check can involve
// dozens of requests and isn't needed to identify a single jacket.
var vizThumb = regexp.MustCompile(`href="/manga-books/manga/([a-z0-9-]+)/product/\d+"[^>]*>\s*<img [^>]*data-original="(https://dw9to29mmj727.cloudfront.net/products/[A-Za-z0-9_-]+\.jpg)"`)
var prhThumb = regexp.MustCompile(`src="https://images[0-9]?\.penguinrandomhouse.com/cover/([0-9]{13})"[^>]*alt="([^"]+)"`)
var omnibusParts = regexp.MustCompile(`(?i) \(Vol\. \d+-\d+\)$`)

func listingArt(b Book, page string) string {
	title := slug(b.Title)
	if yenListingSupported(b) {
		for _, r := range yenEditionEntries(b, page) {
			if strconv.Itoa(r.Number) == b.Volume && (b.ISBN == "" || b.ISBN == r.ISBN) {
				return r.Cover
			}
		}
		return ""
	}
	if title == "dan-da-dan" {
		title = "dandadan"
	}
	if title == "jojo-s-bizarre-adventure-part-1" {
		title = "jojos-bizarre-adventure-part-1-phantom-blood"
	}
	wanted := title
	if b.Volume != "" {
		wanted += "-volume-" + b.Volume
	}
	for _, m := range vizThumb.FindAllStringSubmatch(page, -1) {
		if m[1] == wanted || m[1] == wanted+"-0" {
			return m[2]
		}
	}
	if title == "the-fable" {
		title += "-omnibus"
	}
	for _, m := range prhThumb.FindAllStringSubmatch(page, -1) {
		name := slug(omnibusParts.ReplaceAllString(html.UnescapeString(m[2]), ""))
		if ((b.Volume == "" && name == title) || (b.Volume != "" && (name == title+"-"+b.Volume || name == title+"-vol-"+b.Volume || name == title+"-volume-"+b.Volume))) && validISBN(m[1]) {
			return "https://images.penguinrandomhouse.com/cover/700jpg/" + m[1]
		}
	}
	return ""
}

func listingURL(b Book) string {
	title, ed := slug(b.Title), slug(b.Edition)
	if soloComic(b) {
		return yen + "/series/solo-leveling-comic"
	}
	if yenNovel(b) || yenManga(b) {
		return yen + "/series/" + title
	}
	if title == "dan-da-dan" {
		title = "dandadan"
	}
	if b.Language != "en" || (b.Kind != "Manga" && b.Kind != "Art book") || title == "" {
		return ""
	}
	switch {
	case strings.HasPrefix(ed, "viz"), ed == "shonen-jump", ed == "shonen-sunday", ed == "shojo-beat":
		if title == "jojo-s-bizarre-adventure-part-1" {
			title = "jojo-s-bizarre-adventure-part-1-phantom-blood"
		}
		return viz + "/manga-books/manga/" + title + "/all"
	case strings.HasPrefix(ed, "kodansha"), strings.HasPrefix(ed, "dark-horse"), strings.HasPrefix(ed, "seven-seas"), ed == "ghost-ship", ed == "vertical", strings.HasPrefix(ed, "square-enix"):
		q := strings.TrimSpace(b.Title + " " + b.Volume)
		return prh + "/search/" + slug(q) + "?q=" + url.QueryEscape(q)
	}
	return ""
}

func (s *shelf) retryCover(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		problem(w, 400, "Invalid book.")
		return
	}
	_, err = s.db.ExecContext(r.Context(), `UPDATE volumes SET next_lookup=NULL,lookup_issue='' WHERE id=$1 AND cover IS NULL AND artwork IS NULL AND next_lookup IS NOT NULL`, id)
	if err != nil {
		problem(w, 500, "Could not queue cover lookup.")
		return
	}
	reply(w, 200, true)
}

func findJacket(ctx context.Context, b Book, fromReport string, cache map[string]jacketIndex, pages map[string]string) ([]byte, string, string) {
	var urls []string
	tried := map[string]bool{}
	try := func(u string) []byte {
		if u == "" || tried[u] {
			return nil
		}
		tried[u] = true
		return fetchJacket(ctx, u)
	}
	if data := try(fromReport); len(data) > 0 {
		return data, fromReport, ""
	}
	if validISBN(b.ISBN) && !yenListingSupported(b) {
		if strings.HasPrefix(b.ISBN, "978") && b.Language == "en" && strings.HasPrefix(slug(b.Edition), "viz") {
			urls = append(urls, "https://dw9to29mmj727.cloudfront.net/products/"+isbn10(b.ISBN)+".jpg")
		}
		if strings.HasPrefix(listingURL(b), prh+"/") {
			urls = append(urls, "https://images.penguinrandomhouse.com/cover/700jpg/"+b.ISBN)
		}
		urls = append(urls, isbnArt(b.ISBN))
	} else {
		unavailable := false
		if address := listingURL(b); address != "" {
			if _, ok := pages[address]; !ok {
				pages[address] = publisherPage(ctx, address)
			}
			unavailable = pages[address] == ""
			u := listingArt(b, pages[address])
			if data := try(u); len(data) > 0 {
				return data, u, ""
			}
		}
		if (yenNovel(b) || yenManga(b)) && validISBN(b.ISBN) {
			u := isbnArt(b.ISBN)
			if data := try(u); len(data) > 0 {
				return data, u, ""
			}
		}
		if yenListingSupported(b) || slug(b.Title) == "solo-leveling" {
			if unavailable {
				return nil, "", "unavailable"
			}
			if len(tried) > 0 {
				return nil, "", "download"
			}
			return nil, "", "unmatched"
		}
		key := b.Language + "|" + b.Title
		if _, ok := cache[key]; !ok {
			cache[key] = lookupArt(ctx, b)
		}
		urls = cache[key][b.Volume]
		if len(urls) == 0 && len(tried) == 0 {
			if unavailable || cache[key] == nil {
				return nil, "", "unavailable"
			}
			return nil, "", "unmatched"
		}
	}
	for _, u := range urls[:min(3, len(urls))] {
		if data := try(u); len(data) > 0 {
			return data, u, ""
		}
	}
	return nil, "", "download"
}

func isbn10(code string) string {
	digits := code[3:12]
	check := 0
	for i, d := range digits {
		check += int(d-'0') * (10 - i)
	}
	return digits + string("0123456789X"[(11-check%11)%11])
}
