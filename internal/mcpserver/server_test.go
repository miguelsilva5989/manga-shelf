package mcpserver

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"app/internal/library"
	"app/internal/tools"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type fixture struct {
	books, wishes []library.Book
	err           error
}

func (f fixture) Books(context.Context) ([]library.Book, error)    { return f.books, f.err }
func (f fixture) Wishlist(context.Context) ([]library.Book, error) { return f.wishes, f.err }

func connect(t *testing.T, data fixture) *mcp.ClientSession {
	t.Helper()
	ctx := t.Context()
	a, b := mcp.NewInMemoryTransports()
	server, err := newServer(data).Connect(ctx, a, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { server.Close() })
	client := mcp.NewClient(&mcp.Implementation{Name: "test-client", Version: "1"}, nil)
	session, err := client.Connect(ctx, b, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { session.Close() })
	return session
}

type args = map[string]any

func call[T any](t *testing.T, session *mcp.ClientSession, name string, in args) T {
	t.Helper()
	res, err := session.CallTool(t.Context(), &mcp.CallToolParams{Name: name, Arguments: in})
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(res)
	if err != nil || res.IsError || res.StructuredContent == nil || strings.Contains(string(raw), "PRIVATE") {
		t.Fatalf("%s failed or leaked a private field: %s (%v)", name, raw, err)
	}
	data, err := json.Marshal(res.StructuredContent)
	if err != nil {
		t.Fatal(err)
	}
	var out T
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestTools(t *testing.T) {
	report := &library.Report{Source: "Example", Checked: "2026-03-01", Partial: true, Releases: []library.Release{
		{Number: 1, Date: "2026-01-01", Cover: "PRIVATE"}, {Number: 2, Published: true}, {Number: 3, Date: "2026-04-01"},
	}}
	s := connect(t, fixture{
		books: []library.Book{
			{ID: 3, Title: "A Series", Volume: "4", Inferred: "Press", Language: "en", Kind: "Manga", Label: "PRIVATE", Report: report},
			{ID: 2, Title: "A Series", Volume: "1", Edition: "Press", Language: "en", Kind: "Manga", ISBN: "9781421536255", ArtworkURL: "PRIVATE"},
			{ID: 1, Title: "A Series", Volume: "1", Edition: "Press", Language: "es", Kind: "Manga"},
		},
		wishes: []library.Book{{Title: "Wishlist Only", Language: "en", Kind: "Book"}},
	})
	list, err := s.ListTools(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(list.Tools) != 7 {
		t.Fatalf("unexpected tools: %v", list.Tools)
	}
	for _, tool := range list.Tools {
		a := tool.Annotations
		if a == nil || !a.ReadOnlyHint || a.OpenWorldHint == nil || *a.OpenWorldHint || tool.OutputSchema == nil {
			t.Errorf("missing tool metadata for %s", tool.Name)
		}
	}
	stats := call[tools.Stats](t, s, "get_collection_stats", args{})
	if stats.Books != 3 || stats.Editions != 2 || stats.WithReport != 1 || stats.Partial != 1 || stats.Missing != 1 || stats.Upcoming != 1 {
		t.Fatal(stats)
	}
	q := args{"query": "  SERies", "edition": "press", "language": "EN", "kind": "manga", "limit": 1}
	books := call[tools.Page[tools.BookInfo]](t, s, "search_books", q)
	if books.Total != 2 || len(books.Items) != 1 || books.NextOffset != 1 || !books.Items[0].InferredEdition {
		t.Fatal(books)
	}
	q["offset"] = books.NextOffset
	next := call[tools.Page[tools.BookInfo]](t, s, "search_books", q)
	if len(next.Items) != 1 || next.Items[0].ID != 2 || next.NextOffset != 0 {
		t.Fatal(next)
	}
	if result := call[tools.Page[tools.BookInfo]](t, s, "search_books", args{"query": "978-1-4215-3625-5"}); result.Total != 1 {
		t.Fatal(result)
	}
	if result := call[tools.Page[tools.BookInfo]](t, s, "get_wishlist", args{}); len(result.Items) != 1 || result.Items[0].Title != "Wishlist Only" {
		t.Fatal(result)
	}
	if result := call[tools.Page[tools.SeriesInfo]](t, s, "get_series", args{"language": "en"}); len(result.Items) != 1 || result.Items[0].Catalog != "partial" || result.Items[0].Owned != 2 {
		t.Fatal(result)
	}
	for tool, want := range map[string]string{"get_release_report": "123", "get_missing_volumes": "2", "get_upcoming_releases": "3"} {
		result := call[tools.Page[tools.ReleaseInfo]](t, s, tool, args{})
		got := ""
		for _, v := range result.Items {
			got += v.Volume
			if !v.Partial || v.Checked != report.Checked || v.Source != report.Source {
				t.Fatal(v)
			}
		}
		if got != want {
			t.Errorf("%s returned %q", tool, got)
		}
	}
	empty := call[tools.Page[tools.ReleaseInfo]](t, s, "get_missing_volumes", args{"language": "es", "offset": 999})
	if empty.Total != 0 || empty.Items == nil || len(empty.Items) != 0 {
		t.Fatal(empty)
	}
}

func TestInvalidFiltersAndReadErrors(t *testing.T) {
	s := connect(t, fixture{err: errors.New("PRIVATE connection details")})
	for _, in := range []args{{"limit": 0}, {"limit": 101}, {"offset": -1}, {"language": "invalid"}, {}} {
		res, err := s.CallTool(t.Context(), &mcp.CallToolParams{Name: "search_books", Arguments: in})
		if err != nil {
			t.Fatal(err)
		}
		data, _ := json.Marshal(res)
		if !res.IsError || strings.Contains(string(data), "PRIVATE") || strings.Contains(string(data), tools.ErrRead.Error()) != (len(in) == 0) {
			t.Fatal(string(data))
		}
	}
	for _, dsn := range []string{"", "host=localhost password='PRIVATE"} {
		if err := Run(t.Context(), dsn); err == nil || strings.Contains(err.Error(), "PRIVATE") {
			t.Fatal(err)
		}
	}
}
