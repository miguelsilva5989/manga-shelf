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
	report, err := s.refreshReleases(r.Context(), books, b, 75*time.Second)
	if errors.Is(err, errNoReleases) {
		if _, enabled := s.catalogProvider(); enabled {
			problem(w, 422, "No verified releases yet. AI-assisted matching is on. The catalog will retry automatically. An ISBN can help verify this edition.")
		} else {
			problem(w, 422, "No verified match yet. Check the printed title, language and publisher. We’ll retry automatically.")
		}
		return
	}
	if err != nil {
		problem(w, 503, "Unable to refresh releases just now.")
		return
	}
	reply(w, 200, report)
}

var errNoReleases = errors.New("no matching releases")

func (s *shelf) refreshReleases(parent context.Context, books []Book, b Book, timeout time.Duration) (*Report, error) {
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
		report = catalog.Publisher(ctx, b, owned, prior, today)
		if !catalog.SoloComic(b) && catalog.Slug(b.Title) != "solo-leveling" && report == nil && (prior == nil || prior.Source == "Open Library") {
			report = catalog.OpenLibrary(ctx, b, owned, today)
		}
	}
	if report == nil {
		report = s.repairCatalog(ctx, b, owned, bundles, prior, today)
	}
	if report == nil || (prior != nil && prior.Source == report.Source && len(report.Releases) < len(prior.Releases)) {
		return nil, errNoReleases
	}
	sort.Slice(report.Releases, func(i, j int) bool { return report.Releases[i].Number < report.Releases[j].Number })
	data, err := json.Marshal(report)
	if err != nil {
		return nil, err
	}
	_, err = s.DB.ExecContext(parent, `INSERT INTO collections(title,edition,language,kind,report,next_check)
 VALUES(lower($1),lower($2),$3,$4,$5,now()+CASE WHEN $6 THEN interval '1 hour' ELSE interval '1 day' END)
 ON CONFLICT(title,edition,language,kind) DO UPDATE SET report=excluded.report,next_check=excluded.next_check`, b.Title, b.Edition, b.Language, b.Kind, data, report.Partial)
	if err != nil {
		return nil, err
	}
	_, err = s.DB.ExecContext(parent, `UPDATE volumes SET next_lookup=NULL WHERE lower(title)=lower($1) AND lower(edition)=lower($2) AND language=$3 AND kind=$4 AND artwork IS NULL AND cover IS NULL`, b.Title, b.Edition, b.Language, b.Kind)
	return report, err
}
