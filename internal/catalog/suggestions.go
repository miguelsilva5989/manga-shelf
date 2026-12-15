package catalog

import (
	"context"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"app/internal/library"
)

var words = regexp.MustCompile(`[\p{L}\p{N}]+`)

// Separate publisher-verified print choices from unnumbered series suggestions.
// The subtitle is for display and search only. Store the common series title so
// all volumes group together and continue to match the publisher's catalog.
type PrintChoice struct {
	Book
	Subtitle string `json:"subtitle,omitempty"`
}

// https://www.penguinrandomhouse.com/books/737741/
var stalkerArt = Book{Title: "The Art of S.T.A.L.K.E.R. 2: Heart of Chornobyl", Kind: "Art book", Edition: "Dark Horse Books", Language: "en", Binding: "Hardcover", Standalone: true, ISBN: "9781506739601"}

func artQuery(s string) string {
	return strings.ReplaceAll(strings.ReplaceAll(Slug(s), "-", ""), "chernobyl", "chornobyl")
}

// https://yenpress.com/series/lord-of-mysteries
var mysterySeries = Book{Title: "Lord of Mysteries", Edition: "Yen On", Language: "en", Kind: "Novel", Binding: "Paperback"}
var mysteryVolumes = []struct{ volume, subtitle, isbn string }{
	{"1", "The Clown, Part I", "9798855413779"},
	{"2", "The Clown, Part II", "9798855414271"},
	{"3", "The Clown, Part III", "9798855414288"},
	{"4", "The Faceless, Part I", "9798855414295"},
	{"5", "The Faceless, Part II", "9798855442014"},
}

var printQuery = strings.NewReplacer(
	"lord of the mysteries", "lord of mysteries", "lotm", "lord of mysteries",
	"part iii", "part 3", "part ii", "part 2", "part i", "part 1", "volume ", "vol ",
)

func PrintChoices(title, lang string) []PrintChoice {
	if lang != "en" {
		return nil
	}
	compact := artQuery(title)
	if compact == stalkerArt.ISBN || (len(compact) >= 6 && (strings.HasPrefix(compact, "theartofst") || strings.HasPrefix(compact, "artofst") || strings.HasPrefix(compact, "stalk") || strings.HasPrefix(compact, "heartofch")) && strings.Contains(artQuery(stalkerArt.Title), compact)) {
		return []PrintChoice{{Book: stalkerArt}}
	}
	q := printQuery.Replace(title)
	const series = "lord of mysteries"
	// Keep ordinary short searches (e.g. "lord" or "the") open to other works.
	if len(q) < 8 && !strings.HasPrefix(q, "clow") && !strings.HasPrefix(q, "the clo") {
		return nil
	}
	var choices []PrintChoice
	for _, v := range mysteryVolumes {
		subtitle := printQuery.Replace(strings.ToLower(strings.ReplaceAll(v.subtitle, ",", "")))
		if q == v.isbn || strings.HasPrefix(series+" vol "+v.volume+" "+subtitle, q) ||
			strings.HasPrefix(series+" "+v.volume+" "+subtitle, q) ||
			strings.HasPrefix(series+" "+subtitle, q) ||
			strings.HasPrefix(subtitle, q) || strings.HasPrefix(strings.TrimPrefix(subtitle, "the "), q) {
			b := mysterySeries
			b.Volume, b.ISBN = v.volume, v.isbn
			choices = append(choices, PrintChoice{b, v.subtitle})
		}
	}
	if strings.HasPrefix(series, q) {
		choices = append(choices, PrintChoice{Book: mysterySeries})
	}
	return choices
}

func addSuggestion(books *[]Book, title string, b Book) {
	if len(*books) >= 6 || !b.Normalize() {
		return
	}
	name := SearchTitle(b.Title)
	if !strings.Contains(name, title) {
		return
	}
	for _, prev := range *books {
		if prev.Kind == b.Kind && SearchTitle(prev.Title) == name {
			return
		}
	}
	*books = append(*books, b)
}

