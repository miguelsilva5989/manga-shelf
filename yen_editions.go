package main

import (
	"html"
	"regexp"
	"strconv"
	"strings"
)

// Ize Press publishes the comic under both the original and the Side Stories subtitle.
// The novel has its own numbering and ISBNs on a separate catalog page.
func soloComic(b Book) bool {
	title := slug(b.Title)
	return b.Language == "en" && b.Kind == "Manhwa" && (title == "solo-leveling" || title == "solo-leveling-side-stories") && (b.Edition == "" || slug(b.Edition) == "ize-press" || slug(b.Edition) == "yen-press")
}

func yenNovel(b Book) bool {
	return (b.Kind == "Novel" || b.Kind == "Light novel") && b.Language == "en" && slug(b.Title) != "" && (slug(b.Edition) == "yen-on" || strings.HasPrefix(slug(b.Edition), "yen-press"))
}

func yenManga(b Book) bool {
	return b.Kind == "Manga" && b.Language == "en" && slug(b.Title) != "" && strings.HasPrefix(slug(b.Edition), "yen-press")
}
func yenListingSupported(b Book) bool { return soloComic(b) || yenNovel(b) || yenManga(b) }

// A single publisher can sell multiple adaptations. Require both the series
// page format and a matching print link before using its jacket or dates.
var yenListing = regexp.MustCompile(`href="(/titles/([0-9]{13})-([a-z0-9-]+)-vol-([0-9]+)(-comic|-light-novel|-novel)?)"[^>]*>\s*<img [^>]*src="(https://images\.yenpress\.com/imgs/[0-9]{13}\.jpg[^"]*)"`)

func yenEditionEntries(b Book, page string) []Release {
	title := slug(b.Title)
	comic := soloComic(b)
	if comic {
		title = "solo-leveling"
	} else if yenNovel(b) {
		if !strings.Contains(page, "| Novels | Yen Press</title>") {
			return nil
		}
	} else if !yenManga(b) || !strings.Contains(page, "| Manga | Yen Press</title>") {
		return nil
	}
	var out []Release
	seen := map[int]bool{}
	for _, m := range yenListing.FindAllStringSubmatch(page, -1) {
		if m[3] != title || (m[5] == "-comic") != comic || (b.Kind == "Manga" && m[5] != "") {
			continue
		}
		n, _ := strconv.Atoi(m[4])
		if n > 0 && !seen[n] && validISBN(m[2]) && strings.Contains(m[6], "/"+m[2]+".jpg") {
			out = append(out, Release{Number: n, ISBN: m[2], URL: yen + m[1], Cover: html.UnescapeString(m[6])})
			seen[n] = true
		}
	}
	return out
}
