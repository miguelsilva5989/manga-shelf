package catalog

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"app/internal/library"
)

func TestPrintProducts(t *testing.T) {
	title := Slug("Frieren: Beyond Journey’s End")
	if title != "frieren-beyond-journey-s-end" || Slug("Edición Especial") != "edicion-especial" {
		t.Fatal(title)
	}
	entries := products("VIZ", title, `<a href="/manga-books/manga/frieren-beyond-journey-s-end-volume-15-0/product/9113">
 <a href="/manga-books/manga/frieren-beyond-journey-s-end-volume-15-0/product/9113">
 <a href="/manga-books/manga/frieren-beyond-journey-s-end-box-set-volume-3-0/product/8">`)
	if len(entries) != 1 || entries[0].Number != 15 {
		t.Fatal(entries)
	}
	v, ok := product("VIZ", `<div class="o_release-date mar-b-md"><strong>Release</strong> December  8, 2026</div>
 <div class="o_isbn13 mar-b-md"><strong>ISBN-13</strong> 978-1-9747-6914-8</div>
 <meta property="og:image" content="https://dw9to29mmj727.cloudfront.net/products/1974761584.jpg">`, entries[0])
	if !ok || v.Date != "2026-12-08" || v.ISBN != "9781974769148" || v.Cover == "" {
		t.Fatal(v, ok)
	}
	entries = products("Norma Editorial", "frieren", `<a href="/ficha/manga/frieren/frieren-15"><a href="/ficha/manga/frieren/frieren-15-ed-especial"><a href="/ficha/manga/frieren/frieren-fanbook-1">`)
	if len(entries) != 1 || entries[0].Number != 15 {
		t.Fatal(entries)
	}
	v, ok = product("Norma Editorial", `"isbn": "978-84-679-8448-4", "datePublished":"2026-08-07"`, entries[0])
	if !ok || v.Date != "2026-08-07" || v.ISBN != "9788467984484" {
		t.Fatal(v, ok)
	}
	for _, bad := range []string{`"isbn":"9788467984484"`, `"datePublished":"2026-02-31","isbn":"9788467984484"`, `"datePublished":"2026-02-18","isbn":"9788467984485"`} {
		if _, ok := product("Norma Editorial", bad, entries[0]); ok {
			t.Fatal(bad)
		}
	}
}

type catalogMock func(*http.Request) (*http.Response, error)

func (f catalogMock) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestLibraryEditions(t *testing.T) {
	old := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = old })
	http.DefaultTransport = catalogMock(func(req *http.Request) (*http.Response, error) {
		if req.URL.Host != "openlibrary.org" || req.URL.Query().Get("lang") != "es" {
			t.Fatal(req.URL)
		}
		const sample = `{"docs":[{"editions":{"docs":[
 {"key":"/books/OL1M","title":"Test 1","language":["spa"],"publisher":["Print"],"format":["Paperback"],"publish_date":["2024-01-02"],"isbn":["9788467984484"]},
 {"key":"/books/OL2M","title":"Test 2","language":["eng"],"publisher":["Print"],"format":["Paperback"],"publish_date":["2024-01-02"],"isbn":["9781974761586"]},
 {"key":"/books/OL3M","title":"Test 3","language":["spa"],"publisher":["Print"],"format":["eBook"],"publish_date":["2024-01-02"],"isbn":["9781974769148"]},
 {"key":"/books/OL4M","title":"Test 4","language":["spa"],"publisher":["Other"],"format":["Paperback"],"publish_date":["2024-01-02"],"isbn":["9781974769148"]}
 ]}}]}`
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(sample))}, nil
	})
	b := Book{Title: "Test", Language: "es", Edition: "Print"}
	report := OpenLibrary(context.Background(), b, map[int]string{1: "9788467984484"}, "2026-03-01")
	if report == nil || !report.Partial || len(report.Releases) != 1 || report.Releases[0].Number != 1 {
		t.Fatal(report)
	}
	if OpenLibrary(context.Background(), b, map[int]string{1: "9781974761586"}, "2026-03-01") != nil {
		t.Fatal("mismatched ISBN")
	}
}

