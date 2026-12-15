package server

import (
	"encoding/json"
	"net/http"
	"strings"
	"unicode/utf8"
)

const pinSchema = `ALTER TABLE shelf_preferences ADD COLUMN IF NOT EXISTS pins jsonb NOT NULL DEFAULT '{"kind":["manga"]}';`

type shelfPins map[string][]string

func (s *shelf) pins(w http.ResponseWriter, r *http.Request) {
	var pins shelfPins
	var err error
	if r.Method == http.MethodGet {
		err = s.DB.QueryRowContext(r.Context(), "SELECT pins FROM shelf_preferences WHERE singleton").Scan(&pins)
	} else {
		var change struct {
			By     string `json:"by"`
			Name   string `json:"name"`
			Pinned *bool  `json:"pinned"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&change) != nil || change.Pinned == nil {
			problem(w, 400, "Choose a shelf group to pin or unpin.")
			return
		}
		switch change.By {
		case "kind", "language", "edition", "genre", "label":
		default:
			problem(w, 400, "Choose a supported grouping.")
			return
		}
		name := strings.ToLower(strings.TrimSpace(change.Name))
		if name == "" || utf8.RuneCountInString(name) > 180 || strings.ContainsRune(name, 0) {
			problem(w, 400, "Check the group name.")
			return
		}
		// Modify only the selected group, preserving pins from other devices
		// and groups hidden by the current filters.
		err = s.DB.QueryRowContext(r.Context(), `UPDATE shelf_preferences SET pins = jsonb_set(pins, ARRAY[$1::text],
			CASE WHEN $3 AND NOT (coalesce(pins -> $1, '[]'::jsonb) ? $2::text)
				THEN jsonb_build_array($2::text) || coalesce(pins -> $1, '[]'::jsonb)
			WHEN NOT $3 THEN coalesce(pins -> $1, '[]'::jsonb) - $2::text
			ELSE pins -> $1 END)
			WHERE singleton RETURNING pins`, change.By, name, *change.Pinned).Scan(&pins)
	}
	if err != nil {
		problem(w, 500, "Could not sync pinned groups.")
		return
	}
	reply(w, 200, pins)
}
