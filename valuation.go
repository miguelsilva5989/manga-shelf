package main

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strconv"
	"strings"
)

const valuationSchema = `ALTER TABLE shelf_preferences ADD COLUMN IF NOT EXISTS valuation jsonb NOT NULL DEFAULT '{"currency":"EUR","prices":{}}';`

type valuation struct {
	Currency string         `json:"currency"`
	Prices   map[string]int `json:"prices"`
}

func (s *shelf) saveValuation(w http.ResponseWriter, r *http.Request) {
	var v valuation
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&v) != nil || v.Prices == nil || !validCurrency(v.Currency) {
		problem(w, 400, "Check the currency and prices.")
		return
	}
	for key, cents := range v.Prices {
		if len(key) > 1800 || cents < 0 || cents > 99999999 || strings.ContainsRune(key, 0) {
			problem(w, 400, "Use prices between 0 and 999999.99.")
			return
		}
	}
	data, _ := json.Marshal(v)
	if _, err := s.db.ExecContext(r.Context(), "UPDATE shelf_preferences SET valuation=$1 WHERE singleton", data); err != nil {
		problem(w, 500, "Could not save your prices.")
		return
	}
	reply(w, 200, v)
}
func validCurrency(currency string) bool {
	switch currency {
	case "EUR", "USD", "GBP", "CAD", "AUD":
		return true
	}
	return false
}

var printPrice = regexp.MustCompile(`<span class="type-md type-lg--md type-xl--lg line-solid weight-bold">\$([0-9]+\.[0-9]{2})\*`)
var yenPrice = regexp.MustCompile(`<p class="book-price">\$([0-9]+\.[0-9]{2}) US`)

func cents(price string) int {
	n, _ := strconv.Atoi(strings.ReplaceAll(price, ".", ""))
	if n < 1 || n > 99999999 {
		return 0
	}
	return n
}
