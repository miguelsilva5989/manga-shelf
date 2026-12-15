package main

import (
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5/pgconn"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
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

// Group an unidentified spine only when it bridges two consecutive neighbors
// in the sole matching edition. Keep the saved publisher untouched for editing.
const groupedBooks = `
WITH editions AS (
 SELECT lower(title) t,language,kind,min(edition) publisher,
 array_agg(lower(volume)) numbers
 FROM volumes WHERE edition<>'' GROUP BY lower(title),language,kind
 HAVING count(distinct lower(edition))=1
), grouped AS (
 SELECT v.id,CASE WHEN v.edition='' AND e.publisher IS NOT NULL
 AND (v.isbn='' OR EXISTS (
   SELECT 1 FROM collections c CROSS JOIN LATERAL jsonb_array_elements(c.report->'releases') r
   WHERE (c.title,c.edition,c.language,c.kind)=(lower(v.title),lower(e.publisher),v.language,v.kind)
   AND r->>'number'=v.volume AND r->>'isbn'=v.isbn))
 AND lower(v.volume)<>ALL(e.numbers)
 AND CASE WHEN v.volume ~ '^[1-9][0-9]{0,3}$' THEN
  (v.volume::int-1)::text=ANY(e.numbers) AND (v.volume::int+1)::text=ANY(e.numbers) ELSE false END
 AND NOT EXISTS (SELECT 1 FROM collections c WHERE c.title=lower(v.title) AND c.edition='' AND c.language=v.language AND c.kind=v.kind AND (c.label<>'' OR c.report IS NOT NULL))
 THEN e.publisher ELSE v.edition END as effective
 FROM volumes v LEFT JOIN editions e ON e.t=lower(v.title) AND e.language=v.language AND e.kind=v.kind
) `

type Book struct {
	artworkURL  string
	Rating      string  `json:"rating,omitempty"`
	Genre       string  `json:"genre,omitempty"`
	Binding     string  `json:"binding,omitempty"`
	Evidence    string  `json:"evidence,omitempty"`
	Inferred    string  `json:"inferred,omitempty"`
	LookupIssue string  `json:"lookupIssue,omitempty"`
	RetryAt     int64   `json:"retryAt,omitempty"`
	Standalone  bool    `json:"standalone"`
	FallbackArt bool    `json:"fallbackArt,omitempty"`
	Artwork     bool    `json:"artwork,omitempty"`
	ID          int64   `json:"id,omitempty"`
	Title       string  `json:"title"`
	Volume      string  `json:"volume"`
	Edition     string  `json:"edition"`
	ISBN        string  `json:"isbn"`
	Language    string  `json:"language"`
	Kind        string  `json:"kind"`
	Label       string  `json:"label,omitempty"`
	Cover       int64   `json:"cover,omitempty"`
	Report      *Report `json:"report,omitempty"`
	Uncertain   bool    `json:"uncertain,omitempty"`
}

func validISBN(v string) bool {
	if len(v) != 13 || !(strings.HasPrefix(v, "978") || strings.HasPrefix(v, "979")) {
		return false
	}
	sum := 0
	for i, c := range v {
		if c < '0' || c > '9' {
			return false
		}
		sum += int(c-'0') * (1 + 2*(i%2))
	}
	return sum%10 == 0
}

var zeros = regexp.MustCompile(`^0+([0-9]+)$`)

func (b *Book) normalize() bool {
	if b.Kind == "" {
		b.Kind = "Manga"
	}
	switch b.Binding {
	case "", "Paperback", "Hardcover", "Deluxe hardcover":
	default:
		return false
	}
	switch b.Kind {
	case "Manga", "Manhwa", "Manhua", "Light novel", "Novel", "Book", "Art book", "Comic", "Other":
	default:
		return false
	}
	if b.Language != "" && languages[b.Language] == "" {
		return false
	}
	switch b.Rating {
	case "", "All ages", "Teen", "13+", "Teen Plus", "Older Teen", "16+", "18+", "Mature", "Unrated":
	default:
		return false
	}
	b.Genre = strings.Join(strings.Fields(b.Genre), " ")
	if utf8.RuneCountInString(b.Genre) > 48 {
		return false
	}
	b.Label = strings.Join(strings.Fields(b.Label), " ")
	if utf8.RuneCountInString(b.Label) > 60 {
		return false
	}
	b.Title = strings.Join(strings.Fields(b.Title), " ")
	b.Edition = strings.Join(strings.Fields(b.Edition), " ")
	b.Volume = volumeKey(zeros.ReplaceAllString(strings.TrimSpace(b.Volume), "$1"))
	b.ISBN = strings.NewReplacer("-", "", " ", "").Replace(b.ISBN)
	return b.Title != "" && utf8.RuneCountInString(b.Title) <= 180 && utf8.RuneCountInString(b.Edition) <= 120 && utf8.RuneCountInString(b.Volume) <= 20 && (b.ISBN == "" || validISBN(b.ISBN))
}
func (s *shelf) save(w http.ResponseWriter, r *http.Request) {
	var books []Book
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10)).Decode(&books); err != nil || len(books) == 0 || len(books) > 100 {
		problem(w, 400, "Choose between 1 and 100 volumes.")
		return
	}
	for i := range books {
		if !books[i].normalize() {
			problem(w, 400, "Check the series, volume and ISBN of each selected book.")
			return
		}
	}
	s.insertBooks(w, r, books, false)
}
func (s *shelf) insertBooks(w http.ResponseWriter, r *http.Request, books []Book, labels bool) {
	ctx := r.Context()
	tx, err := s.db.BeginTx(ctx, nil)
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
	if _, err := s.db.ExecContext(r.Context(), "DELETE FROM volumes WHERE id=$1", id); err != nil {
		problem(w, 500, "Could not remove volume.")
		return
	}
	reply(w, 200, true)
}

