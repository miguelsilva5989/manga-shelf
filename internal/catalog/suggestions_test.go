package catalog

import (
	"encoding/json"
	"testing"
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