func suggestions(result jacketResult, title, lang string, publisherTitles ...string) []Book {
	books := []Book{}
	add := func(b Book) { addSuggestion(&books, title, b) }
	// These editions can be absent or indexed as novels in general-purpose catalogs.
	if lang == "en" {
		for _, name := range []string{"Look Back", "Goodbye, Eri"} {
			add(Book{Title: name, Edition: "VIZ", Language: "en", Kind: "Manga", Standalone: true})
		}
		add(Book{Title: "Demon Slayer: Kimetsu no Yaiba", Edition: "VIZ", Language: "en", Kind: "Manga"})
		add(mysterySeries)
		add(Book{Title: "Solo Leveling", Edition: "Ize Press", Language: "en", Kind: "Manhwa"})
		// Prefer a title prefix over a mention in a spin-off.
		for _, prefix := range []bool{true, false} {
			for _, name := range publisherTitles {
				key := SearchTitle(name)
				if strings.HasPrefix(key, title) == prefix && strings.Contains(key, title) {
					add(Book{Title: name, Edition: "VIZ", Language: "en", Kind: "Manga"})
				}
			}
		}
	}
	for _, d := range result.Docs {
		for _, e := range d.Editions.Docs {
			if len(e.Language) != 1 || e.Language[0] != library.Languages[lang] {
				continue
			}
			b := Book{Title: e.Title, Language: lang, Kind: "Manga"}
			if len(e.Publisher) > 0 {
				b.Edition = e.Publisher[0]
			}
			b.Kind = catalogType(e.Title, b.Edition, d.Subject)
			name := strings.TrimSuffix(proseSuffix.ReplaceAllString(standardNumber(e.Title), ""), " (comic)")
			if b.Kind == "Art book" {
				parseArtBook(&b)
				b.Volume = ""
			} else if m := rangeTitle.FindStringSubmatch(name); m != nil {
				b.Title = m[1]
				b.Volume = library.VolumeKey(m[2])
			} else if m := coverSuffix.FindStringSubmatch(name); m != nil {
				b.Title = m[1]
			} else if b.Kind == "Book" || b.Kind == "Novel" {
				b.Standalone = true
			}
			canonicalEdition(&b)
			// Series suggestions deliberately leave volume and ISBN up to the owner.
			add(b)
		}
	}
	return books
}

func SearchTitle(title string) string {
	return strings.ToLower(strings.Join(words.FindAllString(title, -1), " "))
}

func Search(ctx context.Context, title, lang string) ([]Book, bool) {
	// Keep a single deadline across the publisher index and general catalog.
	ctx, cancel := context.WithTimeout(ctx, 8500*time.Millisecond)
	defer cancel()
	var names []string
	if lang == "en" {
		names = englishSeries.load(ctx)
	}
	local := suggestions(jacketResult{}, title, lang, names...)
	for _, b := range local {
		key := SearchTitle(b.Title)
		if b.Edition == "VIZ" && (key == title || (utf8.RuneCountInString(title) >= 5 && strings.HasPrefix(key, title))) {
			return local, true
		}
	}

	// Combining wildcards with broad subject and publisher filters can make
	// even an exact title take several seconds. Try complete words first.
	params := url.Values{"lang": {lang}, "fields": {"key,title,subject,editions,editions.title,editions.language,editions.publisher"}, "limit": {"10"}}
	params.Set("q", fmt.Sprintf("title:(%s) AND language:%s", title, library.Languages[lang]))
	var result jacketResult
	ok := catalog(ctx, "https://openlibrary.org/search.json?"+params.Encode(), &result)
	if ok {
		local = suggestions(result, title, lang, names...)
	}
	if len(local) > 0 || ctx.Err() != nil {
		return local, ok
	}
	if books, found := googleSuggestions(ctx, title, lang); len(books) > 0 {
		return books, true
	} else if found {
		ok = true
	}
	if books := appleSuggestions(ctx, title, lang); len(books) > 0 {
		return books, true
	}
	return local, ok
}
