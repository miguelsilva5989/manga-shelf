package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/text/unicode/norm"
)

var languages = map[string]string{"en": "eng", "es": "spa", "ja": "jpn", "fr": "fre", "de": "ger", "it": "ita", "pt": "por", "ca": "cat", "ko": "kor", "zh": "chi", "nl": "dut", "pl": "pol", "ru": "rus"}

type Release struct {
	Volume    string `json:"volume,omitempty"` // Printed range for an omnibus, e.g. 1-2.
	USD       int    `json:"usd,omitempty"`
	hardcover bool
	Number    int    `json:"number"`
	Published bool   `json:"published,omitempty"`
	Date      string `json:"date"`
	ISBN      string `json:"isbn"`
	URL       string `json:"url"`
	Cover     string `json:"cover,omitempty"`
}
type Report struct {
	Alias    *catalogAlias `json:"alias,omitempty"`
	Source   string        `json:"source"`
	URL      string        `json:"url"`
	Checked  string        `json:"checked"`
	Releases []Release     `json:"releases"`
	Partial  bool          `json:"partial"`
}

var accents = regexp.MustCompile(`\p{Mn}+`)
var punctuation = regexp.MustCompile(`[^a-z0-9]+`)

func slug(s string) string {
	s = accents.ReplaceAllString(norm.NFD.String(strings.ToLower(s)), "")
	return strings.Trim(punctuation.ReplaceAllString(s, "-"), "-")
}

const viz = "https://www.viz.com"
const norma = "https://www.normaeditorial.com"

var vizDate = regexp.MustCompile(`class="o_release-date[^"]*">\s*<strong>Release</strong>\s*([^<]+)`)
var vizCode = regexp.MustCompile(`class="o_isbn13[^"]*">\s*<strong>ISBN-13</strong>\s*([0-9-]+)`)
var normaDate = regexp.MustCompile(`"datePublished"\s*:\s*"([0-9-]+)"`)
var normaCode = regexp.MustCompile(`"isbn"\s*:\s*"([0-9-]+)"`)
var jacket = regexp.MustCompile(`property="og:image"\s+content="(https://(?:dw9to29mmj727.cloudfront.net/products/|www.normaeditorial.com/upload/media/albumes/)[a-zA-Z0-9_./-]+)"`)

func capture(re *regexp.Regexp, html string) string {
	if m := re.FindStringSubmatch(html); m != nil {
		return strings.Join(strings.Fields(m[1]), " ")
	}
	return ""
}
func product(source, html string, entry Release) (Release, bool) {
	switch source {
	case distributor:
		return printProduct(html, entry)
	case "Yen Press":
		return yenProduct(html, entry)
	}
	date, code, layout := vizDate, vizCode, "January 2, 2006"
	if source == "Norma Editorial" {
		date, code, layout = normaDate, normaCode, time.DateOnly
	}
	d, err := time.Parse(layout, capture(date, html))
	entry.Date = d.Format(time.DateOnly)
	entry.ISBN = strings.ReplaceAll(capture(code, html), "-", "")
	entry.Cover = capture(jacket, html)
	if source == "VIZ" {
		entry.USD = cents(capture(printPrice, html))
	}
	return entry, err == nil && validISBN(entry.ISBN)
}

func products(source, title, html string) []Release {
	host, path := viz, `/manga-books/manga/`+title+`-volume-([0-9]{1,4})(?:-\d+)?/product/\d+`
	if source == "Norma Editorial" {
		host, path = norma, `/ficha/manga/`+title+`/`+title+`-([0-9]{1,4})`
	}
	links := regexp.MustCompile(`href="(` + path + `)"`)
	entries := []Release{}
	seen := map[int]bool{}
	for _, m := range links.FindAllStringSubmatch(html, -1) {
		n, _ := strconv.Atoi(m[2])
		if n > 0 && !seen[n] {
			entries = append(entries, Release{Number: n, URL: host + m[1]})
			seen[n] = true
		}
	}
	return entries
}

var pauseMu sync.Mutex
var paused = map[string]time.Time{}

func publisherPaused(host string) bool {
	pauseMu.Lock()
	defer pauseMu.Unlock()
	return time.Now().Before(paused[host])
}

