package server

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestTrackingValidUpdates(t *testing.T) {
	now := time.Date(2026, 12, 31, 12, 0, 0, 0, time.UTC)
	for _, input := range []string{
		`{"status":"reading","page":122}`,
		`{"stars":5,"review":"My favorite!"}`,
		`{"stars":0,"review":""}`,
		`{"status":"completed","page":0}`,
		`{"status":"unread","page":0}`,
		`{"borrower":"","lentOn":""}`,
		`{"borrower":"  志保  ","lentOn":"2027-01-01"}`,
		`{"status":"reading","page":0,"borrower":"志保","lentOn":"2024-02-29"}`,
	} {
		var update trackingUpdate
		if err := json.Unmarshal([]byte(input), &update); err != nil {
			t.Fatal(err)
		}
		if msg := update.validate(now); msg != "" {
			t.Errorf("%s unexpectedly invalid: %s", input, msg)
		}
		if update.Borrower != nil && *update.Borrower != "" && *update.Borrower != "志保" {
			t.Errorf("borrower not normalized: %q", *update.Borrower)
		}
	}
}

func TestTrackingRejectsBadRequestsBeforeStorage(t *testing.T) {
	for _, input := range []string{
		`{}`, `{}{}`, `null`, `{"page": 2}`, `{"status":"completed"}`,
		`{"status":"read","page":0}`, `{"status":"reading","page":-2}`,
		`{"status":"reading","page":1.5}`, `{"status":"reading","page":100000}`,
		`{"status":"unread","page":3}`, `{"status":"completed","page":10}`,
		`{"borrower":"Alex"}`, `{"lentOn":"2024-02-29"}`,
		`{"borrower":"Alex","lentOn":"2024-02-30"}`,
		`{"borrower":"Alex","lentOn":"9999-12-31"}`,
		`{"borrower":"Alex","lentOn":""}`, `{"borrower":" ","lentOn":"2024-02-29"}`,
		`{"borrower":"Alex\u0000User","lentOn":"2024-02-29"}`,
		`{"borrower":"` + strings.Repeat("x", 101) + `","lentOn":"2024-02-29"}`,
		`{"status":"reading","page":10,"borrower":"Alex"}`,
		`{"status":"reading","page":10} []`,
		`{"stars":4}`, `{"review":"test"}`, `{"stars":-1,"review":""}`, `{"stars":6,"review":""}`,
		`{"stars":3,"review":"a\u0000b"}`,
		`{"stars":3,"review":"` + strings.Repeat("x", 1001) + `"}`,
	} {
		r := httptest.NewRequest("PUT", "/api/books/10/tracking", strings.NewReader(input))
		r.SetPathValue("id", "10")
		w := httptest.NewRecorder()
		new(shelf).saveTracking(w, r)
		if w.Code != 400 || strings.Contains(w.Body.String(), "Alex") {
			t.Errorf("%s returned %d %q", input, w.Code, w.Body.String())
		}
	}
}
