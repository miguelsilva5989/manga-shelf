// Package tools provides the same read-only shelf queries to MCP and Ask Shelf.
package tools

import (
	"cmp"
	"context"
	"errors"
	"slices"
	"strings"
	"unicode/utf8"

	"app/internal/library"
)

type Filter struct {
	Query    string `json:"query,omitempty" jsonschema:"Case-insensitive title substring. For books and wishes an exact ISBN-13 also works."`
	Edition  string `json:"edition,omitempty" jsonschema:"Exact publisher or edition name, ignoring case."`
	Language string `json:"language,omitempty" jsonschema:"Two-letter language code, e.g. en or es."`
	Kind     string `json:"kind,omitempty" jsonschema:"Exact book type, e.g. Manga or Light novel."`
	Limit    *int   `json:"limit,omitempty" jsonschema:"Page size from 1 to 100. Defaults to 25."`
	Offset   int    `json:"offset,omitempty" jsonschema:"Number of results to skip, starting at zero."`
}

func (q *Filter) Prepare() error {
	if q.Limit == nil {
		q.Limit = new(25)
	}
	if *q.Limit < 1 || *q.Limit > 100 || q.Offset < 0 {
		return errors.New("use a limit of 1–100 and a nonnegative offset")
	}
	for _, s := range []*string{&q.Query, &q.Edition, &q.Kind, &q.Language} {
		if utf8.RuneCountInString(*s) > 180 {
			return errors.New("filters must be at most 180 characters")
		}
		*s = strings.ToLower(strings.Join(strings.Fields(*s), " "))
	}
	if q.Language != "" && library.Languages[q.Language] == "" {
		return errors.New("use a supported two-letter language code")
	}
	return nil
}

var isbnSeparators = strings.NewReplacer("-", "", " ", "")

func (q Filter) Matches(s library.Series, isbn string) bool {
	return (q.Language == "" || q.Language == s.Language) &&
		(q.Kind == "" || strings.EqualFold(q.Kind, s.Kind)) &&
		(q.Edition == "" || strings.EqualFold(q.Edition, s.Edition)) &&
		(strings.Contains(strings.ToLower(s.Title), q.Query) || (isbn != "" && isbn == isbnSeparators.Replace(q.Query)))
}

type Page[T any] struct {
	Total      int `json:"total"`
	Items      []T `json:"items"`
	NextOffset int `json:"nextOffset,omitempty"`
}

func paginate[T any](items []T, q Filter) Page[T] {
	start := min(q.Offset, len(items))
	end := min(start+*q.Limit, len(items))
	result := Page[T]{Total: len(items), Items: items[start:end]}
	if end < len(items) {
		result.NextOffset = end
	}
	return result
}

// Deliberately allowlist fields. Web books also contain custom labels, cover
// metadata, and full reports which do not belong in a book search response.
type BookInfo struct {
	library.Series
	ID              int64  `json:"id"`
	Volume          string `json:"volume"`
	Standalone      bool   `json:"standalone"`
	ISBN            string `json:"isbn,omitempty"`
	Binding         string `json:"binding,omitempty"`
	InferredEdition bool   `json:"inferredEdition,omitempty"`
}

func BookList(read func(context.Context) ([]library.Book, error)) func(context.Context, Filter) (Page[BookInfo], error) {
	return func(ctx context.Context, q Filter) (Page[BookInfo], error) {
		if err := q.Prepare(); err != nil {
			return Page[BookInfo]{}, err
		}
		books, err := read(ctx)
		if err != nil {
			return Page[BookInfo]{}, ErrRead
		}
		items := []BookInfo{}
		for _, b := range books {
			if q.Matches(b.Series(), b.ISBN) {
				items = append(items, BookInfo{Series: b.Series(), ID: b.ID, Volume: b.Volume, Standalone: b.Standalone, ISBN: b.ISBN, Binding: b.Binding, InferredEdition: b.Inferred != ""})
			}
		}
		return paginate(items, q), nil
	}
}

type Stats struct {
	Books      int `json:"books"`
	Editions   int `json:"editions"`
	WithReport int `json:"editionsWithReport"`
	Partial    int `json:"partialReports"`
	Conflicts  int `json:"isbnConflicts"`
	Missing    int `json:"verifiedMissing"`
	Upcoming   int `json:"upcoming"`
}

