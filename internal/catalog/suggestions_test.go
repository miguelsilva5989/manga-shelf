package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestSeriesSuggestions(t *testing.T) {
	var result jacketResult
	err := json.Unmarshal([]byte(`{"docs":[{"editions":{"docs":[
 {"title":"Solo Leveling, Vol. 1","language":["eng"],"publisher":["Yen On"]},
 {"title":"Going Solo","language":["eng"]},
 {"title":"Solo Leveling, Vol. 14 (comic)","language":["eng"],"publisher":["Ize Press"]}
 ]}}]}`), &result)
	got := suggestions(result, "solo lev", "en")
	if err != nil || len(got) != 2 || got[0].Kind != "Manhwa" || got[1].Kind != "Light novel" || got[0].ISBN != "" || got[1].Volume != "" {
		t.Fatal(got, err)
	}
	if len(suggestions(result, "solo lev", "es")) != 0 {
		t.Fatal("crossed languages")
	}
}

func TestSearchPublisherCacheAndOutages(t *testing.T) {
	old := http.DefaultTransport
	t.Cleanup(func() {
		http.DefaultTransport = old
		englishSeries.titles = nil
		englishSeries.refresh = time.Time{}
	})
	var vizCalls, olCalls int
	http.DefaultTransport = catalogMock(func(req *http.Request) (*http.Response, error) {
		if req.URL.Host == "www.viz.com" {
			vizCalls++
			if req.URL.Path != "/search/series_titles.js" || req.URL.RawQuery != "" {
				t.Fatal(req.URL)
			}
			if vizCalls > 1 {
				return nil, errors.New("offline")
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`// updated
var series_suggestions = [{"title":"Other: Before Blue Dragon"},{"title":"Blue Dragon"},{"title":"Demon Slayer: Kimetsu no Yaiba"}];`))}, nil
		}
		if req.URL.Host == "www.googleapis.com" || req.URL.Host == "itunes.apple.com" {
			return nil, errors.New("offline")
		}
		olCalls++
		if req.URL.Host != "openlibrary.org" || strings.ContainsAny(req.URL.Query().Get("q"), "*") {
			t.Fatal(req.URL)
		}
		if req.URL.Query().Get("lang") == "es" {
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"docs":[{"editions":{"docs":[{"title":"Blue Dragon 1","language":["spa"],"publisher":["Norma Editorial"]}]}}]}`))}, nil
		}
		return nil, errors.New("offline")
	})
	check := func(query, want string) {
		t.Helper()
		got, ok := Search(t.Context(), query, "en")
		if !ok || len(got) == 0 || got[0].Title != want || got[0].Edition != "VIZ" || got[0].Volume != "" || got[0].ISBN != "" {
			t.Fatal(query, got, ok)
		}
	}
	check("blue dra", "Blue Dragon")
	check("demon slayer", "Demon Slayer: Kimetsu no Yaiba")
	if vizCalls != 1 || olCalls != 0 {
		t.Fatal(vizCalls, olCalls)
	}
	englishSeries.refresh = time.Time{}
	check("blue dragon", "Blue Dragon")
	if vizCalls != 2 || olCalls != 0 {
		t.Fatal(vizCalls, olCalls)
	}
	if got, ok := Search(t.Context(), "blue dragon", "es"); !ok || len(got) != 1 || got[0].Language != "es" || got[0].Edition != "Norma Editorial" {
		t.Fatal(got, ok)
	}
	if got, ok := Search(t.Context(), "unknown title", "en"); ok || len(got) != 0 {
		t.Fatal(got, ok)
	}
	englishSeries.titles = nil
	check("demon slayer", "Demon Slayer: Kimetsu no Yaiba")
}

func TestSearchFallsBackWithoutMixingEditions(t *testing.T) {
	old := http.DefaultTransport
	t.Cleanup(func() { http.DefaultTransport = old })
	var calls []string
	googleDown := false
	http.DefaultTransport = catalogMock(func(r *http.Request) (*http.Response, error) {
		calls = append(calls, r.URL.Host)
		var data string
		switch r.URL.Host {
		case "openlibrary.org":
			return nil, context.DeadlineExceeded
		case "www.googleapis.com":
			if r.URL.Query().Get("langRestrict") != "es" {
				t.Fatal(r.URL)
			}
			if googleDown {
				return nil, errors.New("rate limited")
			}
			data = `{"totalItems":3,"items":[{"volumeInfo":{"language":"en","title":"Blue Lock 4"}},{"volumeInfo":{"language":"es","title":"Blue Lock 1","publisher":"Planeta Manga"}},{"volumeInfo":{"language":"es","title":"Blue Lock 2","publisher":"Planeta Manga"}}]}`
		case "itunes.apple.com":
			if r.URL.Query().Get("country") != "ES" {
				t.Fatal(r.URL)
			}
			data = `{"results":[{"kind":"ebook","trackName":"Unrelated","genres":["Manga"]},{"kind":"ebook","trackName":"Blue Lock Volume 9","genreIds":["10016"]},{"kind":"ebook","trackName":"Blue Lock Volume 8","genres":["Manga"]}]}`
		default:
			t.Fatal(r.URL)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	books, ok := Search(t.Context(), "blue lock", "es")
	if !ok || len(books) != 1 || books[0].Title != "Blue Lock" || books[0].Language != "es" || books[0].Evidence != "Google Books" || books[0].Volume != "" || len(calls) != 2 {
		t.Fatal(books, calls)
	}
	calls = nil
	googleDown = true
	books, ok = Search(t.Context(), "blue lock", "es")
	if !ok || len(books) != 1 || books[0].Title != "Blue Lock" || books[0].Evidence != "Apple Books" || !books[0].Uncertain || books[0].Language != "" || books[0].Edition != "" || books[0].ISBN != "" || books[0].Volume != "" || len(calls) != 3 {
		t.Fatal(books, calls)
	}
}
