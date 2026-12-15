package assistant

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"app/internal/library"
	"app/internal/tools"
)

type Prices struct {
	Currency string         `json:"currency"`
	Prices   map[string]int `json:"prices"`
}

// Match the local valuation editor in src/library-tools.tsx. All math is
// integer cents. No exchange rate or retail availability is inferred.
var rates = map[string][4]int{
	"EUR": {1200, 2000, 2400, 5000}, "USD": {1200, 2000, 2500, 5000},
	"GBP": {1000, 1600, 2000, 4200}, "CAD": {1600, 2600, 3200, 6500}, "AUD": {2000, 3200, 3900, 8000},
}
var unescape = strings.NewReplacer(`\u0026`, "&", `\u003c`, "<", `\u003e`, ">")
var deluxe = regexp.MustCompile(`(?i)\bdeluxe\b`)
var omnibus = regexp.MustCompile(`(?i)\bomnibus\b`)

func (p Prices) cost(b library.Book, r library.Release) (int, string) {
	k := b.Series().Key()
	encoded, _ := json.Marshal([]string{k.Title, k.Edition, k.Language, k.Kind})
	key := unescape.Replace(string(encoded))
	if v, ok := p.Prices[p.Currency+key]; ok {
		return v, "series"
	}
	if p.Currency == "USD" && r.USD > 0 {
		return r.USD, "publisher"
	}
	format := 0
	switch {
	case b.Binding == "Deluxe hardcover" || deluxe.MatchString(b.Title):
		format = 3
	case b.Binding == "Hardcover":
		format = 2
	case omnibus.MatchString(b.Title) || library.PrintedRange.MatchString(r.Label()):
		format = 1
	}
	if v, ok := p.Prices[p.Currency+strconv.Itoa(format)]; ok {
		return v, "format"
	}
	return rates[p.Currency][format], "default"
}

type pick struct {
	tools.ReleaseInfo
	Cost    int    `json:"costCents"`
	Basis   string `json:"priceBasis"`
	ListUSD int    `json:"listUSDCents,omitempty"`
}
type plan struct {
	Items       []pick `json:"items"`
	Count       int    `json:"count"`
	TotalCents  int    `json:"totalCents"`
	BudgetCents int    `json:"budgetCents"`
	Currency    string `json:"currency"`
}

func (s *snapshot) plan(ctx context.Context, q tools.Filter, a arguments) (plan, error) {
	p := plan{Items: []pick{}, BudgetCents: a.Budget, Currency: s.prices.Currency}
	if err := q.Prepare(); err != nil {
		return p, err
	}
	if _, ok := rates[p.Currency]; !ok || (a.Currency != "" && !strings.EqualFold(a.Currency, p.Currency)) {
		return p, errors.New("Use the currency selected in Estimated collection value. No currency conversion is available.")
	}
	if a.Budget < 1 || a.Budget > 99999999 {
		return p, errors.New("Specify a shopping budget in your shelf currency.")
	}
	if a.SkipWishes {
		if _, err := s.Wishlist(ctx); err != nil {
			return p, err
		}
	}
	examples := map[library.Series]library.Book{}
	for _, b := range s.books {
		examples[b.Series().Key()] = b
	}
	type run struct {
		items   []pick
		partial bool
	}
	var runs []run
	for _, c := range library.Group(s.books) {
		if c.Report == nil || !q.Matches(c.Series, "") {
			continue
		}
		group := run{partial: c.Report.Partial}
		for _, r := range c.Report.Releases {
			if c.Status(r) != "missing" {
				continue
			}
			if a.SkipWishes && slices.ContainsFunc(s.wishes, func(w library.Book) bool {
				return (w.ISBN != "" && w.ISBN == r.ISBN) || (w.Series().Key() == c.Key() && (w.Volume == r.Label() || w.Volume == "" && !w.Standalone))
			}) {
				continue
			}
			item := tools.ReleaseInfo{Series: c.Series, Volume: r.Label(), Status: "missing", ISBN: r.ISBN, Date: r.Date, Source: c.Report.Source, Checked: c.Report.Checked, Partial: c.Report.Partial}
			group.items = append(group.items, s.prices.pick(item, examples[c.Key()], r))
		}
		if len(group.items) > 0 {
			runs = append(runs, group)
		}
	}
	slices.SortStableFunc(runs, func(a, b run) int {
		if a.partial != b.partial {
			if a.partial {
				return 1
			}
			return -1
		}
		return len(a.items) - len(b.items)
	})
	for _, g := range runs {
		for _, v := range g.items {
			if p.TotalCents+v.Cost > p.BudgetCents {
				break
			}
			p.TotalCents += v.Cost
			p.Items = append(p.Items, v)
			p.Count++
			if p.Count == 12 {
				return p, nil
			}
		}
	}
	return p, nil
}

var missingQuestion = regexp.MustCompile(`(?i)\b(missing|faltan?|faltantes|pendientes?)\b`)
var priceQuestion = regexp.MustCompile(`(?i)\b(prices?|pricing|costs?|how much|precios?|cu[aá]nto|cuestan?|costar[ií]an?)\b`)

func (p Prices) pick(item tools.ReleaseInfo, b library.Book, r library.Release) pick {
	cost, basis := p.cost(b, r)
	return pick{ReleaseInfo: item, Cost: cost, Basis: basis, ListUSD: r.USD}
}

type estimate struct {
	tools.Page[pick]
	Currency string `json:"currency"`
	PageCost int    `json:"pageCostCents"`
}

// Only total the visible page. Never extrapolate a price for unseen records.
func (s *snapshot) estimate(page tools.Page[tools.ReleaseInfo]) estimate {
	out := estimate{Page: tools.Page[pick]{Total: page.Total, NextOffset: page.NextOffset, Items: []pick{}}, Currency: s.prices.Currency}
	for _, item := range page.Items {
		for _, book := range s.books {
			if book.Report == nil || book.Series().Key() != item.Key() {
				continue
			}
			for _, release := range book.Report.Releases {
				if release.Label() == item.Volume && release.ISBN == item.ISBN {
					pick := s.prices.pick(item, book, release)
					out.Items = append(out.Items, pick)
					out.PageCost += pick.Cost
					break
				}
			}
			break
		}
	}
	return out
}
