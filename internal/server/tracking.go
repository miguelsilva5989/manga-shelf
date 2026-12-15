package server

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// Keep private reading and loan data out of book exports, catalog lookups and AI prompts.
const trackingSchema = `
CREATE TABLE IF NOT EXISTS volume_tracking(
 volume_id bigint PRIMARY KEY REFERENCES volumes(id) ON DELETE CASCADE,
 status text NOT NULL CHECK(status IN ('unread','reading','completed')),
 page integer NOT NULL CHECK(page BETWEEN 0 AND 99999),
 borrower text NOT NULL CHECK(length(borrower)<=100),
 lent_on date,
 CHECK((borrower='') = (lent_on IS NULL))
);
ALTER TABLE volume_tracking ADD COLUMN IF NOT EXISTS stars integer NOT NULL DEFAULT 0 CHECK(stars BETWEEN 0 AND 5);
ALTER TABLE volume_tracking ADD COLUMN IF NOT EXISTS review text NOT NULL DEFAULT '' CHECK(length(review)<=1000);
`

type volumeTracking struct {
	ID       int64  `json:"id"`
	Status   string `json:"status"`
	Page     int    `json:"page"`
	Borrower string `json:"borrower"`
	LentOn   string `json:"lentOn"`
	Stars    int    `json:"stars"`
	Review   string `json:"review"`
}

const trackingFields = `volume_id,status,page,borrower,COALESCE(to_char(lent_on,'YYYY-MM-DD'),''),stars,review`

func (v *volumeTracking) scan(row interface{ Scan(...any) error }) error {
	return row.Scan(&v.ID, &v.Status, &v.Page, &v.Borrower, &v.LentOn, &v.Stars, &v.Review)
}

func (s *shelf) tracking(w http.ResponseWriter, r *http.Request) {
	if r.URL.Query().Get("count") == "loans" {
		var count int
		if err := s.DB.QueryRowContext(r.Context(), "SELECT count(*) FROM volume_tracking WHERE borrower<>''").Scan(&count); err != nil {
			problem(w, 500, "Could not count loans.")
			return
		}
		reply(w, 200, count)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	rows, err := s.DB.QueryContext(r.Context(), `SELECT `+trackingFields+` FROM volume_tracking ORDER BY volume_id`)
	if err != nil {
		problem(w, 500, "Could not load reading progress and loans.")
		return
	}
	defer rows.Close()
	list := []volumeTracking{}
	for rows.Next() {
		var item volumeTracking
		if err := item.scan(rows); err != nil {
			problem(w, 500, "Could not load reading progress and loans.")
			return
		}
		list = append(list, item)
	}
	if rows.Err() != nil {
		problem(w, 500, "Could not load reading progress and loans.")
		return
	}
	reply(w, 200, list)
}

// Allow each pair independently, so saving a page cannot undo a return on another device.
type trackingUpdate struct {
	Status   *string `json:"status"`
	Page     *int    `json:"page"`
	Borrower *string `json:"borrower"`
	LentOn   *string `json:"lentOn"`
	Stars    *int    `json:"stars"`
	Review   *string `json:"review"`
}

func (u *trackingUpdate) validate(now time.Time) string {
	if u.Status == nil && u.Borrower == nil && u.Stars == nil {
		return "Enter reading progress, a review or a loan."
	}
	if (u.Stars == nil) != (u.Review == nil) {
		return "Include both stars and review."
	}
	if u.Stars != nil {
		*u.Review = strings.TrimSpace(*u.Review)
		if *u.Stars < 0 || *u.Stars > 5 {
			return "Choose up to five stars."
		}
		if utf8.RuneCountInString(*u.Review) > 1000 || strings.ContainsRune(*u.Review, 0) {
			return "Use a review up to 1000 characters."
		}
	}
	if (u.Status == nil) != (u.Page == nil) {
		return "Include both reading status and page."
	}
	if u.Status != nil {
		switch *u.Status {
		case "unread", "completed":
			if *u.Page != 0 {
				return "Only books in progress have a current page."
			}
		case "reading":
			if *u.Page < 0 || *u.Page > 99999 {
				return "Enter a page between 0 and 99999."
			}
		default:
			return "Choose a valid reading status."
		}
	}
	if (u.Borrower == nil) != (u.LentOn == nil) {
		return "Include both borrower and loan date."
	}
	if u.Borrower != nil {
		*u.Borrower = strings.TrimSpace(*u.Borrower)
		if utf8.RuneCountInString(*u.Borrower) > 100 || strings.IndexFunc(*u.Borrower, unicode.IsControl) >= 0 {
			return "Use a borrower name up to 100 characters."
		}
		if (*u.Borrower == "") != (*u.LentOn == "") {
			return "Enter a borrower and a loan date, or clear both to mark returned."
		}
		if *u.LentOn != "" {
			// A user's calendar can already be on the next UTC day.
			date, err := time.Parse(time.DateOnly, *u.LentOn)
			if err != nil || date.Year() < 1 || date.After(now.UTC().Add(14*time.Hour)) {
				return "Enter a valid loan date no later than today."
			}
		}
	}
	return ""
}

func (s *shelf) saveTracking(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id < 1 {
		problem(w, 400, "Check the volume ID.")
		return
	}
	var update trackingUpdate
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	if dec.Decode(&update) != nil || dec.Decode(new(any)) != io.EOF {
		problem(w, 400, "Check the reading progress and loan details.")
		return
	}
	if msg := update.validate(time.Now()); msg != "" {
		problem(w, 400, msg)
		return
	}
	var saved volumeTracking
	err = saved.scan(s.DB.QueryRowContext(r.Context(), `
 INSERT INTO volume_tracking(volume_id,status,page,borrower,lent_on,stars,review)
 SELECT id,COALESCE($2::text,'unread'),COALESCE($3::int,0),COALESCE($4::text,''),NULLIF($5::text,'')::date,COALESCE($6::int,0),COALESCE($7::text,'')
 FROM volumes WHERE id=$1
 ON CONFLICT(volume_id) DO UPDATE SET
 status=COALESCE($2,volume_tracking.status),
 page=COALESCE($3,volume_tracking.page),
 borrower=COALESCE($4,volume_tracking.borrower),
 stars=COALESCE($6,volume_tracking.stars),
 review=COALESCE($7,volume_tracking.review),
 lent_on=CASE WHEN $4 IS NULL THEN volume_tracking.lent_on ELSE excluded.lent_on END
 RETURNING `+trackingFields, id, update.Status, update.Page, update.Borrower, update.LentOn, update.Stars, update.Review))
	if errors.Is(err, sql.ErrNoRows) {
		problem(w, 404, "This volume is no longer on your shelf.")
		return
	}
	if err != nil {
		problem(w, 500, "Could not save reading progress and loans.")
		return
	}
	reply(w, 200, saved)
}
