package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestIdentifiers(t *testing.T) {
	for _, bad := range []string{"9781421536254", "1234567890128", "978142153625", "979x421536255"} {
		if validISBN(bad) {
			t.Errorf("accepted %q", bad)
		}
	}
	b := Book{Title: " One  Piece ", Edition: " VIZ ", Volume: "01", ISBN: "978-1-4215-3625-5"}
	if !b.normalize() || b.Title != "One Piece" || b.Edition != "VIZ" || b.Volume != "1" || b.ISBN != "9781421536255" {
		t.Fatal(b)
	}
	for _, title := range []string{"One Piece, Vol. 1", "One Piece tomo 01", "One Piece nº 1", "One Piece 1"} {
		b := fromTitle(title, "VIZ", "9781421536255")
		if b.Title != "One Piece" || b.Volume != "1" {
			t.Fatal(title, b)
		}
	}
}
func TestVision(t *testing.T) {
	good := `{"status":"completed","output":[{"type":"reasoning"},{"content":[{"type":"output_text","text":"{\"books\":[{\"title\":\"Test\",\"volume\":\"3\",\"uncertain\":true}]}"}]}]}`
	books, err := readVision(strings.NewReader(good))
	if err != nil || len(books) != 1 || !books[0].Uncertain || books[0].Volume != "3" {
		t.Fatal(err, books)
	}
	for _, bad := range []string{strings.Replace(good, "completed", "incomplete", 1), `{"status":"completed","output":[{"content":[{"type":"refusal"}]}]}`, "{"} {
		if _, err := readVision(strings.NewReader(bad)); err == nil {
			t.Error("accepted a partial response")
		}
	}
}
func TestGuard(t *testing.T) {
	h := secure(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) }), "127.0.0.1:7480")
	for _, test := range []struct {
		host, header, site string
		want               int
	}{
		{"127.0.0.1:7480", "1", "same-origin", 204}, {"127.0.0.1:7480", "", "", 403}, {"localhost:7480", "1", "cross-site", 403}, {"example.org", "1", "", 403},
	} {
		r := httptest.NewRequest("POST", "http://"+test.host+"/api/scan", nil)
		r.Header.Set("X-Shelf", test.header)
		r.Header.Set("Sec-Fetch-Site", test.site)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != test.want {
			t.Error(test.host, w.Code)
		}
	}
}

func TestHostedGuard(t *testing.T) {
	const host = "shelf.example.org"
	h := secure(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) }), host)
	for name, want := range map[string]int{host: 204, "localhost:7480": 403, "127.0.0.1:7480": 403, "x." + host: 403} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", "http://"+name+"/", nil))
		if w.Code != want {
			t.Errorf("%s returned %d, want %d", name, w.Code, want)
		}
	}
}

func TestScanModel(t *testing.T) {
	t.Setenv("OPENAI_MODEL", "")
	payload := visionPayload([]byte("test"))
	if payload["model"] != "gpt-6.3-astra" || payload["reasoning"].(object)["effort"] != "low" {
		t.Fatal("Expected GPT-6.3 Astra with low reasoning effort")
	}
	if payload["input"].([]object)[0]["content"].([]object)[0]["detail"] != "high" || payload["store"] != false {
		t.Fatal("Scanner must keep high image detail and disable response storage")
	}
	t.Setenv("OPENAI_MODEL", "custom-model")
	override := visionPayload(nil)
	if override["model"] != "custom-model" || override["reasoning"] != nil {
		t.Fatal("Custom models should retain their own reasoning defaults")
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

func TestBindingClues(t *testing.T) {
	const input = `{"status":"completed","output":[{"content":[{"type":"output_text","text":"{\"books\":[{\"title\":\"Berserk\",\"language\":\"en\",\"edition\":\"Dark Horse\",\"binding\":\"Hardcover\",\"evidence\":\"Oversized black boards, red title and embossed brand\"},{\"title\":\"Vinland Saga\",\"binding\":\"Hardcover\"},{\"title\":\"Hellsing\"}]}"}]}]}`
	books, err := readVision(strings.NewReader(input))
	if err != nil || len(books) != 3 || books[0].Title != "Berserk Deluxe" || books[0].Binding != "Deluxe hardcover" || books[1].Title != "Vinland Saga" || !books[2].Uncertain {
		t.Fatal(books, err)
	}
}
