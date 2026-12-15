package catalog

import (
	"context"
	"fmt"
	"html"
	"regexp"
	"strconv"
	"strings"
	"time"

	"app/internal/library"
)

const prh = "https://www.penguinrandomhouse.com"
const yen = "https://yenpress.com"
const distributor = "Penguin Random House"

var yenDate = regexp.MustCompile(`Release Date</span>\s*<p class="info">([^<]+)</p>`)
var yenCover = regexp.MustCompile(`src="(https://images\.yenpress\.com/imgs/[0-9]{13}\.jpg[^"]*)" alt="series cover"`)
var prhBook = regexp.MustCompile(`(?s)<div class="book" [^>]*ttl="([^"]+)" data-isbn="([0-9]{13})" data-format="(Paperback|Hardcover)"[^>]*>\s*<div class="img">\s*<a href="(/books/\d+/[a-z0-9-]+/)"`)
var printListing = regexp.MustCompile(`/([0-9]{13})/","bookFormat":"https://schema.org/(Paperback|Hardcover)","datePublished":"([0-9-]+)"`)

func printProduct(page string, entry Release) (Release, bool) {
	for _, m := range printListing.FindAllStringSubmatch(strings.ReplaceAll(page, `\/`, "/"), -1) {
		if (m[2] == "Hardcover") != entry.Hardcover || (entry.ISBN != "" && entry.ISBN != m[1]) {
			continue
		}
		_, err := time.Parse(time.DateOnly, m[3])
		if err != nil || !library.ValidISBN(m[1]) {
			continue
		}
		entry.ISBN = m[1]
		entry.Date = m[3]
		entry.Cover = "https://images.penguinrandomhouse.com/cover/700jpg/" + entry.ISBN
		return entry, true
	}
	return entry, false
}

func yenProduct(page string, entry Release) (Release, bool) {
	d, err := time.Parse("Jan 2, 2006", capture(yenDate, page))
	if err != nil || !library.ValidISBN(entry.ISBN) || !strings.Contains(page, `class="info">`+entry.ISBN+`</p>`) {
		return entry, false
	}
	entry.Date = d.Format(time.DateOnly)
	entry.Cover = html.UnescapeString(capture(yenCover, page))
	entry.USD = cents(capture(yenPrice, page))
	return entry, true
}

func yenEntries(title, page string) []Release {
	links := regexp.MustCompile(`href="(/titles/([0-9]{13})-` + regexp.QuoteMeta(title) + `-vol-(\d+))"`)
	seen := map[int]bool{}
	var entries []Release
	for _, m := range links.FindAllStringSubmatch(page, -1) {
		n, _ := strconv.Atoi(m[3])
		if n > 0 && !seen[n] {
			entries = append(entries, Release{Number: n, ISBN: m[2], URL: yen + m[1]})
			seen[n] = true
		}
	}
	return entries
}

func prhEntries(title, page string) []Release {
	result := []Release{}
	seen := map[int]bool{}
	hardcover := strings.HasSuffix(title, "-deluxe")
	for _, m := range prhBook.FindAllStringSubmatch(page, -1) {
		parts := coverSuffix.FindStringSubmatch(omnibusParts.ReplaceAllString(html.UnescapeString(m[1]), ""))
		if parts == nil || Slug(parts[1]) != title {
			continue
		}
		n, _ := strconv.Atoi(parts[2])
		if seen[n] || (m[3] == "Hardcover") != hardcover {
			continue
		}
		seen[n] = true
		result = append(result, Release{Number: n, ISBN: m[2], URL: prh + m[4], Hardcover: hardcover})
	}
	printDates(page, result)
	return result
}

