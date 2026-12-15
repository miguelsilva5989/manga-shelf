package server

import (
	"app/internal/assistant"

	"encoding/json"
	"net/http"
	"strings"
)

const valuationSchema = `ALTER TABLE shelf_preferences ADD COLUMN IF NOT EXISTS valuation jsonb NOT NULL DEFAULT '{"currency":"EUR","prices":{}}';`

type valuation = assistant.Prices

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
	if _, err := s.DB.ExecContext(r.Context(), "UPDATE shelf_preferences SET valuation=$1 WHERE singleton", data); err != nil {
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
