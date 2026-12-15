package main

import (
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"
)

var words = regexp.MustCompile(`[\p{L}\p{N}]+`)

// Separate publisher-verified print choices from unnumbered series suggestions.
// The subtitle is for display and search only. Store the common series title so
// all volumes group together and continue to match the publisher's catalog.
type printChoice struct {
	Book
	Subtitle string `json:"subtitle,omitempty"`
}

// https://www.penguinrandomhouse.com/books/737741/
var stalkerArt = Book{Title: "The Art of S.T.A.L.K.E.R. 2: Heart of Chornobyl", Kind: "Art book", Edition: "Dark Horse Books", Language: "en", Binding: "Hardcover", Standalone: true, ISBN: "9781506739601"}

func artQuery(s string) string {
	return strings.ReplaceAll(strings.ReplaceAll(slug(s), "-", ""), "chernobyl", "chornobyl")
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

func printChoices(title, lang string) []printChoice {
	if lang != "en" {
		return nil
	}
	compact := artQuery(title)
	if compact == stalkerArt.ISBN || (len(compact) >= 6 && (strings.HasPrefix(compact, "theartofst") || strings.HasPrefix(compact, "artofst") || strings.HasPrefix(compact, "stalk") || strings.HasPrefix(compact, "heartofch")) && strings.Contains(artQuery(stalkerArt.Title), compact)) {
		return []printChoice{{Book: stalkerArt}}
	}
	q := printQuery.Replace(title)
	const series = "lord of mysteries"
	// Keep ordinary short searches (e.g. "lord" or "the") open to other works.
	if len(q) < 8 && !strings.HasPrefix(q, "clow") && !strings.HasPrefix(q, "the clo") {
		return nil
	}
	var choices []printChoice
	for _, v := range mysteryVolumes {
		subtitle := printQuery.Replace(strings.ToLower(strings.ReplaceAll(v.subtitle, ",", "")))
		if q == v.isbn || strings.HasPrefix(series+" vol "+v.volume+" "+subtitle, q) ||
			strings.HasPrefix(series+" "+v.volume+" "+subtitle, q) ||
			strings.HasPrefix(series+" "+subtitle, q) ||
			strings.HasPrefix(subtitle, q) || strings.HasPrefix(strings.TrimPrefix(subtitle, "the "), q) {
			b := mysterySeries
			b.Volume, b.ISBN = v.volume, v.isbn
			choices = append(choices, printChoice{b, v.subtitle})
		}
	}
	if strings.HasPrefix(series, q) {
		choices = append(choices, printChoice{Book: mysterySeries})
	}
	return choices
}

func (s *shelf) suggest(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	title := strings.ToLower(strings.Join(words.FindAllString(q.Get("title"), -1), " "))
	lang := q.Get("lang")
	if lang == "" {
		lang = "en"
	}
	if utf8.RuneCountInString(title) < 3 || utf8.RuneCountInString(title) > 180 || languages[lang] == "" {
		problem(w, 400, "Enter at least three characters and a supported language.")
		return
	}
	if choices := printChoices(title, lang); len(choices) > 0 {
		reply(w, 200, choices)
		return
	}
	// Search exact titles across the whole catalog. Limit broad prefix matches
	// to relevant subjects and publishers so unrelated results don't bury manga.
	const filter = `(subject:manga OR subject:manhwa OR subject:fiction OR publisher:(viz OR kodansha OR yen OR "square enix" OR "seven seas" OR "dark horse" OR "ize press" OR ivrea OR norma))`
	terms := strings.ReplaceAll(title, " ", " AND ")
	// Avoid an expensive single-letter wildcard at the end of multiword titles.
	last := title[strings.LastIndex(title, " ")+1:]
	if utf8.RuneCountInString(last) < 2 {
		terms = strings.TrimSuffix(terms, " AND "+last)
	} else {
		terms += "*"
	}
	query := fmt.Sprintf("(title:%q OR (title:(%s) AND %s)) AND language:%s", title, terms, filter, languages[lang])
	params := url.Values{"q": {query}, "lang": {lang}, "fields": {"key,title,subject,editions,editions.title,editions.language,editions.publisher"}, "limit": {"30"}}
	var result jacketResult
	ok := catalog(r.Context(), "https://openlibrary.org/search.json?"+params.Encode(), &result)
	books := suggestions(result, title, lang)
	if !ok && len(books) == 0 {
		problem(w, 503, "Online search is unavailable. You can still add a book manually.")
		return
	}
	reply(w, 200, books)
}
func suggestions(result jacketResult, title, lang string) []Book {
	books := []Book{}
	seen := map[string]bool{}
	add := func(b Book) {
		name := strings.ToLower(strings.Join(words.FindAllString(b.Title, -1), " "))
		key := name + "|" + b.Kind
		if len(books) >= 6 || seen[key] || !strings.Contains(name, title) || !b.normalize() {
			return
		}
		seen[key] = true
		books = append(books, b)
	}
	// These editions can be absent or indexed as novels in general-purpose catalogs.
	if lang == "en" {
		for _, name := range []string{"Look Back", "Goodbye, Eri"} {
			add(Book{Title: name, Edition: "VIZ", Language: "en", Kind: "Manga", Standalone: true})
		}
		add(mysterySeries)
		add(Book{Title: "Solo Leveling", Edition: "Ize Press", Language: "en", Kind: "Manhwa"})
	}
	for _, d := range result.Docs {
		for _, e := range d.Editions.Docs {
			if len(e.Language) != 1 || e.Language[0] != languages[lang] {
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
				b.Volume = volumeKey(m[2])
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
