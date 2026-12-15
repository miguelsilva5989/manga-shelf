package main

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCatalogAssistant(t *testing.T) {
	b := Book{Title: "The Fable", Edition: "Kodansha", Volume: "1", Kind: "Manga", Language: "en", Label: "private list", artworkURL: "https://images.penguinrandomhouse.com/cover/700jpg/9798888772447"}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		if !strings.Contains(string(raw), "The Fable") || strings.Contains(string(raw), "private list") || strings.Contains(string(raw), "https://images.") {
			t.Error("wrong request fields")
		}
		io.WriteString(w, `{"status":"completed","output":[{"content":[{"type":"output_text","text":"{\"title\":\"The Fable Omnibus\",\"edition\":\"Kodansha\"}"}]}]}`)
	}))
	defer server.Close()
	p := provider{Name: "OpenAI", Model: "example", endpoint: server.URL}
	alias, ok := p.alternateListing(context.Background(), b)
	if !ok || alias.Title != "The Fable Omnibus" {
		t.Fatal(alias)
	}
	owned := map[int]string{1: ""}
	report := &Report{Releases: []Release{{Number: 1, ISBN: "9798888772447", Cover: b.artworkURL}}}
	if !verifyAlias(b, alias, report, owned) {
		t.Fatal("independent ISBN jacket confirmation failed")
	}
	if verifyAlias(b, alias, nil, owned) || verifyAlias(b, catalogAlias{Title: "Other", Edition: "Kodansha"}, report, owned) || verifyAlias(b, alias, report, map[int]string{1: "9781638581437"}) {
		t.Fatal("accepted conflicting data")
	}
	b.artworkURL = ""
	if verifyAlias(b, alias, report, owned) {
		t.Fatal("changed the edition without evidence")
	}
	if !verifyAlias(b, alias, report, map[int]string{1: "9798888772447"}) {
		t.Fatal("owned ISBN should verify alias")
	}
}
