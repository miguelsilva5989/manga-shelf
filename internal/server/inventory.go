package server

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"
)

// A physical location belongs to a copy, independently of the collection label.
const inventorySchema = `
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS location text NOT NULL DEFAULT '';
`

type inventoryEntry struct {
	ID       int64   `json:"id"`
	Location *string `json:"location"`
}

type inventoryMove struct {
	Books    []inventoryEntry `json:"books"`
	Location *string          `json:"location"`
}

func readInventoryMove(r io.Reader) (inventoryMove, error) {
	var move inventoryMove
	dec := json.NewDecoder(r)
	dec.DisallowUnknownFields()
	if dec.Decode(&move) != nil || dec.Decode(new(any)) != io.EOF || move.Location == nil ||
		len(move.Books) == 0 || len(move.Books) > 10000 {
		return move, errors.New("Choose 1 to 10,000 books and a destination.")
	}
	// Only an explicit empty string clears the location.
	dest := strings.Join(strings.Fields(*move.Location), " ")
	if (dest == "" && *move.Location != "") || utf8.RuneCountInString(dest) > 100 || strings.ContainsRune(dest, 0) {
		return move, errors.New("Use a location between 1 and 100 characters.")
	}
	move.Location = &dest
	seen := make(map[int64]bool, len(move.Books))
	for _, b := range move.Books {
		if b.ID <= 0 || seen[b.ID] || b.Location == nil || strings.ContainsRune(*b.Location, 0) || utf8.RuneCountInString(*b.Location) > 100 {
			return move, errors.New("Each book needs a unique ID and its current location.")
		}
		seen[b.ID] = true
	}
	return move, nil
}

func (s *shelf) inventory(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if r.Method == http.MethodGet || r.Method == http.MethodHead {
		rows, err := s.DB.QueryContext(ctx, "SELECT id,location FROM volumes WHERE location<>''")
		if err != nil {
			problem(w, 500, "Could not load physical locations.")
			return
		}
		defer rows.Close()
		locations := make(map[int64]string)
		for rows.Next() {
			var id int64
			var location string
			if err := rows.Scan(&id, &location); err != nil {
				problem(w, 500, "Could not read physical locations.")
				return
			}
			locations[id] = location
		}
		if rows.Err() != nil {
			problem(w, 500, "Could not read physical locations.")
			return
		}
		reply(w, 200, locations)
		return
	}
	move, err := readInventoryMove(http.MaxBytesReader(w, r.Body, 6<<20))
	if err != nil {
		problem(w, 400, err.Error())
		return
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		problem(w, 500, "Could not start the move.")
		return
	}
	defer tx.Rollback()

	// Compare every location with the audit snapshot. A concurrent move or
	// deletion must leave the entire batch untouched.
	books, _ := json.Marshal(move.Books)
	result, err := tx.ExecContext(ctx, `
		UPDATE volumes AS v SET location=$1
		FROM jsonb_to_recordset($2::jsonb) AS prior(id bigint, location text)
		WHERE v.id=prior.id AND v.location=prior.location`, *move.Location, books)
	if err != nil {
		problem(w, 500, "Could not update physical locations.")
		return
	}
	count, err := result.RowsAffected()
	if err != nil || count != int64(len(move.Books)) {
		problem(w, 409, "A selected book moved or was removed. Refresh your shelf and try again.")
		return
	}
	if err := tx.Commit(); err != nil {
		problem(w, 500, "Could not save physical locations.")
		return
	}
	reply(w, 200, map[string]any{"updated": count, "location": *move.Location})
}
