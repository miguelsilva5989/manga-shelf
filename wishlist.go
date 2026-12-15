package main

import (
	"encoding/json"
	"net/http"
	"strconv"
)

const wishSchema = `
CREATE TABLE IF NOT EXISTS wishlist(
 id bigserial PRIMARY KEY,title text NOT NULL,volume text NOT NULL,edition text NOT NULL,
 language text NOT NULL,kind text NOT NULL,binding text NOT NULL,isbn text NOT NULL,standalone boolean NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS wish_edition ON wishlist(lower(title),lower(edition),language,kind,volume,standalone);
CREATE UNIQUE INDEX IF NOT EXISTS wish_isbn ON wishlist(isbn) WHERE isbn<>'';
`

func (s *shelf) wishes(w http.ResponseWriter, r *http.Request) {
	rows, err := s.db.QueryContext(r.Context(), `SELECT id,title,volume,edition,language,kind,binding,isbn,standalone FROM wishlist ORDER BY id DESC`)
	if err != nil {
		problem(w, 500, "Could not load the wishlist.")
		return
	}
	defer rows.Close()
	list := []Book{}
	for rows.Next() {
		var b Book
		if err := rows.Scan(&b.ID, &b.Title, &b.Volume, &b.Edition, &b.Language, &b.Kind, &b.Binding, &b.ISBN, &b.Standalone); err != nil {
			problem(w, 500, "Could not read the wishlist.")
			return
		}
		list = append(list, b)
	}
	if rows.Err() != nil {
		problem(w, 500, "Could not load the wishlist.")
		return
	}
	reply(w, 200, list)
}
func (s *shelf) addWish(w http.ResponseWriter, r *http.Request) {
	var b Book
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&b) != nil || !b.normalize() || b.Standalone && b.Volume != "" {
		problem(w, 400, "Check the title, volume and ISBN.")
		return
	}
	_, err := s.db.ExecContext(r.Context(), `INSERT INTO wishlist(title,volume,edition,language,kind,binding,isbn,standalone)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`, b.Title, b.Volume, b.Edition, b.Language, b.Kind, b.Binding, b.ISBN, b.Standalone)
	if err != nil {
		problem(w, 500, "Could not save this wish.")
		return
	}
	s.wishes(w, r)
}
func (s *shelf) removeWish(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 {
		problem(w, 400, "Check the wishlist entry.")
		return
	}
	if _, err = s.db.ExecContext(r.Context(), "DELETE FROM wishlist WHERE id=$1", id); err != nil {
		problem(w, 500, "Could not remove this wish.")
		return
	}
	s.wishes(w, r)
}