func TestPaperbackListings(t *testing.T) {
	const page = `<div class="book" ttl="My Dress-Up Darling 11" data-isbn="9781646092475" data-format="Paperback"><div class="img"><a href="/books/737077/my-dress-up-darling-11/">`
	list := prhEntries("my-dress-up-darling", page)
	if len(list) != 1 || list[0].Number != 11 {
		t.Fatal(list)
	}
	const metadata = `/9781646092475/","bookFormat":"https://schema.org/Paperback","datePublished":"2024-04-16"`
	v, ok := product(distributor, metadata, list[0])
	if !ok || v.Date != "2024-04-16" || v.Cover == "" {
		t.Fatal(v, ok)
	}
	if _, ok = product(distributor, metadata, Release{ISBN: "9781975363178"}); ok {
		t.Fatal("unrelated ISBN")
	}
	if _, ok = product(distributor, strings.ReplaceAll(metadata, "Paperback", "EBook"), list[0]); ok {
		t.Fatal("matched digital product")
	}
	list = yenEntries("oshi-no-ko", `href="/titles/9781975363178-oshi-no-ko-vol-1" href="/titles/9781975363178-oshi-no-ko-vol-1"`)
	if len(list) != 1 || list[0].Number != 1 {
		t.Fatal(list)
	}
	const detail = `Release Date</span><p class="info">Jan 17, 2023</p><p class="info">9781975363178</p>`
	if v, ok = product("Yen Press", detail, list[0]); !ok || v.Date != "2023-01-17" {
		t.Fatal(v, ok)
	}
	if _, ok = product("Yen Press", detail, Release{ISBN: "9781646092475"}); ok {
		t.Fatal("unrelated ISBN")
	}
}

func TestIvreaSpanishCount(t *testing.T) {
	const page = `ESTADO EN JAP&Oacute;N: 3 TOMOS PUBLICADOS. ESTADO EN ESPA&Ntilde;A:</strong> EN CURSO &ndash; 2 TOMOS PUBLICADOS
 href="https://www.editorialivrea.com/ESP/storage/photo-gallery/spyxfamily/spyxfamily01.jpg"
 href="https://www.editorialivrea.com/ESP/storage/2026/06/spyxfamily03.jpg"`
	r := ivreaSeries(ivrea+"titulo/spyxfamily/", "spyxfamily", page, "2026-03-01", map[int]string{1: ""})
	if r == nil || len(r.Releases) != 2 || !r.Releases[0].Published || r.Releases[0].Cover == "" || r.Releases[0].Date != "" {
		t.Fatal(r)
	}
	if ivreaSeries("", "spyxfamily", "ESTADO EN JAPÓN: 3 TOMOS PUBLICADOS", "", map[int]string{1: ""}) != nil {
		t.Fatal("counted Japanese editions")
	}
}

func TestDeluxeEdition(t *testing.T) {
	b := Book{Title: "Hellsing Deluxe", Edition: "Dark Horse", Language: "en", Kind: "Manga"}
	r := Publisher(context.Background(), b, map[int]string{1: ""}, nil, "2026-12-15", nil)
	if r == nil || len(r.Releases) != 3 || r.Releases[0].ISBN != "9781506715537" {
		t.Fatal(r)
	}
	if Publisher(context.Background(), b, map[int]string{1: "9781506738505"}, nil, "2026-12-15", nil) != nil {
		t.Fatal("mixed paperback and deluxe")
	}
}

func TestDeluxeHardcovers(t *testing.T) {
	list := prhEntries("vinland-saga-deluxe", `<div class="book" ttl="Vinland Saga Deluxe 1" data-isbn="9781646519781" data-format="Hardcover"><div class="img"><a href="/books/735829/vinland-saga-deluxe-1-by-makoto-yukimura/">`)
	if len(list) != 1 || !list[0].Hardcover {
		t.Fatal(list)
	}
	if v, ok := printProduct(`/9781646519781/","bookFormat":"https://schema.org/Hardcover","datePublished":"2024-02-06"`, list[0]); !ok || v.Date != "2024-02-06" {
		t.Fatal(v, ok)
	}
	for _, v := range darkHorseDeluxe("berserk-deluxe") {
		if !library.ValidISBN(v.ISBN) || v.Cover == "" {
			t.Fatal(v)
		}
	}
}
