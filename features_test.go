package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestOneShotsAndUnreadableSpines(t *testing.T) {
	text := `{"books":[{"title":"Look Back","volume":"1"},{"title":"Goodbye, Eri"},{"title":"Standalone","standalone":true},{"title":"Unreadable"},{"title":"Solo Leveling: Side Stories","volume":"14","edition":"Yen Press","kind":"Manhwa","language":"en"}]}`
	raw, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"finish_reason": "stop", "message": map[string]string{"content": text}}}})
	bs, err := readVision(strings.NewReader(string(raw)))
	if err != nil || len(bs) != 5 {
		t.Fatal(err)
	}
	for i := range 3 {
		if bs[i].Volume != "" || !bs[i].Standalone || !bs[i].normalize() {
			t.Fatal(bs[i])
		}
	}
	if !bs[3].Uncertain || bs[3].Standalone || bs[4].Title != "Solo Leveling" || bs[4].Edition != "Ize Press" {
		t.Fatal(bs)
	}
}
func TestTransfer(t *testing.T) {
	csv := []byte("\xef\xbb\xbftitle,volume,edition,label\r\n\"Goodbye, Eri\",,VIZ,One-shots\r\n'=Formula,003,,\n")
	items, err := readBooks(csv)
	if err != nil || len(items) != 2 || items[0].Volume != "" || items[0].Label != "One-shots" || items[1].Volume != "3" || exportCell(items[1].Title) != "'=Formula" {
		t.Fatal(err, items)
	}
	for _, value := range []string{`[{"title":"A","volume":"1"},{"title":"B","isbn":"1"}]`, "title,volume\n,1", "dummy", "[]"} {
		if _, err := readBooks([]byte(value)); err == nil {
			t.Fatal(value)
		}
	}
}
func TestNoticeWindowsAndOwnership(t *testing.T) {
	var now = time.Date(2026, 1, 1, 15, 0, 0, 0, time.UTC)
	b := Book{Title: "A", Volume: "1", Language: "en", Kind: "Manga", Report: &Report{Releases: []Release{{Number: 1, Date: "2026-01-01"}, {Number: 2, Date: "2026-01-08"}, {Number: 3, Date: "2026-01-09"}}}}
	first := dueNotices([]Book{b}, now)
	second := dueNotices([]Book{b}, now.AddDate(0, 0, 7))
	if len(first) != 1 || len(second) != 1 || first[0].Tag == second[0].Tag {
		t.Fatal(first, second)
	}
	b2 := b
	b2.Volume = "2"
	b2.Report = nil
	if len(dueNotices([]Book{b, b2}, now)) != 0 {
		t.Fatal("owned book")
	}
	b2.Language = "es"
	if len(dueNotices([]Book{b, b2}, now)) != 1 {
		t.Fatal("different edition")
	}
	for _, bad := range []string{"http://web.push.apple.com/foo", "https://web.push.apple.com@example.org/foo", "https://localhost/a", "https://fcm.googleapis.com:443/x", "https://fcm.googleapis.com.example.org/test"} {
		if pushHost(bad) {
			t.Fatal(bad)
		}
	}
	if !pushHost("https://web.push.apple.com/example") {
		t.Fatal("Apple push")
	}
}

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
