package server

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"

	"app/internal/library"

	"github.com/jackc/pgx/v5/pgconn"
)

const schema = `
CREATE TABLE IF NOT EXISTS volumes (
 id bigserial PRIMARY KEY,
 title text NOT NULL,
 volume text NOT NULL,
 edition text NOT NULL DEFAULT '',
 isbn text NOT NULL DEFAULT '',
 added_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS cover bytea;
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS cover_version bigint NOT NULL DEFAULT 0;
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT '';
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS binding text NOT NULL DEFAULT '';
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'Manga';
CREATE UNIQUE INDEX IF NOT EXISTS volume_translation ON volumes(lower(title),lower(volume),lower(edition),language,kind);
DROP INDEX IF EXISTS volume_edition;
CREATE TABLE IF NOT EXISTS collections (
 title text NOT NULL, edition text NOT NULL, language text NOT NULL, kind text NOT NULL,
 label text NOT NULL DEFAULT '', report jsonb,
 PRIMARY KEY (title,edition,language,kind)
);
ALTER TABLE collections ADD COLUMN IF NOT EXISTS rating text NOT NULL DEFAULT '';
ALTER TABLE collections ADD COLUMN IF NOT EXISTS genre text NOT NULL DEFAULT '';
ALTER TABLE collections ADD COLUMN IF NOT EXISTS ai_attempt timestamptz;
ALTER TABLE collections ADD COLUMN IF NOT EXISTS next_check timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS volume_isbn ON volumes(isbn) WHERE isbn <> '';
`

func (s *shelf) save(w http.ResponseWriter, r *http.Request) {
	var books []Book
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10)).Decode(&books); err != nil || len(books) == 0 || len(books) > 100 {
		problem(w, 400, "Choose between 1 and 100 volumes.")
		return
	}
	for i := range books {
		if !books[i].Normalize() {
			problem(w, 400, "Check the series, volume and ISBN of each selected book.")
			return
		}
	}
	s.insertBooks(w, r, books, false)
}

func (s *shelf) insertBooks(w http.ResponseWriter, r *http.Request, books []Book, labels bool) {
	ctx := r.Context()
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		problem(w, 500, "Could not start import.")
		return
	}
	defer tx.Rollback()
	var added int64
	for _, b := range books {
		result, err := tx.ExecContext(ctx, "INSERT INTO volumes(title,volume,edition,isbn,language,kind,binding) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING", b.Title, b.Volume, b.Edition, b.ISBN, b.Language, b.Kind, b.Binding)
		if err != nil {
			problem(w, 500, "Import failed. No volumes were added.")
			return
		}
		n, _ := result.RowsAffected()
		if n == 1 && labels && (b.Label != "" || b.Genre != "" || b.Rating != "") {
			if _, err := tx.ExecContext(ctx, `INSERT INTO collections(title,edition,language,kind,label,genre,rating) VALUES(lower($1),lower($2),$3,$4,$5,$6,$7)
 ON CONFLICT(title,edition,language,kind) DO UPDATE SET
 label=coalesce(nullif(collections.label,''),excluded.label),genre=coalesce(nullif(collections.genre,''),excluded.genre),rating=coalesce(nullif(collections.rating,''),excluded.rating)`, b.Title, b.Edition, b.Language, b.Kind, b.Label, b.Genre, b.Rating); err != nil {
				problem(w, 500, "Could not import shelves. No changes were made.")
				return
			}
		}
		// Retire an exact book wish atomically. A general interest in a
		// series is separate and stays until explicitly removed.
		if n == 1 {
			if _, err := tx.ExecContext(ctx, `DELETE FROM wishlist WHERE (isbn<>'' AND isbn=$1)
    OR ((isbn='' OR $1='') AND (volume<>'' OR standalone) AND (lower(title),volume,lower(edition),language,kind)=(lower($2),$3,lower($4),$5,$6)
      AND (binding='' OR binding=$7))`, b.ISBN, b.Title, b.Volume, b.Edition, b.Language, b.Kind, b.Binding); err != nil {
				problem(w, 500, "Could not update the wishlist. No books were added.")
				return
			}
		}
		added += n
	}
	if err := tx.Commit(); err != nil {
		problem(w, 500, "Check your library before retrying.")
		return
	}
	reply(w, 200, map[string]int64{"added": added})
}

func (s *shelf) remove(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		problem(w, 400, "Invalid volume.")
		return
	}
	if _, err := s.DB.ExecContext(r.Context(), "DELETE FROM volumes WHERE id=$1", id); err != nil {
		problem(w, 500, "Could not remove volume.")
		return
	}
	reply(w, 200, true)
}

func (s *shelf) update(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var b Book
	if err != nil || json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&b) != nil || !b.Normalize() {
		problem(w, 400, "Check the series, volume and ISBN.")
		return
	}
	res, err := s.DB.ExecContext(r.Context(), `UPDATE volumes SET
 artwork=CASE WHEN (title,volume,isbn,language,kind)=($1,$2,$4,$6,$7) THEN artwork END,
 artwork_url=CASE WHEN (title,volume,isbn,language,kind)=($1,$2,$4,$6,$7) THEN artwork_url END,
 next_lookup=NULL,title=$1,volume=$2,edition=$3,isbn=$4,language=$6,kind=$7,binding=$8 WHERE id=$5`, b.Title, b.Volume, b.Edition, b.ISBN, id, b.Language, b.Kind, b.Binding)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			problem(w, 409, "Another volume already has this ISBN or edition.")
			return
		}
		problem(w, 500, "Could not update the volume.")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		problem(w, 404, "This book has already been removed.")
		return
	}
	reply(w, 200, true)
}

