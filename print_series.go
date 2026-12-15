package main

import (
	"encoding/json"
	"html"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// A search result can contain several spin-offs. Follow only an exact,
// unambiguous series link on the distributor's own host.
var seriesPath = regexp.MustCompile(`href="(/series/[A-Za-z0-9]+/([a-z0-9-]+)/)"`)

func distributorSeries(title, page string) string {
	var address string
	for _, m := range seriesPath.FindAllStringSubmatch(page, -1) {
		if m[2] != title {
			continue
		}
		if address != "" && address != prh+m[1] {
			return ""
		}
		address = prh + m[1]
	}
	return address
}

// Match structured release dates to the visible print listings by ISBN.
// Missing or inconsistent dates fall back to the individual product page.
var seriesJSON = regexp.MustCompile(`(?s)<script type="application/ld\+json">(.*?)</script>`)

func printDates(page string, list []Release) {
	for _, block := range seriesJSON.FindAllStringSubmatch(page, -1) {
		var doc struct{ MainEntity []json.RawMessage }
		if json.Unmarshal([]byte(block[1]), &doc) != nil {
			continue
		}
		for _, raw := range doc.MainEntity {
			var series struct {
				HasPart []struct {
					ISBN                                       json.Number
					VolumeNumber                               int
					DatePublished, BookFormat, InLanguage, URL string
				}
			}
			if json.Unmarshal(raw, &series) != nil {
				continue
			}
			for _, v := range series.HasPart {
				if v.InLanguage != "en" || !validISBN(v.ISBN.String()) {
					continue
				}
				if _, err := time.Parse(time.DateOnly, v.DatePublished); err != nil {
					continue
				}
				for i, b := range list {
					if b.ISBN != v.ISBN.String() || b.Number != v.VolumeNumber || strings.TrimSuffix(b.URL, "/") != strings.TrimSuffix(v.URL, "/") {
						continue
					}
					if (b.hardcover && v.BookFormat != "Hardcover") || (!b.hardcover && v.BookFormat != "Paperback") {
						continue
					}
					list[i].Date = v.DatePublished
					list[i].Cover = "https://images.penguinrandomhouse.com/cover/700jpg/" + b.ISBN
				}
			}
		}
	}
}

const sevenSeas = "https://sevenseasentertainment.com"

var seasLink = regexp.MustCompile(`(?s)<a class="series-volume" href="(https://sevenseasentertainment\.com/books/[a-z0-9-]+/)">(.*?)</a>`)
var seasTitle = regexp.MustCompile(`<h3>([^<]+)</h3>`)
var seasDate = regexp.MustCompile(`<b>Release Date</b>:\s*([^<]+)<`)
var seasCode = regexp.MustCompile(`<b>ISBN:</b>\s*([0-9-]+)`)

func seasEntries(title, page string) []Release {
	var list []Release
	seen := map[int]bool{}
	for _, m := range seasLink.FindAllStringSubmatch(page, -1) {
		name := coverSuffix.FindStringSubmatch(html.UnescapeString(capture(seasTitle, m[2])))
		if name == nil || slug(name[1]) != title || !strings.Contains(m[2], "<b>Format:</b> Manga<") {
			continue
		}
		n, _ := strconv.Atoi(name[2])
		code := strings.ReplaceAll(capture(seasCode, m[2]), "-", "")
		date, err := time.Parse("Jan 2, 2006", capture(seasDate, m[2]))
		if n < 1 || seen[n] || err != nil || !validISBN(code) {
			continue
		}
		seen[n] = true
		list = append(list, Release{Number: n, ISBN: code, Date: date.Format(time.DateOnly), URL: m[1], Cover: "https://images.penguinrandomhouse.com/cover/700jpg/" + code})
	}
	return list
}
