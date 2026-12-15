package server

import (
	"context"
	"log"
	"net/http"
	"strconv"
	"time"

	"app/internal/catalog"
	"app/internal/library"
)

// Catalog downloads are separate from photos. Invalidate only the catalog
// copy when a book's identifying fields change.
const artworkSchema = `
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS artwork bytea;
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS artwork_url text;
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS next_lookup timestamptz;
ALTER TABLE volumes ADD COLUMN IF NOT EXISTS lookup_issue text NOT NULL DEFAULT '';
`

// One worker shares title searches across a batch. Failed lookups back off
// across restarts. Book edits during a download invalidate its result.
func (s *shelf) artworkWorker(ctx context.Context) {
	for ctx.Err() == nil {
		if err := s.downloadArtwork(ctx); err != nil && ctx.Err() == nil {
			log.Print("Artwork refresh unavailable")
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(12 * time.Second):
		}
	}
}

func (s *shelf) downloadArtwork(ctx context.Context) error {
	// A title-search cover may arrive before the publisher report. Prefer a
	// verified jacket for the same edition without ever discarding a custom photo.
	rows, err := s.DB.QueryContext(ctx, `SELECT v.id,v.title,v.volume,v.edition,v.isbn,v.language,v.kind,
 coalesce(r.url,''),coalesce(r.code,''),v.artwork IS NOT NULL
 FROM volumes v LEFT JOIN collections c ON (lower(v.title),lower(v.edition),v.language,v.kind)=(c.title,c.edition,c.language,c.kind)
 LEFT JOIN LATERAL (
   SELECT entry->>'cover' AS url, entry->>'isbn' AS code
   FROM jsonb_array_elements(c.report->'releases') entry
   WHERE coalesce(entry->>'volume',entry->>'number')=regexp_replace(v.volume,'[[:space:]]*[-–—][[:space:]]*','-') AND (v.isbn='' OR v.isbn=entry->>'isbn') LIMIT 1
 ) r ON true
 WHERE v.cover IS NULL AND (v.next_lookup IS NULL OR v.next_lookup<=now())
 AND (v.artwork IS NULL OR (v.artwork_url LIKE 'https://covers.openlibrary.org/%'
   AND c.report->>'source'<>'Open Library' AND r.url LIKE 'https://%' AND r.url NOT LIKE 'https://covers.openlibrary.org/%'))
 ORDER BY (v.artwork IS NULL) DESC, v.id DESC LIMIT 100`)
	if err != nil {
		return err
	}
	defer rows.Close()
	type candidate struct {
		Book
		fromReport string
	}
	var batch []candidate
	for rows.Next() {
		var b candidate
		var code string
		if err = rows.Scan(&b.ID, &b.Title, &b.Volume, &b.Edition, &b.ISBN, &b.Language, &b.Kind, &b.fromReport, &code, &b.Artwork); err != nil {
			return err
		}
		if b.fromReport == "" && library.ValidISBN(code) {
			b.fromReport = catalog.ISBNArt(code)
		}
		batch = append(batch, b)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	cache := map[string]catalog.JacketIndex{}
	pages := map[string]string{}
	for _, b := range batch {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		var data []byte
		var source, issue string
		if b.Artwork {
			source = b.fromReport
			data = catalog.FetchJacket(ctx, source)
		} else {
			data, source, issue = catalog.FindJacket(ctx, b.Book, b.fromReport, cache, pages)
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		_, err = s.DB.ExecContext(ctx, `UPDATE volumes SET lookup_issue=$10,artwork=coalesce($1::bytea,artwork),artwork_url=CASE WHEN $1::bytea IS NULL THEN artwork_url ELSE $2 END,next_lookup=CASE WHEN $1::bytea IS NOT NULL THEN NULL WHEN next_lookup IS NULL THEN now()+interval '2 minutes' ELSE now()+interval '6 hours' END
 WHERE id=$3 AND (title,volume,edition,isbn,language,kind)=($4,$5,$6,$7,$8,$9) AND cover IS NULL
 AND (artwork IS NULL OR ($11 AND artwork_url LIKE 'https://covers.openlibrary.org/%'))`, data, source, b.ID, b.Title, b.Volume, b.Edition, b.ISBN, b.Language, b.Kind, issue, b.Artwork)
		if err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Second):
		}
	}
	return nil
}

func (s *shelf) retryCover(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		problem(w, 400, "Invalid book.")
		return
	}
	_, err = s.DB.ExecContext(r.Context(), `UPDATE volumes SET next_lookup=NULL,lookup_issue='' WHERE id=$1 AND cover IS NULL AND artwork IS NULL AND next_lookup IS NOT NULL`, id)
	if err != nil {
		problem(w, 500, "Could not queue cover lookup.")
		return
	}
	reply(w, 200, true)
}
