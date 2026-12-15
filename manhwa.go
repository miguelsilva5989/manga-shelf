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

var comicListing = regexp.MustCompile(`href="(/titles/([0-9]{13})-solo-leveling-vol-([0-9]+)-comic)"[^>]*>\s*<img [^>]*src="(https://images\.yenpress\.com/imgs/[0-9]{13}\.jpg[^"]*)"`)

func comicEntries(page string) []Release {
	var out []Release
	for _, m := range comicListing.FindAllStringSubmatch(page, -1) {
		n, _ := strconv.Atoi(m[3])
		if n > 0 && validISBN(m[2]) && strings.Contains(m[4], "/"+m[2]+".jpg") {
			out = append(out, Release{Number: n, ISBN: m[2], URL: yen + m[1], Cover: html.UnescapeString(m[4])})
		}
	}
	return out
}