// PRH uses opaque series IDs. Its series pages show only a selection of older
// volumes, so supplement those pages with the individual print listings.
func distributedBooks(ctx context.Context, title, edition, binding string) (string, []Release) {
	var address string
	var entries []Release
	switch title {
	case "vinland-saga-deluxe", "vinland-saga-deluxe-edition":
		if edition != "" && !strings.HasPrefix(edition, "kodansha") {
			return "", nil
		}
		title = "vinland-saga-deluxe"
		address = prh + "/series/VSD/vinland-saga-deluxe/"
	case "berserk-deluxe", "berserk-deluxe-edition", "hellsing-deluxe", "hellsing-deluxe-edition":
		if edition != "" && !strings.HasPrefix(edition, "dark-horse") {
			return "", nil
		}
		entries = darkHorseDeluxe(title)
		return entries[0].URL, entries
	case "don-t-toy-with-me-miss-nagatoro", "dont-toy-with-me-miss-nagatoro":
		if imprintFamily(edition) != "kodansha" || (binding != "" && binding != "Paperback") {
			return "", nil
		}
		title = "don-t-toy-with-me-miss-nagatoro"
		address = prh + "/series/NG3/dont-toy-with-me-miss-nagatoro/"
		// The series page starts at volume 6. Check the original five print listings too.
		for i, id := range []int{609218, 616940, 616941, 625346, 646219} {
			entries = append(entries, Release{Number: i + 1, URL: fmt.Sprintf("%s/books/%d/dont-toy-with-me-miss-nagatoro-%d-by-nanashi/", prh, id, i+1)})
		}
	case "my-dress-up-darling":
		if edition != "" && !strings.HasPrefix(edition, "square-enix") && edition != "seinen-manga" {
			return "", nil
		}
		address = prh + "/series/FYG/my-dress-up-darling/"
	case "shikimori-s-not-just-a-cutie", "shikimoris-not-just-a-cutie":
		if edition != "" && !strings.HasPrefix(edition, "kodansha") {
			return "", nil
		}
		address = prh + "/series/SN5/shikimoris-not-just-a-cutie/"
		title = "shikimori-s-not-just-a-cutie"
		for n, id := range map[int]int{1: 659536, 2: 659541, 3: 668273, 4: 668274} {
			entries = append(entries, Release{Number: n, URL: fmt.Sprintf("%s/books/%d/shikimoris-not-just-a-cutie-%d-by-keigo-maki/", prh, id, n)})
		}
		// This print listing is missing from the distributor's series page.
		entries = append(entries, Release{Number: 9, ISBN: "9781646514359", Date: "2022-04-05", URL: "https://kodansha.us/series/shikimoris-not-just-a-cutie/volume-9/", Cover: "https://images.penguinrandomhouse.com/cover/700jpg/9781646514359"})
	case "elfen-lied", "elfen-lied-omnibus":
		if edition != "" && !strings.HasPrefix(edition, "dark-horse") {
			return "", nil
		}
		for i, id := range []int{606567, 610670, 622170, 635067} {
			entries = append(entries, Release{Number: i + 1, URL: fmt.Sprintf("%s/books/%d/elfen-lied-omnibus-volume-%d-by-written-and-illustrated-by-lynn-okamoto/", prh, id, i+1)})
		}
		return entries[0].URL, entries
	default:
		if title == "" || (edition != "kodansha" && edition != "kodansha-comics" && edition != "kodansha-usa") || (binding != "" && binding != "Paperback") {
			return "", nil
		}
		if title == "the-fable-omnibus" {
			address = prh + "/series/H5J/the-fable-omnibus/"
		} else {
			search := prh + "/search/" + title + "?q=" + strings.ReplaceAll(title, "-", "+")
			address = distributorSeries(title, publisherPage(ctx, search))
			if address == "" {
				return "", nil
			}
		}
	}
	list := prhEntries(title, publisherPage(ctx, address))
	if len(list) == 0 {
		return "", nil
	}
	seen := map[int]bool{}
	for _, v := range list {
		seen[v.Number] = true
	}
	for _, v := range entries {
		if !seen[v.Number] {
			list = append(list, v)
		}
	}
	return address, list
}

