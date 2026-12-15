package server

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strconv"
	"sync"
	"time"

	"app/internal/library"
)

type checkStatus struct {
	Checking bool   `json:"checking"`
	Source   string `json:"source,omitempty"`
	Checked  int    `json:"checked,omitempty"`
	Total    int    `json:"total,omitempty"`
	Error    string `json:"error,omitempty"`
}

type releaseJob struct {
	ids    map[int64]bool
	status checkStatus
	done   chan struct{}
	// Read only after done is closed.
	report *Report
	err    error
}

type releaseJobs struct {
	mu       sync.Mutex
	bySeries map[library.Series]*releaseJob
}

// The worker and every open client share the same check, independent of the
// request lifetime. A slow publisher shouldn't keep a browser request open.
func (s *shelf) startReleaseCheck(books []Book, b Book) *releaseJob {
	key := b.Series().Key()
	jobs := &s.checks
	jobs.mu.Lock()
	defer jobs.mu.Unlock()
	if jobs.bySeries == nil {
		jobs.bySeries = make(map[library.Series]*releaseJob)
	}
	if current := jobs.bySeries[key]; current != nil && current.status.Checking {
		current.ids[b.ID] = true
		return current
	}
	job := &releaseJob{ids: map[int64]bool{}, status: checkStatus{Checking: true}, done: make(chan struct{})}
	for _, v := range books {
		if v.Series().Key() == key {
			job.ids[v.ID] = true
		}
	}
	jobs.bySeries[key] = job
	go func() {
		start := time.Now()
		progress := func(source string, checked, total int) {
			jobs.mu.Lock()
			job.status = checkStatus{Checking: true, Source: source, Checked: checked, Total: total}
			jobs.mu.Unlock()
		}
		job.report, job.err = s.refreshReleases(context.Background(), books, b, 4*time.Minute, progress)
		jobs.mu.Lock()
		job.status.Checking = false
		if job.err != nil {
			_, job.status.Error = s.releaseError(job.err)
			log.Printf("operation=releases result=deferred elapsed_ms=%d", time.Since(start).Milliseconds())
		} else {
			job.status.Checked = job.status.Total
			log.Printf("operation=releases entries=%d partial=%t elapsed_ms=%d", len(job.report.Releases), job.report.Partial, time.Since(start).Milliseconds())
		}
		close(job.done)
		jobs.mu.Unlock()
		// Give polling clients time to read the outcome, without retaining
		// every series ever opened or evicting a newer check.
		time.AfterFunc(time.Minute, func() {
			jobs.mu.Lock()
			defer jobs.mu.Unlock()
			if jobs.bySeries[key] == job {
				delete(jobs.bySeries, key)
			}
		})
	}()
	return job
}

func (s *shelf) releaseStatus(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		problem(w, 400, "Invalid volume.")
		return
	}
	s.checks.mu.Lock()
	var status checkStatus
	for _, job := range s.checks.bySeries {
		if job.ids[id] {
			status = job.status
			if status.Checking {
				break
			}
		}
	}
	s.checks.mu.Unlock()
	reply(w, 200, status)
}

func (s *shelf) releaseError(err error) (int, string) {
	if errors.Is(err, errIncomplete) {
		return 503, "Some listings could not be verified. Your previous report is still available."
	}
	if errors.Is(err, errNoReleases) {
		if _, enabled := s.catalogProvider(); enabled {
			return 422, "No verified releases yet. AI-assisted matching is on. The catalog will retry automatically. An ISBN can help verify this edition."
		}
		return 422, "No verified match yet. Check the printed title, language and publisher. We’ll retry automatically."
	}
	return 503, "Unable to refresh releases just now."
}
