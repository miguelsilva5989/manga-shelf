package server

import (
	"encoding/json"
	"net/http"
)

// A self-hosted library has one shared profile, including when running locally.
// Store only a supported marketplace suffix, never a user-supplied URL.
const marketplaceSchema = `
CREATE TABLE IF NOT EXISTS shelf_preferences (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 marketplace text NOT NULL DEFAULT 'es'
);
INSERT INTO shelf_preferences DEFAULT VALUES ON CONFLICT DO NOTHING;`

var marketplaces = map[string]string{
	"es": "Spain", "com": "United States", "co.uk": "United Kingdom", "ca": "Canada",
	"de": "Germany", "fr": "France", "it": "Italy", "co.jp": "Japan", "com.au": "Australia",
	"com.br": "Brazil", "com.mx": "Mexico", "nl": "Netherlands", "pl": "Poland",
	"in": "India", "se": "Sweden", "com.be": "Belgium", "ie": "Ireland",
	"sg": "Singapore", "ae": "United Arab Emirates", "com.tr": "Türkiye",
}

func (s *shelf) marketplace(w http.ResponseWriter, r *http.Request) {
	var pref struct {
		Region string `json:"region"`
	}
	var err error
	if r.Method == http.MethodPut {
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&pref) != nil || marketplaces[pref.Region] == "" {
			problem(w, 400, "Choose a supported Amazon store.")
			return
		}
		_, err = s.DB.ExecContext(r.Context(), "UPDATE shelf_preferences SET marketplace=$1 WHERE singleton", pref.Region)
	} else {
		err = s.DB.QueryRowContext(r.Context(), "SELECT marketplace FROM shelf_preferences WHERE singleton").Scan(&pref.Region)
	}
	if err != nil {
		problem(w, 503, "Could not access shopping preferences.")
		return
	}
	reply(w, 200, pref)
}