func (s *shelf) organize(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var request struct {
		Book
		Move json.RawMessage `json:"move"`
	}
	if err != nil || json.NewDecoder(http.MaxBytesReader(w, r.Body, 6<<20)).Decode(&request) != nil {
		problem(w, 400, "Check the collection details.")
		return
	}
	b := request.Book
	b.Title, b.Volume = "Collection", "1"
	if !b.Normalize() {
		problem(w, 400, "Check the collection details.")
		return
	}
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		problem(w, 500, "Could not edit the collection.")
		return
	}
	defer tx.Rollback()
	var title, edition, language, kind string
	if tx.QueryRowContext(r.Context(), library.GroupedBooks+"SELECT lower(title),lower(effective),language,kind FROM volumes JOIN grouped USING (id) WHERE id=$1 FOR UPDATE OF volumes", id).Scan(&title, &edition, &language, &kind) != nil {
		problem(w, 404, "Refresh to see your latest collections.")
		return
	}
	// Save organization and optional physical moves together. Only the exact
	// set of copies shown in this edition can move, at their observed locations.
	if len(request.Move) > 0 {
		move, err := readInventoryMove(bytes.NewReader(request.Move))
		if err != nil {
			problem(w, 400, err.Error())
			return
		}
		prior, _ := json.Marshal(move.Books)
		result, err := tx.ExecContext(r.Context(), library.GroupedBooks+`
          , members AS (
            SELECT v.id FROM volumes v JOIN grouped g USING (id)
            WHERE lower(v.title)=$1 AND lower(g.effective)=$2 AND v.language=$3 AND v.kind=$4
          )
          UPDATE volumes v SET location=$5 FROM members m, jsonb_to_recordset($6::jsonb) prior(id bigint, location text)
          WHERE v.id=m.id AND v.id=prior.id AND v.location=prior.location
            AND (SELECT count(*) FROM members)=$7`, title, edition, language, kind, *move.Location, prior, len(move.Books))
		if err != nil {
			problem(w, 500, "Could not save this location.")
			return
		}
		if n, err := result.RowsAffected(); err != nil || n != int64(len(move.Books)) {
			problem(w, 409, "This collection changed. Reopen Organize to see the latest locations.")
			return
		}
	}
	if language != b.Language || kind != b.Kind {
		var exists bool
		err = tx.QueryRowContext(r.Context(), "SELECT EXISTS (SELECT 1 FROM volumes WHERE lower(title)=$1 AND lower(edition)=$2 AND language=$3 AND kind=$4)", title, edition, b.Language, b.Kind).Scan(&exists)
		if err != nil || exists {
			problem(w, 409, "That collection already exists. Edit individual volumes to move them.")
			return
		}
		_, err = tx.ExecContext(r.Context(), library.GroupedBooks+`UPDATE volumes v SET
 artwork=CASE WHEN language=$5 OR (language='' AND $5='en') THEN artwork END,
 artwork_url=CASE WHEN language=$5 OR (language='' AND $5='en') THEN artwork_url END,
 next_lookup=NULL,language=$5,kind=$6 FROM grouped g
 WHERE v.id=g.id AND lower(title)=$1 AND lower(effective)=$2 AND language=$3 AND kind=$4`, title, edition, language, kind, b.Language, b.Kind)
	}
	if err == nil {
		_, err = tx.ExecContext(r.Context(), `INSERT INTO collections(title,edition,language,kind,label,genre,rating) VALUES($1,$2,$3,$4,$5,$6,$7)
 ON CONFLICT(title,edition,language,kind) DO UPDATE SET label=excluded.label,genre=excluded.genre,rating=excluded.rating`, title, edition, b.Language, b.Kind, b.Label, b.Genre, b.Rating)
	}
	if err != nil || tx.Commit() != nil {
		problem(w, 409, "Could not save this collection.")
		return
	}
	reply(w, 200, true)
}

// A scan may fill a blank ISBN. Match the reviewed row again at write time so
// another device's changes survive, including a newer ISBN or edition edit.
func (s *shelf) attachISBN(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var b Book
	if err != nil || json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&b) != nil || !library.ValidISBN(b.ISBN) || b.Title == "" {
		problem(w, 400, "Check the book and its ISBN-13.")
		return
	}
	result, err := s.DB.ExecContext(r.Context(), `UPDATE volumes SET isbn=$1,next_lookup=NULL,lookup_issue=''
 WHERE id=$2 AND isbn='' AND (title,volume,edition,language,kind,binding)=($3,$4,$5,$6,$7,$8)`,
		b.ISBN, id, b.Title, b.Volume, b.Edition, b.Language, b.Kind, b.Binding)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			problem(w, 409, "Another book already has this ISBN. Refresh your shelf.")
			return
		}
		problem(w, 500, "Could not save this ISBN.")
		return
	}
	if n, _ := result.RowsAffected(); n != 1 {
		problem(w, 409, "This book changed or already has an ISBN. Refresh your shelf and scan again.")
		return
	}
	reply(w, 200, true)
}
