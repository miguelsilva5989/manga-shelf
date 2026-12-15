package assistant

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"app/internal/library"
	"app/internal/tools"
)

type fixture struct{ books, wishes []library.Book }

func (f fixture) Books(context.Context) ([]library.Book, error)    { return f.books, nil }
func (f fixture) Wishlist(context.Context) ([]library.Book, error) { return f.wishes, nil }

func sample() fixture {
	b := library.Book{ID: 1, Title: "A & B", Volume: "1", Edition: "Press", Language: "en", Kind: "Manga", Label: "PRIVATE", ISBN: "9781421536255",
		Report: &library.Report{Source: "Example", Checked: "2026-01-01", Releases: []library.Release{
			{Number: 1, Published: true}, {Number: 2, Published: true, USD: 1549, Cover: "PRIVATE"}, {Number: 3, Date: "2027-01-01"}, {Number: 4},
		}}}
	other := b
	other.ID, other.Language, other.Edition = 2, "es", "PRIVATE"
	wish := b
	wish.Volume, wish.ISBN, wish.Report = "2", "", nil
	return fixture{[]library.Book{b, other}, []library.Book{wish, other}}
}

func TestAskScopedStreaming(t *testing.T) {
	for _, responses := range []bool{true, false} {
		t.Run(fmt.Sprintf("responses=%t", responses), func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				raw, _ := io.ReadAll(r.Body)
				var body object
				if r.Method != "POST" || r.Header.Get("Authorization") != "Bearer PRIVATE" || json.Unmarshal(raw, &body) != nil || body["model"] != "model" || strings.Contains(string(raw), "PRIVATE") {
					t.Error("unexpected request or leak of provider credentials, private metadata or another edition")
					w.WriteHeader(400)
					return
				}
				if responses && (body["store"] != false || body["input"] == nil) || !responses && body["messages"] == nil {
					t.Error("wrong wire format")
				}
				if !strings.Contains(string(raw), "selectedVolume") || !strings.Contains(string(raw), "Hardcovers") {
					t.Error("missing context")
				}
				if body["stream"] == false {
					if strings.Contains(string(raw), "Example") || body["tool_choice"] != "required" || body["tools"] == nil {
						t.Error("sent catalog before choosing tools or failed to require tools")
					}
					if responses {
						fmt.Fprint(w, `{"status":"completed","output":[{"type":"reasoning"},{"type":"function_call","name":"get_missing_volumes","arguments":"{}"},{"type":"function_call","name":"get_wishlist","arguments":"{}"}]}`)
					} else {
						fmt.Fprint(w, `{"choices":[{"message":{"tool_calls":[{"function":{"name":"get_missing_volumes","arguments":"{}"}},{"function":{"name":"get_wishlist","arguments":"{}"}}]}}]}`)
					}
					return
				}
				if !strings.Contains(string(raw), "Example") || body["tools"] != nil {
					t.Error("expected saved catalog data only in the final prompt")
				}
				w.Header().Set("Content-Type", "text/event-stream")
				if responses {
					fmt.Fprint(w, "event: response.output_text.delta\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"Vol. \"}\n\ndata: {\"type\":\"response.output_text.delta\",\"delta\":\"2\"}\n\ndata: {\"type\":\"response.completed\"}\n\n")
				} else {
					fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"Vol. \"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\"2\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n")
				}
			}))
			defer srv.Close()
			p := Provider{Name: "Fixture", Endpoint: srv.URL, Model: "model", Key: "PRIVATE", Responses: responses}
			var sources []Source
			var chunks []string
			err := Ask(t.Context(), sample(), Prices{Currency: "EUR"}, p, Request{BookID: 1, Volume: true, Question: "What is missing?", Preferences: "Hardcovers"}, func(e Event) error {
				if e.Source != nil {
					sources = append(sources, *e.Source)
				} else {
					chunks = append(chunks, e.Text)
				}
				return nil
			})
			if err != nil || len(sources) != 3 || len(chunks) != 2 || strings.Join(chunks, "") != "Vol. 2" {
				t.Fatalf("sources %v, chunks %q, err %v", sources, chunks, err)
			}
			if sources[0].Result.(tools.Page[tools.SeriesInfo]).Total != 1 || sources[1].Result.(tools.Page[tools.ReleaseInfo]).Total != 1 || sources[2].Result.(tools.Page[tools.BookInfo]).Total != 1 {
				t.Fatal(sources)
			}
		})
	}
}

