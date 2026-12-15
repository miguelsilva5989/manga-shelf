package server

import (
	"net/http"
	"unicode/utf8"

	"app/internal/catalog"
	"app/internal/library"
)

func (s *shelf) lookup(w http.ResponseWriter, r *http.Request) {
	code := r.PathValue("isbn")
	if !library.ValidISBN(code) {
		problem(w, 400, "Use the 13-digit ISBN beginning with 978 or 979.")
		return
	}
	reply(w, 200, catalog.LookupISBN(r.Context(), code))
}

func (s *shelf) suggest(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	title := catalog.SearchTitle(q.Get("title"))
	lang := q.Get("lang")
	if lang == "" {
		lang = "en"
	}
	if utf8.RuneCountInString(title) < 3 || utf8.RuneCountInString(title) > 180 || library.Languages[lang] == "" {
		problem(w, 400, "Enter at least three characters and a supported language.")
		return
	}
	if choices := catalog.PrintChoices(title, lang); len(choices) > 0 {
		reply(w, 200, choices)
		return
	}
	books, ok := catalog.Search(r.Context(), title, lang)
	if !ok && len(books) == 0 {
		problem(w, 503, "Online search is unavailable. You can still add a book manually.")
		return
	}
	reply(w, 200, books)
}
