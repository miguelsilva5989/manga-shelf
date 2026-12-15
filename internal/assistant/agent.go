// Package assistant selects read-only shelf queries and streams grounded replies.
package assistant

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"app/internal/library"
	"app/internal/tools"
)

type Turn struct {
	Question string `json:"question"`
	Answer   string `json:"answer"`
}
type Request struct {
	Locale       string `json:"locale,omitempty"`
	SkipWishlist bool   `json:"skipWishlist,omitempty"`
	Question     string `json:"question"`
	History      []Turn `json:"history,omitempty"`
	Preferences  string `json:"preferences,omitempty"`
	BookID       int64  `json:"bookId,omitempty"`
	Volume       bool   `json:"volume,omitempty"`
	Quick        string `json:"quick,omitempty"`
	Offset       int    `json:"offset,omitempty"`
	Budget       int    `json:"budget,omitempty"`
	Currency     string `json:"currency,omitempty"`
}

type Source struct {
	Tool   string `json:"tool"`
	Result any    `json:"result"`
}
type Event struct {
	Text   string  `json:"text,omitempty"`
	Source *Source `json:"source,omitempty"`
	Error  string  `json:"error,omitempty"`
	Done   bool    `json:"done,omitempty"`
}

func (r Request) Validate() error {
	if r.Offset < 0 || len(r.History) > 4 || utf8.RuneCountInString(r.Question) > 2000 || utf8.RuneCountInString(r.Preferences) > 600 || r.BookID < 0 || (r.Volume && r.BookID == 0) {
		return errors.New("Shorten the question or start a new conversation.")
	}
	for _, t := range r.History {
		if utf8.RuneCountInString(t.Question) > 2000 || utf8.RuneCountInString(t.Answer) > 1600 {
			return errors.New("Too much conversation history. Start a new chat.")
		}
	}
	switch r.Quick {
	case "":
		if strings.TrimSpace(r.Question) == "" {
			return errors.New("Enter a question.")
		}
	case "get_collection_stats", "get_missing_volumes", "get_upcoming_releases", "get_wishlist":
	case "plan_purchases":
		if r.Budget < 1 || r.Budget > 99999999 {
			return errors.New("Enter a positive budget up to 999999.99.")
		}
	default:
		return errors.New("Unknown shelf shortcut.")
	}
	return nil
}

// One question gets one snapshot. Restrict every lookup to the selected
// edition before applying any model-supplied filters.
type snapshot struct {
	books  []library.Book
	wishes []library.Book
	store  tools.Reader
	scope  *library.Series
	prices Prices
}

func (s *snapshot) Books(context.Context) ([]library.Book, error) { return s.books, nil }
func (s *snapshot) Wishlist(ctx context.Context) ([]library.Book, error) {
	if s.wishes == nil {
		all, err := s.store.Wishlist(ctx)
		if err != nil {
			return nil, tools.ErrRead
		}
		s.wishes = []library.Book{}
		for _, b := range all {
			if s.scope == nil || b.Series().Key() == s.scope.Key() {
				s.wishes = append(s.wishes, b)
			}
		}
	}
	return s.wishes, nil
}

type call struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}

type arguments struct {
	focusTitle string
	tools.Filter
	Budget        int    `json:"budgetCents,omitempty"`
	Currency      string `json:"currency,omitempty"`
	SkipWishes    bool   `json:"skipWishlist,omitempty"`
	IncludePrices bool   `json:"includePrices,omitempty"`
}

func (s *snapshot) lookup(ctx context.Context, name string, a arguments) (any, error) {
	q := a.Filter
	q.Limit = new(12)
	if name != "get_collection_stats" {
		if name == "get_wishlist" {
			if a.focusTitle != "" && strings.Contains(words(a.focusTitle), words(q.Query)) {
				q.Query = a.focusTitle
			}
		} else {
			s, q.Query = s.focus(a.focusTitle, q.Query)
		}
	}
	switch name {
	case "get_collection_stats":
		return tools.Summary(s)(ctx, struct{}{})
	case "get_series":
		return tools.SeriesList(s)(ctx, q)
	case "search_books":
		return tools.BookList(s.Books)(ctx, q)
	case "get_wishlist":
		return tools.BookList(s.Wishlist)(ctx, q)
	case "get_missing_volumes":
		page, err := tools.ReleaseList(s, "missing")(ctx, q)
		if err == nil && a.IncludePrices {
			return s.estimate(page), nil
		}
		return page, err
	case "get_upcoming_releases":
		return tools.ReleaseList(s, "upcoming")(ctx, q)
	case "get_release_report":
		return tools.ReleaseList(s, "")(ctx, q)
	case "plan_purchases":
		return s.plan(ctx, q, a)
	}
	return nil, errors.New("Unsupported shelf query.")
}

