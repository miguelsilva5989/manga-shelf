package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestArtBookAndOmnibus(t *testing.T) {
	for _, q := range []string{"the art of stalker 2", "stalker 2", "the art of s t a l k e r 2 heart of chornobyl", stalkerArt.ISBN} {
		if list := printChoices(q, "en"); len(list) != 1 || list[0].Book != stalkerArt {
			t.Fatal(q, list)
		}
	}
	if len(printChoices("stalker 2", "es")) > 0 || !validISBN(stalkerArt.ISBN) {
		t.Fatal("wrong art edition")
	}
	if b := fromTitle("The Art of The Outer Worlds 2", "Dark Horse Books", ""); b.Kind != "Art book" || !b.Standalone || b.Volume != "" || !strings.HasSuffix(b.Title, "2") {
		t.Fatal(b)
	}
	if b := fromTitle("The Art of Some Game 2, Vol. 3", "Dark Horse", ""); b.Title != "The Art of Some Game 2" || b.Volume != "3" {
		t.Fatal(b)
	}
	if b := fromTitle("DARLING in the FRANXX Vol. 1–2", "Ghost Ship", ""); b.Volume != "1-2" || b.Title != "DARLING in the FRANXX" {
		t.Fatal(b)
	}
	body, _ := json.Marshal(object{"choices": []object{{"finish_reason": "stop", "message": object{"content": `{"books":[{"title":"The Art of Stalker 2","volume":"2","edition":"Dark Horse","kind":"Manga","language":"en"}]}`}}}})
	bs, err := readVision(strings.NewReader(string(body)))
	if err != nil || len(bs) != 1 || bs[0].Title != stalkerArt.Title || bs[0].Kind != "Art book" || bs[0].Volume != "" || !bs[0].Standalone {
		t.Fatal(bs, err)
	}
}
func TestEnglishOmnibus(t *testing.T) {
	const page = `<a class="series-volume" href="https://sevenseasentertainment.com/books/darling-in-the-franxx-vol-1-2/"><h3>DARLING in the FRANXX Vol. 1-2</h3> <b>Release Date</b>: Apr 05, 2022</br> <b>Format:</b> Manga</br> <b>ISBN:</b> 978-1-63858-143-7 </a>`
	list := seasPrints("darling-in-the-franxx", page, true)
	if len(list) != 1 || list[0].label() != "1-2" || len(seasEntries("darling-in-the-franxx", page)) > 0 {
		t.Fatal(list)
	}
	for label, code := range map[string]string{"1-2": "9781638581437", "1-3": "", "3-4": ""} {
		r := verifiedBundles("", map[string]string{label: code}, list, "2026-12-15")
		if (r != nil) != (label == "1-2") {
			t.Fatal(r)
		}
	}
	if verifiedBundles("", map[string]string{"1-2": "9781638582977"}, list, "2026-12-15") != nil {
		t.Fatal("wrong ISBN")
	}
}