func TestPlan(t *testing.T) {
	f := sample()
	run := func(currency string, budget int, skip bool, prices map[string]int) plan {
		t.Helper()
		var got plan
		err := Ask(t.Context(), f, Prices{Currency: currency, Prices: prices}, Provider{}, Request{Quick: "plan_purchases", Budget: budget, BookID: 1, SkipWishlist: skip}, func(e Event) error {
			if e.Source != nil {
				got = e.Source.Result.(plan)
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	if p := run("EUR", 1200, false, nil); p.Count != 1 || p.TotalCents != 1200 || p.Items[0].Volume != "2" {
		t.Fatal(p)
	}
	if run("EUR", 1199, false, nil).Count != 0 || run("EUR", 99999, true, nil).Count != 0 {
		t.Fatal("exceeded budget or included saved wish")
	}
	if p := run("USD", 99999, false, nil); p.TotalCents != 1549 {
		t.Fatal(p)
	}
	if p := run("USD", 99999, false, map[string]int{`USD["a & b","press","en","Manga"]`: 1100}); p.TotalCents != 1100 {
		t.Fatal(p)
	}
	f.books[0].Report.Releases[0].ISBN = "9781974761586"
	if run("EUR", 99999, false, nil).Count != 0 {
		t.Fatal("used conflicting catalog")
	}
}

func TestErrors(t *testing.T) {
	for _, tc := range []struct {
		status     int
		body, want string
	}{
		{401, "PRIVATE", "credentials"},
		{429, "PRIVATE", "quota"},
		{200, `{"choices":[{"message":{"tool_calls":[{"function":{"name":"delete_book","arguments":"{}"}}]}}]}`, "Unsupported shelf query"},
		{200, `{"choices":[{"message":{"tool_calls":[{"function":{"name":"search_books","arguments":"null"}}]}}]}`, "filters"},
	} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(tc.status); fmt.Fprint(w, tc.body) }))
		err := Ask(t.Context(), sample(), Prices{}, Provider{Endpoint: srv.URL}, Request{Question: "What?"}, func(Event) error { t.Error("unexpected reply"); return nil })
		srv.Close()
		if err == nil || !strings.Contains(err.Error(), tc.want) || strings.Contains(err.Error(), "PRIVATE") {
			t.Fatal(err)
		}
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"partial\"}}]}\n\n")
	}))
	defer srv.Close()
	p := Provider{Endpoint: srv.URL}
	if err := p.answer(t.Context(), object{}, func(string) error { return nil }); err == nil {
		t.Fatal("accepted truncated stream")
	}
	if err := p.answer(t.Context(), object{}, func(string) error { return context.Canceled }); err != context.Canceled {
		t.Fatal(err)
	}
}

func TestLocalPagination(t *testing.T) {
	f := sample()
	f.books[0].Report.Releases = nil
	for day := 14; day > 0; day-- {
		f.books[0].Report.Releases = append(f.books[0].Report.Releases, library.Release{Number: day + 1, Date: fmt.Sprintf("2027-01-%02d", day)})
	}
	var page tools.Page[tools.ReleaseInfo]
	for _, offset := range []int{0, 12} {
		err := Ask(t.Context(), f, Prices{}, Provider{}, Request{Quick: "get_upcoming_releases", BookID: 1, Offset: offset}, func(e Event) error {
			if e.Source != nil && e.Source.Tool == "get_upcoming_releases" {
				page = e.Source.Result.(tools.Page[tools.ReleaseInfo])
			}
			return nil
		})
		if err != nil || page.Total != 14 || len(page.Items) != min(12, 14-offset) || page.Items[0].Date != fmt.Sprintf("2027-01-%02d", 1+offset) {
			t.Fatalf("page %+v err %v", page, err)
		}
	}
}

func TestMissingPriceQuestion(t *testing.T) {
	books := []library.Book{
		{ID: 2, Title: "Darling in the Franxx", Edition: "Ghost Ship", Volume: "1", Language: "en", Kind: "Manga", Report: &library.Report{Releases: []library.Release{{Number: 2, Published: true}}}},
		{ID: 1, Title: "My Dress-Up Darling", Edition: "Seinen Manga", Volume: "13", Language: "en", Kind: "Manga", Report: &library.Report{
			Checked: "2026-03-01", Source: "Publisher", Releases: []library.Release{
				{Number: 13, Published: true},
				{Number: 14, Published: true, ISBN: "9781646094325", USD: 1499},
				{Number: 15, Published: true, ISBN: "9781646094998"},
				{Number: 16, Date: "2027-01-01"},
			}}},
	}
	question := "current price on my dress up darling missing books"
	if mentionedTitle(books, "compare my dress-up darling and darling in the franxx") != "" || mentionedTitle(books, "Darling") != "" {
		t.Fatal("resolved an ambiguous title")
	}
	for _, args := range []string{"Darling", "My Dress Up Darling", ""} {
		t.Run(args, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				raw, _ := io.ReadAll(r.Body)
				if strings.Contains(string(raw), "Franxx") {
					t.Error("unrelated book leaked into provider request")
				}
				if !strings.Contains(string(raw), "shelfResults") {
					calls := []call{{Name: "get_series", Arguments: `{"query":"Darling"}`}}
					if args != "" {
						calls = append(calls, call{Name: "get_missing_volumes", Arguments: fmt.Sprintf(`{"query":%q}`, args)})
					}
					var out []object
					for _, c := range calls {
						out = append(out, object{"type": "function_call", "name": c.Name, "arguments": c.Arguments})
					}
					json.NewEncoder(w).Encode(object{"status": "completed", "output": out})
					return
				}
				if !strings.Contains(string(raw), "pageCostCents") || !strings.Contains(string(raw), "2400") {
					t.Error("missing price context")
				}
				fmt.Fprint(w, "data: {\"type\":\"response.output_text.delta\",\"delta\":\"Test\"}\n\ndata: {\"type\":\"response.completed\"}\n\n")
			}))
			defer srv.Close()
			var results []Source
			err := Ask(t.Context(), fixture{books: books}, Prices{Currency: "EUR"}, Provider{Endpoint: srv.URL, Responses: true}, Request{Question: question}, func(e Event) error {
				if e.Source != nil {
					results = append(results, *e.Source)
				}
				return nil
			})
			if err != nil || len(results) != 2 || results[0].Result.(tools.Page[tools.SeriesInfo]).Total != 1 {
				t.Fatalf("err %v results %+v", err, results)
			}
			got := results[1].Result.(estimate)
			if got.Total != 2 || len(got.Items) != 2 || got.PageCost != 2400 || got.Items[0].Basis != "default" || got.Items[0].ListUSD != 1499 || got.Items[1].ISBN != "9781646094998" {
				t.Fatal(got)
			}
		})
	}
}