func localAnswer(tool string, result any, spanish bool) string {
	switch v := result.(type) {
	case tools.Stats:
		if spanish {
			return fmt.Sprintf("Libros en tu colección · %d. Ediciones con catálogo · %d de %d. Tomos publicados que faltan · %d. Próximos lanzamientos · %d.", v.Books, v.WithReport, v.Editions, v.Missing, v.Upcoming)
		}
		return fmt.Sprintf("Books on your shelf · %d. Catalog coverage · %d of %d editions. Verified missing · %d. Upcoming · %d.", v.Books, v.WithReport, v.Editions, v.Missing, v.Upcoming)
	case tools.Page[tools.BookInfo]:
		if spanish {
			return fmt.Sprintf("Lista de deseos · %d. Se muestran %d.", v.Total, len(v.Items))
		}
		return fmt.Sprintf("Wishlist entries · %d. Showing %d.", v.Total, len(v.Items))
	case tools.Page[tools.ReleaseInfo]:
		label := "Verified missing volumes"
		if spanish {
			label = "Tomos publicados que faltan"
		}
		if tool == "get_upcoming_releases" {
			label = "Scheduled after the last catalog check"
			if spanish {
				label = "Anunciados para después de la última consulta"
			}
		}
		if spanish {
			return fmt.Sprintf("%s · %d. Consulta las fechas y la cobertura del catálogo. No se incluyen los posibles huecos.", label, v.Total)
		}
		return fmt.Sprintf("%s · %d. Check the report dates and coverage below. Unverified gaps are excluded.", label, v.Total)
	case plan:
		if v.Count == 0 {
			if spanish {
				return "No encontré tomos pendientes confirmados dentro de este presupuesto."
			}
			return "No verified missing volumes matched this budget and selection."
		}
		if spanish {
			return fmt.Sprintf("Selección de compra · %d. Coste estimado de %.2f sobre %.2f %s. He priorizado las ediciones con menos tomos pendientes.", v.Count, float64(v.TotalCents)/100, float64(v.BudgetCents)/100, v.Currency)
		}
		return fmt.Sprintf("Estimated cost · %s %.2f of %.2f. I prioritized editions with fewer missing books using your price estimates and available USD list prices.", v.Currency, float64(v.TotalCents)/100, float64(v.BudgetCents)/100)
	}
	return ""
}

func Ask(ctx context.Context, store tools.Reader, prices Prices, provider Provider, r Request, send func(Event) error) error {
	if err := r.Validate(); err != nil {
		return err
	}
	books, err := store.Books(ctx)
	if err != nil {
		return tools.ErrRead
	}
	shelf := &snapshot{store: store, books: books, prices: prices}
	prompt := map[string]any{"today": time.Now().UTC().Format(time.DateOnly), "question": r.Question, "recentTurns": r.History, "preferences": r.Preferences, "currency": prices.Currency}
	if r.BookID != 0 {
		for _, b := range books {
			if b.ID == r.BookID {
				scope := b.Series()
				shelf.scope = &scope
				prompt["selectedEdition"] = scope
				if r.Volume {
					prompt["selectedVolume"] = map[string]string{"volume": b.Volume, "isbn": b.ISBN, "binding": b.Binding}
				}
				break
			}
		}
		if shelf.scope == nil {
			return errors.New("That book is no longer on the shelf. Start a new conversation.")
		}
		shelf.books = nil
		for _, b := range books {
			if b.Series().Key() == shelf.scope.Key() {
				shelf.books = append(shelf.books, b)
			}
		}
	}
	var sources []Source
	read := func(name string, a arguments) error {
		result, err := shelf.lookup(ctx, name, a)
		if err != nil {
			return err
		}
		src := Source{name, result}
		sources = append(sources, src)
		return send(Event{Source: &src})
	}
	if r.Quick != "" {
		if err := read(r.Quick, arguments{Filter: tools.Filter{Offset: r.Offset}, Budget: r.Budget, Currency: r.Currency, SkipWishes: r.SkipWishlist}); err != nil {
			return err
		}
		answer := localAnswer(r.Quick, sources[0].Result, r.Locale == "es")
		if r.Quick == "get_missing_volumes" || r.Quick == "get_upcoming_releases" {
			if err := read("get_collection_stats", arguments{}); err != nil {
				return err
			}
		}
		return send(Event{Text: answer})
	}

	title := mentionedTitle(shelf.books, r.Question)
	if title != "" {
		prompt["mentionedTitle"] = title
	}
	calls, err := provider.selectTools(ctx, prompt)
	if err != nil {
		return err
	}
	if shelf.scope != nil {
		if err := read("get_series", arguments{}); err != nil {
			return err
		}
	}
	pricing := priceQuestion.MatchString(r.Question)
	needEstimate := pricing && missingQuestion.MatchString(r.Question) && (title != "" || shelf.scope != nil)
	var fallback arguments
	for _, c := range calls {
		if shelf.scope != nil && c.Name == "get_series" {
			continue
		}
		var a arguments
		if !strings.HasPrefix(strings.TrimSpace(c.Arguments), "{") || json.Unmarshal([]byte(c.Arguments), &a) != nil {
			return errors.New("Could not understand the model’s shelf filters. Try rephrasing.")
		}
		switch c.Name {
		case "get_missing_volumes":
			a.IncludePrices = a.IncludePrices || pricing
			needEstimate = false
		case "plan_purchases":
			needEstimate = false
		case "get_series":
			fallback = a
		}
		a.focusTitle = title
		if err := read(c.Name, a); err != nil {
			return err
		}
	}
	// A series count alone cannot price missing volumes.
	if needEstimate {
		fallback.focusTitle = title
		fallback.IncludePrices = true
		fallback.Offset = 0
		if err := read("get_missing_volumes", fallback); err != nil {
			return err
		}
	}
	prompt["shelfResults"] = sources
	return provider.answer(ctx, prompt, func(text string) error { return send(Event{Text: text}) })
}
