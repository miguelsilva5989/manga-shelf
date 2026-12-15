package catalog

import (
	"encoding/json"
	"testing"

	"app/internal/library"
)

func TestNovelSuggestionsAndLookup(t *testing.T) {
	var result jacketResult
	err := json.Unmarshal([]byte(`{"docs":[{"subject":["Fiction"],"editions":{"docs":[
 {"title":"Dune","language":["eng"],"publisher":["Berkley"]},
 {"title":"Dune (comic)","language":["eng"],"publisher":["Press"]},
 {"title":"Dune","language":["spa"],"publisher":["Press"]}
 ]}},{"editions":{"docs":[{"title":"Test Handbook","language":["eng"],"publisher":["Press"]}]}}]}`), &result)
	if err != nil {
		t.Fatal(err)
	}
	books := suggestions(result, "dune", "en")
	if len(books) != 2 || books[0].Kind != "Novel" || !books[0].Standalone || books[1].Kind != "Comic" {
		t.Fatal(books)
	}
	books = suggestions(result, "handbook", "en")
	if len(books) != 1 || books[0].Kind != "Book" || !books[0].Standalone {
		t.Fatal(books)
	}
	books = suggestions(result, "lord of mysteries", "en")
	if len(books) != 1 || books[0].Kind != "Novel" || books[0].Volume != "" || books[0].Standalone || books[0].Edition != "Yen On" {
		t.Fatal(books)
	}
	b := fromTitle("Lord of Mysteries, Vol. 1: The Clown, Part I", "Yen Press LLC", "9798855413779")
	b.Language = "en"
	canonicalEdition(&b)
	if !b.Normalize() || b.Title != books[0].Title || b.Kind != books[0].Kind || b.Edition != books[0].Edition || b.Volume != "1" {
		t.Fatal(b)
	}
	if len(suggestions(result, "lord of mysteries", "es")) != 0 {
		t.Fatal("crossed languages")
	}
}

func TestNovelPublisherMatchesOnlyPrintNovel(t *testing.T) {
	const page = `<title>Lord of Mysteries | Novels | Yen Press</title>
 <a href="/titles/9798855413779-lord-of-mysteries-vol-1"><img src="https://images.yenpress.com/imgs/9798855413779.jpg"></a>
 <a href="/titles/9798855414271-lord-of-mysteries-vol-2-comic"><img src="https://images.yenpress.com/imgs/9798855414271.jpg"></a>`
	b := Book{Title: "Lord of Mysteries", Edition: "Yen On", Volume: "1", Kind: "Novel", Language: "en"}
	if entries := yenEditionEntries(b, page); len(entries) != 1 || entries[0].Number != 1 || listingArt(b, page) == "" || listingURL(b) != yen+"/series/lord-of-mysteries" {
		t.Fatal(entries)
	}
	b.ISBN = "9798855414271"
	if listingArt(b, page) != "" {
		t.Fatal("wrong ISBN")
	}
	b.ISBN = ""
	b.Kind = "Manga"
	if listingArt(b, page) != "" {
		t.Fatal("wrong type")
	}
}

func TestYenMangaArtworkComesFromPrintListing(t *testing.T) {
	b := Book{Title: "Please Put Them On, Takamine-san", Edition: "Yen Press", Language: "en", Kind: "Manga", Volume: "1"}
	const page = `<title>Please Put Them On, Takamine-san | Manga | Yen Press</title>
 <a href="/titles/9781975321635-please-put-them-on-takamine-san-vol-1"><img src="https://images.yenpress.com/imgs/9781975321635.jpg"></a>`
	if got := listingArt(b, page); got != "https://images.yenpress.com/imgs/9781975321635.jpg" {
		t.Fatal(got)
	}
	b.ISBN = "9781975321659"
	if listingArt(b, page) != "" {
		t.Fatal("used another volume's cover")
	}
}

func TestIdentifiers(t *testing.T) {
	for _, bad := range []string{"9781421536254", "1234567890128", "978142153625", "979x421536255"} {
		if library.ValidISBN(bad) {
			t.Errorf("accepted %q", bad)
		}
	}
	b := Book{Title: " One  Piece ", Edition: " VIZ ", Volume: "01", ISBN: "978-1-4215-3625-5"}
	if !b.Normalize() || b.Title != "One Piece" || b.Edition != "VIZ" || b.Volume != "1" || b.ISBN != "9781421536255" {
		t.Fatal(b)
	}
	for _, title := range []string{"One Piece, Vol. 1", "One Piece tomo 01", "One Piece nº 1", "One Piece 1"} {
		b := fromTitle(title, "VIZ", "9781421536255")
		if b.Title != "One Piece" || b.Volume != "1" {
			t.Fatal(title, b)
		}
	}
}

func TestParenthesizedVolume(t *testing.T) {
	b := fromTitle("[Oshi no Ko] (1)", "Yen Press", "9781975363178")
	if b.Title != "[Oshi no Ko]" || b.Volume != "1" {
		t.Fatal(b)
	}
	if got := fromTitle("Edition (2024)", "", ""); got.Volume != "" {
		t.Fatal(got)
	}
}
