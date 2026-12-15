package server

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"time"

	"app/internal/library"
)

// Claim one series at a time, never keeping a transaction open during a lookup.
// A failed attempt leaves the previous report intact and is retried later.
func (s *shelf) dueRelease(ctx context.Context) (int64, error) {
	var id int64
	err := s.DB.QueryRowContext(ctx, library.GroupedBooks+`, candidate AS (
 SELECT v.id,lower(v.title) AS title,lower(g.effective) AS edition,v.language,v.kind
 FROM volumes v JOIN grouped g USING (id)
 LEFT JOIN collections c ON (lower(v.title),lower(g.effective),v.language,v.kind)=(c.title,c.edition,c.language,c.kind)
 WHERE v.language<>'' AND v.volume ~ '^[1-9][0-9]{0,3}([[:space:]]*[-–—][[:space:]]*[1-9][0-9]{0,3})?$'
 AND (c.next_check IS NULL OR c.next_check<=now())
 ORDER BY c.next_check NULLS FIRST, v.id DESC LIMIT 1
 ), claimed AS (
 INSERT INTO collections(title,edition,language,kind,next_check)
 SELECT title,edition,language,kind,now()+interval '6 hours' FROM candidate
 ON CONFLICT(title,edition,language,kind) DO UPDATE SET next_check=excluded.next_check
 WHERE collections.next_check IS NULL OR collections.next_check<=now()
 RETURNING 1)
 SELECT id FROM candidate,claimed`).Scan(&id)
	return id, err
}

func (s *shelf) releaseWorker(ctx context.Context) {
	for ctx.Err() == nil {
		id, err := s.dueRelease(ctx)
		wait := 15 * time.Second
		if err == nil {
			wait = 3 * time.Second
			var books []Book
			books, err = s.Books(ctx)
			for _, b := range books {
				if b.ID == id && b.Language != "" {
					var report *Report
					report, err = s.refreshReleases(ctx, books, b, 4*time.Minute)
					if err == nil {
						log.Printf("operation=releases entries=%d partial=%t", len(report.Releases), report.Partial)
					}
					break
				}
			}
		}
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			log.Print("operation=releases deferred")
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}