// The completed Deluxe hardcovers use different numbering from the paperbacks.
func darkHorseDeluxe(title string) []Release {
	entries := []Release{
		{Number: 1, Date: "2020-07-14", ISBN: "9781506715537"},
		{Number: 2, Date: "2020-11-24", ISBN: "9781506720012"},
		{Number: 3, Date: "2021-06-15", ISBN: "9781506720029"},
	}
	if strings.HasPrefix(title, "berserk-") {
		// The distributor's Berserk series index lists the standard paperbacks.
		// These are the individually listed hardcover editions.
		entries = []Release{
			{Number: 1, ISBN: "9781506711980", Date: "2019-03-26"},
			{Number: 2, ISBN: "9781506711997", Date: "2019-07-09"},
			{Number: 3, ISBN: "9781506712000", Date: "2019-11-05"},
			{Number: 4, ISBN: "9781506715216", Date: "2020-03-10"},
			{Number: 5, ISBN: "9781506715223", Date: "2020-07-07"},
			{Number: 6, ISBN: "9781506715230", Date: "2020-11-24"},
			{Number: 7, ISBN: "9781506717906", Date: "2021-03-09"},
			{Number: 8, ISBN: "9781506717913", Date: "2021-08-31"},
			{Number: 9, ISBN: "9781506717920", Date: "2021-11-23"},
			{Number: 10, ISBN: "9781506727547", Date: "2022-03-08"},
			{Number: 11, ISBN: "9781506727554", Date: "2022-07-26"},
			{Number: 12, ISBN: "9781506727561", Date: "2022-12-27"},
			{Number: 13, ISBN: "9781506727578", Date: "2023-03-21"},
			{Number: 14, ISBN: "9781506741062", Date: "2023-11-21"},
		}
	}
	for i := range entries {
		entries[i].URL = "https://prhcomics.com/book/?isbn=" + entries[i].ISBN
		entries[i].Cover = "https://images.penguinrandomhouse.com/cover/700jpg/" + entries[i].ISBN
	}
	return entries
}

const ivrea = "https://www.editorialivrea.com/ESP/"

// Ivrea uses both compact and hyphenated series URLs. The gallery filenames are compact.
func ivreaPaths(title string) []string {
	name := Slug(strings.ReplaceAll(title, "×", "x"))
	if name == "" {
		return nil
	}
	compact := strings.ReplaceAll(name, "-", "")
	if name == compact {
		return []string{name}
	}
	return []string{compact, name}
}

var ivreaTags = regexp.MustCompile(`<[^>]*>`)
var ivreaSpain = regexp.MustCompile(`(?i)ESTADO EN ESPAÑA:[^:]{0,240}?([0-9]+) TOMOS? PUBLICADOS?`)
var ivreaImages = regexp.MustCompile(`href="(https://www\.editorialivrea\.com/ESP/storage/[a-zA-Z0-9_/-]+/([a-zA-Z0-9_-]+)\.jpg)"`)

// Only the Spanish publication count confirms availability. The gallery can
// also contain preorders. Ivrea does not supply individual dates or ISBNs.
func ivreaSeries(address, title, page, today string, owned map[int]string) *Report {
	count, err := strconv.Atoi(capture(ivreaSpain, html.UnescapeString(ivreaTags.ReplaceAllString(page, " "))))
	if err != nil || count <= 0 || count > 2500 {
		return nil
	}
	matched := false
	for n := range owned {
		if n >= 1 && n <= count {
			matched = true
			break
		}
	}
	if !matched {
		return nil
	}
	r := &Report{Source: "Ivrea España", URL: address, Checked: today}
	for i := 1; i <= count; i++ {
		r.Releases = append(r.Releases, Release{Number: i, URL: address, Published: true})
	}
	for _, m := range ivreaImages.FindAllStringSubmatch(page, -1) {
		file := strings.ReplaceAll(strings.ToLower(m[2]), "-", "")
		if !strings.HasPrefix(file, title) {
			continue
		}
		n, err := strconv.Atoi(strings.TrimPrefix(file, title))
		if err == nil && n > 0 && n <= count {
			r.Releases[n-1].Cover = m[1]
		}
	}
	return r
}
