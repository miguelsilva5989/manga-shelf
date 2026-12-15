package catalog

import (
	"encoding/json"
	"net/url"
	"testing"
)

func TestJacketLookup(t *testing.T) {
	var result jacketResult
	err := json.Unmarshal([]byte(`{"docs":[{"editions":{"docs":[
 {"title":"My Dress‐Up Darling 11","language":["eng"],"cover_i":103},
 {"title":"My Dress-Up Darling 01","language":["eng"],"cover_i":104},
 {"title":"My Dress-Up Darling Official Fanbook 11","language":["eng"],"cover_i":105},
 {"title":"My Dress-Up Darling 11","language":["spa"],"cover_i":106},
 {"title":"My Dress-Up Darling 1-12","language":["eng"],"cover_i":107}
 ]}}]}`), &result)
	if err != nil {
		t.Fatal(err)
	}
	index := indexedArt(result, "My Dress-Up Darling", "eng")
	if len(index) != 2 || len(index["11"]) != 1 || index["11"][0] != "https://covers.openlibrary.org/b/id/103-M.jpg?default=false" || len(index["1"]) != 1 {
		t.Fatal(index)
	}
}

func TestJacketHosts(t *testing.T) {
	for link, want := range map[string]bool{"https://covers.openlibrary.org/b/id/109-M.jpg": true, "https://ia801601.us.archive.org/art.jpg": true, "https://www.normaeditorial.com/image.jpg": true, "https://example.com/image.jpg": false, "http://covers.openlibrary.org/image.jpg": false, "https://covers.openlibrary.org@localhost/": false} {
		u, err := url.Parse(link)
		if err != nil || allowedArtwork(u) != want {
			t.Fatal(link)
		}
	}
}

func TestPublisherJackets(t *testing.T) {
	b := Book{Title: "Look Back", Kind: "Manga", Language: "en", Edition: "VIZ"}
	const vizPage = `<a href="/manga-books/manga/look-back/product/7195" class="product-thumb">
 <img data-original="https://dw9to29mmj727.cloudfront.net/products/1974734641.jpg" /></a>`
	if !b.Normalize() || listingArt(b, vizPage) == "" {
		t.Fatal(b)
	}
	b.Volume = "1"
	if listingArt(b, vizPage) != "" {
		t.Fatal("one-shot used for numbered volume")
	}
	b.Title = "Darling in the Franxx"
	b.Volume = "1-2"
	const prhPage = `<img src="https://images2.penguinrandomhouse.com/cover/9781638581437" class="cover img-responsive" alt="DARLING in the FRANXX Vol. 1-2">`
	if listingArt(b, prhPage) == "" || isbn10("9781974734641") != "1974734641" {
		t.Fatal("range or ISBN conversion")
	}
}

func TestManhwaCover(t *testing.T) {
	b := Book{Title: "Solo Leveling: Side Stories", Kind: "Manhwa", Language: "en", Edition: "Ize Press", Volume: "14"}
	const page = `<a href="/titles/9798400904646-solo-leveling-vol-14-comic" class="hovered-shadow"><img class="test" src="https://images.yenpress.com/imgs/9798400904646.jpg?w=285&amp;h=422"></a>`
	if listingArt(b, page) != "https://images.yenpress.com/imgs/9798400904646.jpg?w=285&h=422" {
		t.Fatal("missing comic")
	}
	b.Kind = "Light novel"
	if listingArt(b, page) != "" || listingURL(b) != "" {
		t.Fatal("wrong format")
	}
}