func publisherPage(ctx context.Context, address string) string {
	ctx, cancel := context.WithTimeout(ctx, 7*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", address, nil)
	if err != nil {
		return ""
	}
	if publisherPaused(req.URL.Host) {
		return ""
	}
	req.Header.Set("User-Agent", "MangaShelf/1.0 (personal book catalog)")
	client := http.Client{CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusTooManyRequests {
		pauseMu.Lock()
		paused[req.URL.Host] = time.Now().Add(5 * time.Minute)
		pauseMu.Unlock()
	}
	if res.StatusCode != 200 {
		return ""
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if err != nil {
		return ""
	}
	return string(data)
}

func publisher(ctx context.Context, b Book, owned map[int]string, prior *Report, today string) *Report {
	if b.Kind != "Manga" && !soloComic(b) && !yenNovel(b) {
		return nil
	}
	title := slug(b.Title)
	edition := slug(b.Edition)
	var source, address string
	var entries []Release
	switch b.Language {
	case "en":
		if soloComic(b) || yenNovel(b) {
			source, address = "Yen Press", listingURL(b)
			entries = yenEditionEntries(b, publisherPage(ctx, address))
			break
		}
		if title == "dan-da-dan" {
			title = "dandadan"
		}
		if title == "solo-leveling" || title == "solo-leveling-side-stories" {
			return nil
		}
		if title != "" && (edition == "ghost-ship" || strings.HasPrefix(edition, "seven-seas")) && (b.Binding == "" || b.Binding == "Paperback") {
			source, address = "Seven Seas", sevenSeas+"/series/"+title+"/"
			entries = seasEntries(title, publisherPage(ctx, address))
			break
		}
		if address, entries = distributedBooks(ctx, title, edition, b.Binding); len(entries) > 0 {
			source = distributor
			break
		}
		if title == "" {
			return nil
		}
		if strings.HasPrefix(edition, "yen-press") || (edition == "" && title == "oshi-no-ko") {
			source, address = "Yen Press", yen+"/series/"+title
			entries = yenEntries(title, publisherPage(ctx, address))
			break
		}
		if title == "frieren" {
			title = "frieren-beyond-journey-s-end"
		}
		if title == "pluto" && (edition == "square-enix-manga" || edition == "" || strings.HasPrefix(edition, "viz")) {
			title = "pluto-urasawa-x-tezuka"
			edition = "viz-signature"
		}
		if !slices.Contains([]string{"", "viz", "viz-media", "viz-media-llc", "shonen-sunday", "shonen-jump", "shonen-jump-advanced", "shojo-beat", "viz-signature", "viz-media-subs-of-shogakukan-inc"}, edition) {
			return nil
		}
		source, address = "VIZ", viz+"/manga-books/manga/"+title+"/all"
	case "es":
		if edition == "ivrea" || edition == "editorial-ivrea" || edition == "ivrea-espana" {
			for _, name := range ivreaPaths(b.Title) {
				address = ivrea + "titulo/" + name + "/"
				if r := ivreaSeries(address, strings.ReplaceAll(name, "-", ""), publisherPage(ctx, address), today, owned); r != nil {
					return r
				}
			}
			return nil
		}
		if !slices.Contains([]string{"", "norma", "norma-editorial", "norma-editorial-s-a"}, edition) {
			return nil
		}
		source, address = "Norma Editorial", norma+"/catalogo/manga/serie/"+title+"/albumes"
	default:
		return nil
	}
	if title == "" {
		return nil
	}
	if source == "VIZ" || source == "Norma Editorial" {
		page := publisherPage(ctx, address)
		entries = products(source, title, page)
		if source == "VIZ" && len(entries) == 0 {
			// VIZ sometimes removes apostrophes from product links but keeps them in the series URL.
			variant := slug(strings.NewReplacer("’", "", "'", "").Replace(b.Title))
			if variant != "" && variant != title {
				entries = products(source, variant, page)
			}
		}
	}
	if len(entries) == 0 {
		return nil
	}
	// Verify owned ISBNs first, then work back from the newest announcement.
	sort.Slice(entries, func(i, j int) bool {
		_, a := owned[entries[i].Number]
		_, c := owned[entries[j].Number]
		if a != c {
			return a
		}
		return entries[i].Number > entries[j].Number
	})
	cached := map[string]Release{}
	if prior != nil && prior.Source == source {
		for _, v := range prior.Releases {
			if v.Date <= prior.Checked {
				cached[v.URL] = v
			}
		}
	}
	report := &Report{Source: source, URL: address, Checked: today}
	delay := time.Second
	if source == "VIZ" {
		delay = 4 * time.Second
	}
	tick := time.NewTicker(delay)
	defer tick.Stop()
	matched := false
	for _, entry := range entries {
		v, ok := cached[entry.URL]
		if entry.Date != "" {
			v, ok = entry, true
		}
		if !ok {
			u, err := url.Parse(entry.URL)
			if ctx.Err() != nil || err != nil || publisherPaused(u.Host) {
				continue
			}
			select {
			case <-ctx.Done():
				continue
			case <-tick.C:
			}
			v, ok = product(source, publisherPage(ctx, entry.URL), entry)
		}
		if !ok {
			continue
		}
		if code := owned[v.Number]; code != "" && code != v.ISBN {
			return nil
		}
		if _, ok := owned[v.Number]; ok {
			matched = true
		}
		report.Releases = append(report.Releases, v)
	}
	if !matched {
		return nil
	}
	report.Partial = len(report.Releases) != len(entries)
	for _, v := range report.Releases {
		if v.Number > len(report.Releases) {
			report.Partial = true
		}
	}
	return report
}

// Search other publishers conservatively. Open Library indexes editions unevenly.
func openLibrary(ctx context.Context, b Book, owned map[int]string, today string) *Report {
	if b.Edition == "" {
		return nil
	}
	lang := languages[b.Language]
	q := url.Values{"q": {fmt.Sprintf("title:%q AND language:%s", b.Title, lang)}, "lang": {b.Language}, "fields": {"key,title,editions,editions.*"}, "limit": {"60"}}
	var result struct {
		Docs []struct {
			Editions struct {
				Docs []struct {
					Key, Title                        string
					Language, Publisher, ISBN, Format []string
					Dates                             []string `json:"publish_date"`
				}
			}
		}
	}
	if !catalog(ctx, "https://openlibrary.org/search.json?"+q.Encode(), &result) {
		return nil
	}
	report := &Report{Source: "Open Library", URL: "https://openlibrary.org/search?" + q.Encode(), Checked: today, Partial: true}
	seen := map[int]bool{}
	matched := false
	for _, work := range result.Docs {
		for _, e := range work.Editions.Docs {
			if len(e.Format) != 1 || !slices.Contains([]string{"paperback", "hardcover", "tapa blanda", "tapa dura", "softcover", "mass market paperback", "tankobon softcover"}, strings.ToLower(e.Format[0])) {
				continue
			}
			if len(e.Language) != 1 || e.Language[0] != lang || !strings.EqualFold(strings.Join(e.Publisher, ", "), b.Edition) || len(e.Dates) != 1 || !strings.HasPrefix(e.Key, "/books/") {
				continue
			}
			parts := numbered.FindStringSubmatch(standardNumber(e.Title))
			if parts == nil || !strings.EqualFold(parts[1], b.Title) || !strings.HasSuffix(standardNumber(e.Title), parts[2]) {
				continue
			}
			n, _ := strconv.Atoi(parts[2])
			if n == 0 || seen[n] {
				continue
			}
			var date string
			for _, layout := range []string{time.DateOnly, "January 2, 2006", "Jan 2, 2006"} {
				if d, err := time.Parse(layout, e.Dates[0]); err == nil {
					date = d.Format(time.DateOnly)
					break
				}
			}
			if date == "" {
				continue
			}
			for _, isbn := range e.ISBN {
				if !validISBN(isbn) || (owned[n] != "" && owned[n] != isbn) {
					continue
				}
				if _, ok := owned[n]; ok {
					matched = true
				}
				report.Releases = append(report.Releases, Release{Number: n, Date: date, ISBN: isbn, URL: "https://openlibrary.org" + e.Key})
				seen[n] = true
				break
			}
		}
	}
	if !matched {
		return nil
	}
	return report
}

func (s *shelf) check(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		problem(w, 400, "Invalid volume.")
		return
	}
	books, err := s.list(r.Context())
	if err != nil {
		problem(w, 500, "Could not load your shelf.")
		return
	}
	var b Book
	for _, v := range books {
		if v.ID == id {
			b = v
			break
		}
	}
	if b.ID == 0 {
		problem(w, 404, "This collection is no longer here.")
		return
	}
	if b.Language == "" {
		problem(w, 400, "Choose a language for this collection first.")
		return
	}
	report, err := s.refreshReleases(r.Context(), books, b, 75*time.Second)
	if errors.Is(err, errNoReleases) {
		if _, enabled := s.catalogProvider(); enabled {
			problem(w, 422, "No verified releases yet. AI-assisted matching is on. The catalog will retry automatically. An ISBN can help verify this edition.")
		} else {
			problem(w, 422, "No verified match yet. Check the printed title, language and publisher. We’ll retry automatically.")
		}
		return
	}
	if err != nil {
		problem(w, 503, "Unable to refresh releases just now.")
		return
	}
	reply(w, 200, report)
}

var errNoReleases = errors.New("no matching releases")

func (s *shelf) refreshReleases(parent context.Context, books []Book, b Book, timeout time.Duration) (*Report, error) {
	if b.Inferred != "" {
		b.Edition = b.Inferred
	}
	owned := map[int]string{}
	bundles := map[string]string{}
	var prior *Report
	for _, v := range books {
		if strings.EqualFold(b.Title, v.Title) && (strings.EqualFold(b.Edition, v.Edition) || v.Inferred != "" && strings.EqualFold(b.Edition, v.Inferred)) && b.Language == v.Language && b.Kind == v.Kind {
			if n, err := strconv.Atoi(v.Volume); err == nil {
				owned[n] = v.ISBN
			} else if printedRange.MatchString(v.Volume) {
				bundles[volumeKey(v.Volume)] = v.ISBN
			}
			if v.Report != nil {
				prior = v.Report
			}
		}
	}
	ctx, cancel := context.WithTimeout(parent, timeout)
	defer cancel()
	today := time.Now().UTC().Format(time.DateOnly)
	var report *Report
	if len(bundles) > 0 {
		if len(owned) > 0 {
			return nil, errNoReleases
		}
		report = bundleReport(ctx, b, bundles, today)
	} else {
		report = publisher(ctx, b, owned, prior, today)
		if !soloComic(b) && slug(b.Title) != "solo-leveling" && report == nil && (prior == nil || prior.Source == "Open Library") {
			report = openLibrary(ctx, b, owned, today)
		}
	}
	if report == nil {
		report = s.repairCatalog(ctx, b, owned, bundles, prior, today)
	}
	if report == nil || (prior != nil && prior.Source == report.Source && len(report.Releases) < len(prior.Releases)) {
		return nil, errNoReleases
	}
	sort.Slice(report.Releases, func(i, j int) bool { return report.Releases[i].Number < report.Releases[j].Number })
	data, err := json.Marshal(report)
	if err != nil {
		return nil, err
	}
	_, err = s.db.ExecContext(parent, `INSERT INTO collections(title,edition,language,kind,report,next_check)
 VALUES(lower($1),lower($2),$3,$4,$5,now()+CASE WHEN $6 THEN interval '1 hour' ELSE interval '1 day' END)
 ON CONFLICT(title,edition,language,kind) DO UPDATE SET report=excluded.report,next_check=excluded.next_check`, b.Title, b.Edition, b.Language, b.Kind, data, report.Partial)
	if err != nil {
		return nil, err
	}
	_, err = s.db.ExecContext(parent, `UPDATE volumes SET next_lookup=NULL WHERE lower(title)=lower($1) AND lower(edition)=lower($2) AND language=$3 AND kind=$4 AND artwork IS NULL AND cover IS NULL`, b.Title, b.Edition, b.Language, b.Kind)
	return report, err
}
