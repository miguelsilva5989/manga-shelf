package main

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
