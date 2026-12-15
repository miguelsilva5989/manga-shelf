package library

import (
	"context"
	"database/sql"
	"encoding/json"
)

type Store struct{ DB *sql.DB }

// Group an unidentified spine only when it bridges two consecutive neighbors
// in the sole matching edition. Keep the saved publisher untouched for editing.
const GroupedBooks = `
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

func (s Store) Books(ctx context.Context) ([]Book, error) {
	rows, err := s.DB.QueryContext(ctx, GroupedBooks+`SELECT id,v.title,volume,v.edition,coalesce(nullif(g.effective,v.edition),''),isbn,v.language,v.kind,v.binding,coalesce(c.label,''),coalesce(c.genre,''),coalesce(c.rating,''),coalesce(v.artwork_url,''),CASE WHEN v.cover IS NOT NULL THEN v.cover_version ELSE 0 END,v.artwork IS NOT NULL, coalesce(v.artwork_url LIKE 'https://covers.openlibrary.org/%',false),
 CASE WHEN v.artwork IS NULL AND v.cover IS NULL AND v.next_lookup>now() THEN coalesce(nullif(v.lookup_issue,''),'unmatched') ELSE '' END, coalesce(extract(epoch from v.next_lookup)::bigint,0),
 CASE WHEN row_number() OVER (PARTITION BY lower(v.title),lower(g.effective),v.language,v.kind ORDER BY id DESC)=1 THEN c.report END
 FROM volumes v JOIN grouped g USING (id) LEFT JOIN collections c ON (lower(v.title),lower(g.effective),v.language,v.kind)=(c.title,c.edition,c.language,c.kind) ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	books := []Book{}
	for rows.Next() {
		var b Book
		var data []byte
		if err := rows.Scan(&b.ID, &b.Title, &b.Volume, &b.Edition, &b.Inferred, &b.ISBN, &b.Language, &b.Kind, &b.Binding, &b.Label, &b.Genre, &b.Rating, &b.ArtworkURL, &b.Cover, &b.Artwork, &b.FallbackArt, &b.LookupIssue, &b.RetryAt, &data); err != nil {
			return nil, err
		}
		if len(data) > 0 {
			if err := json.Unmarshal(data, &b.Report); err != nil {
				return nil, err
			}
		}
		b.Standalone = b.Volume == ""
		books = append(books, b)
	}
	return books, rows.Err()
}

func (s Store) Wishlist(ctx context.Context) ([]Book, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT id,title,volume,edition,language,kind,binding,isbn,standalone FROM wishlist ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []Book{}
	for rows.Next() {
		var b Book
		if err := rows.Scan(&b.ID, &b.Title, &b.Volume, &b.Edition, &b.Language, &b.Kind, &b.Binding, &b.ISBN, &b.Standalone); err != nil {
			return nil, err
		}
		list = append(list, b)
	}
	return list, rows.Err()
}
