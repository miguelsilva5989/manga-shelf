package server

import (
	"encoding/json"
	"net/http/httptest"
	"net/url"
	"testing"

	"app/internal/catalog"
	"app/internal/library"
)

func TestManualPrintChoices(t *testing.T) {
	var s shelf
	for _, tc := range []struct {
		query  string
		count  int
		volume string
		isbn   string
	}{
		{"lord of mysteries", 6, "1", "9798855413779"},
		{"Lord of Myst", 6, "1", "9798855413779"},
		{"Lord of the Mysteries", 6, "1", "9798855413779"},
		{"The Clow", 3, "1", "9798855413779"},
		{"The Clown Part 1", 1, "1", "9798855413779"},
		{"Clown, Part I", 1, "1", "9798855413779"},
		{"Lord of Mysteries, Vol. 1: The Clown, Part I", 1, "1", "9798855413779"},
		{"Lord of Mysteries — The Clown, Part II", 1, "2", "9798855414271"},
		{"LOTM 3", 1, "3", "9798855414288"},
		{"The Faceless Part 1", 1, "4", "9798855414295"},
		{"9798855442014", 1, "5", "9798855442014"},
	} {
		t.Run(tc.query, func(t *testing.T) {
			w := httptest.NewRecorder()
			s.suggest(w, httptest.NewRequest("GET", "/api/suggest?title="+url.QueryEscape(tc.query), nil))
			var got []catalog.PrintChoice
			if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || len(got) != tc.count {
				t.Fatal(err, w.Body.String())
			}
			first := got[0]
			if first.Title != "Lord of Mysteries" || first.Kind != "Novel" || first.Language != "en" || first.Edition != "Yen On" || first.Binding != "Paperback" || first.Standalone || first.Volume != tc.volume || first.ISBN != tc.isbn || first.Subtitle == "" || !library.ValidISBN(first.ISBN) {
				t.Fatal(first)
			}
			if tc.count == 6 && (got[5].Volume != "" || got[5].ISBN != "") {
				t.Fatal("missing series-only option")
			}
			req := httptest.NewRequest("GET", "/api/isbn/"+tc.isbn, nil)
			req.SetPathValue("isbn", tc.isbn)
			w = httptest.NewRecorder()
			s.lookup(w, req)
			var scanned Book
			if err := json.Unmarshal(w.Body.Bytes(), &scanned); err != nil || scanned != first.Book {
				t.Fatal(err, scanned)
			}
		})
	}
	if len(catalog.PrintChoices("lord of mysteries", "es")) > 0 || len(catalog.PrintChoices("the clown part 4", "en")) > 0 || len(catalog.PrintChoices("lord of mysteries 10", "en")) > 0 || len(catalog.PrintChoices("the", "en")) > 0 {
		t.Fatal("matched an unrelated query, edition or language")
	}
}