func (s *shelf) update(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var b Book
	if err != nil || json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&b) != nil || !b.normalize() {
		problem(w, 400, "Check the series, volume and ISBN.")
		return
	}
	res, err := s.db.ExecContext(r.Context(), `UPDATE volumes SET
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
	var b Book
	if err != nil || json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&b) != nil {
		problem(w, 400, "Check the collection details.")
		return
	}
	b.Title, b.Volume = "Collection", "1"
	if !b.normalize() {
		problem(w, 400, "Check the collection details.")
		return
	}
	tx, err := s.db.BeginTx(r.Context(), nil)
	if err != nil {
		problem(w, 500, "Could not edit the collection.")
		return
	}
	defer tx.Rollback()
	var title, edition, language, kind string
	if tx.QueryRowContext(r.Context(), groupedBooks+"SELECT lower(title),lower(effective),language,kind FROM volumes JOIN grouped USING (id) WHERE id=$1 FOR UPDATE OF volumes", id).Scan(&title, &edition, &language, &kind) != nil {
		problem(w, 404, "Refresh to see your latest collections.")
		return
	}
	if language != b.Language || kind != b.Kind {
		var exists bool
		err = tx.QueryRowContext(r.Context(), "SELECT EXISTS (SELECT 1 FROM volumes WHERE lower(title)=$1 AND lower(edition)=$2 AND language=$3 AND kind=$4)", title, edition, b.Language, b.Kind).Scan(&exists)
		if err != nil || exists {
			problem(w, 409, "That collection already exists. Edit individual volumes to move them.")
			return
		}
		_, err = tx.ExecContext(r.Context(), groupedBooks+`UPDATE volumes v SET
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
	if err != nil || json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&b) != nil || !validISBN(b.ISBN) || b.Title == "" {
		problem(w, 400, "Check the book and its ISBN-13.")
		return
	}
	result, err := s.db.ExecContext(r.Context(), `UPDATE volumes SET isbn=$1,next_lookup=NULL,lookup_issue=''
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