type SeriesInfo struct {
	library.Series
	Owned        int    `json:"owned"`
	Catalog      string `json:"catalog" jsonschema:"available, partial, isbn_conflict or unavailable"`
	Checked      string `json:"checked,omitempty"`
	Source       string `json:"source,omitempty"`
	Missing      int    `json:"verifiedMissing"`
	Upcoming     int    `json:"upcoming"`
	PossibleGaps int    `json:"unverifiedGaps"`
}

func describe(c *library.Collection) SeriesInfo {
	item := SeriesInfo{Series: c.Series, Owned: c.Count, Catalog: "unavailable", PossibleGaps: c.PossibleGaps()}
	if c.Conflict {
		item.Catalog = "isbn_conflict"
	}
	if c.Report != nil {
		item.Catalog = "available"
		if c.Report.Partial {
			item.Catalog = "partial"
		}
		item.Source, item.Checked = c.Report.Source, c.Report.Checked
		for _, r := range c.Report.Releases {
			switch c.Status(r) {
			case "missing":
				item.Missing++
			case "upcoming":
				item.Upcoming++
			}
		}
	}
	return item
}

func summarize(books []library.Book) Stats {
	result := Stats{Books: len(books)}
	for _, c := range library.Group(books) {
		result.Editions++
		if c.Conflict {
			result.Conflicts++
		}
		if c.Report == nil {
			continue
		}
		result.WithReport++
		if c.Report.Partial {
			result.Partial++
		}
		info := describe(c)
		result.Missing += info.Missing
		result.Upcoming += info.Upcoming
	}
	return result
}

type ReleaseInfo struct {
	library.Series
	Volume  string `json:"volume"`
	Status  string `json:"status" jsonschema:"owned, missing, upcoming or unknown"`
	ISBN    string `json:"isbn,omitempty"`
	Date    string `json:"date,omitempty"`
	Source  string `json:"source"`
	Checked string `json:"checked"`
	Partial bool   `json:"partial"`
}

func ReleaseList(store Reader, status string) func(context.Context, Filter) (Page[ReleaseInfo], error) {
	return func(ctx context.Context, q Filter) (Page[ReleaseInfo], error) {
		var order func(ReleaseInfo, ReleaseInfo) int
		if status == "upcoming" {
			order = func(a, b ReleaseInfo) int { return cmp.Compare(a.Date, b.Date) }
		}
		return collections(ctx, store, q, order, func(c *library.Collection) []ReleaseInfo {
			if c.Report == nil {
				return nil
			}
			var rows []ReleaseInfo
			for _, r := range c.Report.Releases {
				state := c.Status(r)
				if status != "" && state != status {
					continue
				}
				rows = append(rows, ReleaseInfo{Series: c.Series, Volume: r.Label(), Status: state, ISBN: r.ISBN, Date: r.Date, Source: c.Report.Source, Checked: c.Report.Checked, Partial: c.Report.Partial})
			}
			return rows
		})
	}
}

func collections[T any](ctx context.Context, store Reader, q Filter, order func(T, T) int, rows func(*library.Collection) []T) (Page[T], error) {
	if err := q.Prepare(); err != nil {
		return Page[T]{}, err
	}
	books, err := store.Books(ctx)
	if err != nil {
		return Page[T]{}, ErrRead
	}
	items := []T{}
	for _, c := range library.Group(books) {
		if q.Matches(c.Series, "") {
			items = append(items, rows(c)...)
		}
	}
	if order != nil {
		slices.SortStableFunc(items, order)
	}
	return paginate(items, q), nil
}

type Reader interface {
	Books(context.Context) ([]library.Book, error)
	Wishlist(context.Context) ([]library.Book, error)
}

// Database errors can include connection details and user data.
var ErrRead = errors.New("could not read Manga Shelf. Check database access and run the web app once to initialize the schema")

func Summary(store Reader) func(context.Context, struct{}) (Stats, error) {
	return func(ctx context.Context, _ struct{}) (Stats, error) {
		books, err := store.Books(ctx)
		if err != nil {
			return Stats{}, ErrRead
		}
		return summarize(books), nil
	}
}

func SeriesList(store Reader) func(context.Context, Filter) (Page[SeriesInfo], error) {
	return func(ctx context.Context, q Filter) (Page[SeriesInfo], error) {
		return collections(ctx, store, q, nil, func(c *library.Collection) []SeriesInfo { return []SeriesInfo{describe(c)} })
	}
}
