package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"app/internal/catalog"
	"app/internal/library"
)

func (s *shelf) check(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		problem(w, 400, "Invalid volume.")
		return
	}
	books, err := s.Books(r.Context())
	if err != nil {
		problem(w, 500, "Could not load your shelf.")
		return
	}
	var b Book
	for _, v := range books {
		if v.ID == id {
			b = v
			break
		}
	}
	if b.ID == 0 {
		problem(w, 404, "This collection is no longer here.")
		return
	}
	if b.Language == "" {
		problem(w, 400, "Choose a language for this collection first.")
		return
	}
	job := s.startReleaseCheck(books, b)
	if r.Header.Get("Prefer") == "respond-async" {
		reply(w, http.StatusAccepted, checkStatus{Checking: true})
		return
	}
	// Older clients expect the report itself. A timeout only ends their wait.
	select {
	case <-r.Context().Done():
		return
	case <-time.After(75 * time.Second):
		reply(w, http.StatusAccepted, checkStatus{Checking: true})
	case <-job.done:
		if job.err != nil {
			code, message := s.releaseError(job.err)
			problem(w, code, message)
			return
		}
		reply(w, 200, job.report)
	}
}

var errNoReleases = errors.New("no matching releases")

func (s *shelf) refreshReleases(parent context.Context, books []Book, b Book, timeout time.Duration, progress func(string, int, int)) (*Report, error) {
	if b.Inferred != "" {
		b.Edition = b.Inferred
	}
	owned := map[int]string{}
	bundles := map[string]string{}
	var prior *Report
	for _, v := range books {
		if strings.EqualFold(b.Title, v.Title) && (strings.EqualFold(b.Edition, v.Edition) || v.Inferred != "" && strings.EqualFold(b.Edition, v.Inferred)) && b.Language == v.Language && b.Kind == v.Kind {
			if n, err := strconv.Atoi(v.Volume); err == nil {
				owned[n] = v.ISBN
			} else if library.PrintedRange.MatchString(v.Volume) {
				bundles[library.VolumeKey(v.Volume)] = v.ISBN
			}
			if v.Report != nil {
				prior = v.Report
			}
		}
	}
	ctx, cancel := context.WithTimeout(parent, timeout)
	defer cancel()
	today := time.Now().UTC().Format(time.DateOnly)
	var report *Report
	if len(bundles) > 0 {
		if len(owned) > 0 {
			return nil, errNoReleases
		}
		report = catalog.BundleReport(ctx, b, bundles, today)
	} else {
		report = catalog.Publisher(ctx, b, owned, prior, today, progress)
		if !catalog.SoloComic(b) && catalog.Slug(b.Title) != "solo-leveling" && report == nil && (prior == nil || prior.Source == "Open Library") {
			progress("Open Library", 0, 0)
			report = catalog.OpenLibrary(ctx, b, owned, today)
		}
	}
	if report == nil {
		progress("", 0, 0)
		report = s.repairCatalog(ctx, b, owned, bundles, prior, today)
	}
	if report == nil {
		return nil, errNoReleases
	}
	sort.Slice(report.Releases, func(i, j int) bool { return report.Releases[i].Number < report.Releases[j].Number })
	data, err := json.Marshal(report)
	if err != nil {
		return nil, err
	}
	// Compare against the row at write time. The snapshot taken before the
	// network calls may predate a more complete result from another worker.
	result, err := s.DB.ExecContext(parent, saveReportSQL, b.Title, b.Edition, b.Language, b.Kind, data, report.Partial)
	if err != nil {
		return nil, err
	}
	rows, err := result.RowsAffected()
	if err != nil {
		return nil, err
	}
	if rows == 0 {
		// A partial response omitted already verified releases. Keep the
		// stronger report and don't claim this attempt verified it again.
		return nil, errIncomplete
	}
	_, err = s.DB.ExecContext(parent, `UPDATE volumes SET next_lookup=NULL WHERE lower(title)=lower($1) AND lower(edition)=lower($2) AND language=$3 AND kind=$4 AND artwork IS NULL AND cover IS NULL`, b.Title, b.Edition, b.Language, b.Kind)
	return report, err
}

var errIncomplete = errors.New("incomplete release check")

const saveReportSQL = `INSERT INTO collections(title,edition,language,kind,report,next_check)
 VALUES(lower($1),lower($2),$3,$4,$5,now()+CASE WHEN $6 THEN interval '1 hour' ELSE interval '1 day' END)
 ON CONFLICT(title,edition,language,kind) DO UPDATE SET report=excluded.report,next_check=excluded.next_check
 WHERE collections.report IS NULL OR (
   (NOT $6 OR collections.report->>'partial'='true'
    OR jsonb_array_length(excluded.report->'releases') > jsonb_array_length(collections.report->'releases'))
   AND NOT EXISTS (
     SELECT coalesce(nullif(v->>'volume',''),v->>'number')
       FROM jsonb_array_elements(collections.report->'releases') v
       WHERE v->>'published'='true' OR nullif(v->>'date','')<=collections.report->>'checked'
     EXCEPT
     SELECT coalesce(nullif(v->>'volume',''),v->>'number')
       FROM jsonb_array_elements(excluded.report->'releases') v
       WHERE v->>'published'='true' OR nullif(v->>'date','')<=excluded.report->>'checked'
   )
 )`
