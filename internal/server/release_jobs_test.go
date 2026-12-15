package server

import (
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"os"
	"testing"

	"app/internal/library"
)

func TestReleaseCheckJoinsExistingEdition(t *testing.T) {
	var s shelf
	b := Book{ID: 8, Title: "Series", Inferred: "Publisher", Language: "en", Kind: "Manga"}
	job := &releaseJob{ids: map[int64]bool{7: true}, status: checkStatus{Checking: true, Source: "VIZ", Checked: 4, Total: 23}}
	s.checks.bySeries = map[library.Series]*releaseJob{b.Series().Key(): job}
	b.Inferred, b.Edition = "", "PUBLISHER"
	if s.startReleaseCheck([]Book{b}, b) != job {
		t.Fatal("duplicate check")
	}
	for _, id := range []string{"7", "8", "9"} {
		r := httptest.NewRequest("GET", "/", nil)
		r.SetPathValue("id", id)
		w := httptest.NewRecorder()
		s.releaseStatus(w, r)
		var status checkStatus
		if err := json.Unmarshal(w.Body.Bytes(), &status); err != nil || status.Checking != (id != "9") || status.Checking && status != job.status {
			t.Fatal(status, err)
		}
	}
}

// Use a temporary table on an isolated connection, never the application's tables.
func TestReleaseWriteCannotLoseVerifiedVolumes(t *testing.T) {
	dsn := os.Getenv("SHELF_TEST_DB")
	if dsn == "" {
		t.Skip("requires PostgreSQL via SHELF_TEST_DB")
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	_, err = tx.Exec(`CREATE TEMP TABLE collections (title text,edition text,language text,kind text,report jsonb,next_check timestamptz, PRIMARY KEY(title,edition,language,kind)) ON COMMIT DROP`)
	if err != nil {
		t.Fatal(err)
	}
	save := func(skip bool, partial bool, end int, want int64) {
		t.Helper()
		report := Report{Source: "VIZ", Checked: "2026-12-15", Partial: partial}
		for n := 1; n <= end; n++ {
			if skip && n >= 2 && n <= 6 {
				continue
			}
			report.Releases = append(report.Releases, Release{Number: n, Date: "2021-08-03"})
		}
		data, err := json.Marshal(report)
		if err != nil {
			t.Fatal(err)
		}
		result, err := tx.Exec(saveReportSQL, "Test", "VIZ", "en", "Manga", data, partial)
		if err != nil {
			t.Fatal(err)
		}
		if rows, err := result.RowsAffected(); err != nil || rows != want {
			t.Fatal(rows, err)
		}
	}
	save(true, true, 23, 1)
	save(false, false, 23, 1)
	save(true, true, 23, 0)
	save(true, false, 28, 0) // Same count, different volume numbers.
	save(false, false, 24, 1)
	var count int
	if err := tx.QueryRow("SELECT jsonb_array_length(report->'releases') FROM collections").Scan(&count); err != nil || count != 24 {
		t.Fatal(count, err)
	}
}
