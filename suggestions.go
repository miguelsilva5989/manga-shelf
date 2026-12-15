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
	// Without a subject or imprint constraint, general fiction outranks manga for short titles.
	const filter = `(subject:manga OR subject:manhwa OR publisher:(viz OR kodansha OR yen OR "square enix" OR "seven seas" OR "dark horse" OR "ize press" OR ivrea OR norma))`
	terms := strings.ReplaceAll(title, " ", " AND ")
	// Avoid an expensive single-letter wildcard at the end of multiword titles.
	last := title[strings.LastIndex(title, " ")+1:]
	if utf8.RuneCountInString(last) < 2 {
		terms = strings.TrimSuffix(terms, " AND "+last)
	} else {
		terms += "*"
	}
	params := url.Values{"q": {fmt.Sprintf("title:(%s) AND language:%s AND %s", terms, languages[lang], filter)}, "lang": {lang}, "fields": {"key,title,editions,editions.*"}, "limit": {"30"}}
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
			name := strings.TrimSuffix(standardNumber(e.Title), " (comic)")
			if m := coverSuffix.FindStringSubmatch(name); m != nil {
				b.Title = m[1]
			}
			switch {
			case strings.Contains(strings.ToLower(e.Title), "light novel"), slug(b.Edition) == "yen-on":
				b.Kind = "Light novel"
			case slug(b.Edition) == "ize-press", strings.EqualFold(b.Title, "Solo Leveling"):
				b.Kind = "Manhwa"
			}
			// Series suggestions deliberately leave volume and ISBN up to the owner.
			add(b)
		}
	}
	return books
}
