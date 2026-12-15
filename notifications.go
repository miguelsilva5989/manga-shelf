package main

import (
	"context"
	"crypto/ecdh"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	push "github.com/SherClockHolmes/webpush-go"
)

const notificationSchema = `
CREATE TABLE IF NOT EXISTS notification_keys (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), private_key text NOT NULL,public_key text NOT NULL
);
CREATE TABLE IF NOT EXISTS push_devices (
 endpoint text PRIMARY KEY, subscription jsonb NOT NULL, offset_minutes integer NOT NULL,
 sent jsonb NOT NULL DEFAULT '[]'
);`

func initNotifications(db *sql.DB) error {
	private, public, err := push.GenerateVAPIDKeys()
	if err != nil {
		return err
	}
	_, err = db.Exec("INSERT INTO notification_keys(private_key,public_key) VALUES($1,$2) ON CONFLICT DO NOTHING", private, public)
	return err
}
func pushHost(endpoint string) bool {
	u, err := url.Parse(endpoint)
	if err != nil || len(endpoint) > 2048 || u.Scheme != "https" || u.User != nil || u.Port() != "" || u.Path == "" || u.Fragment != "" {
		return false
	}
	switch u.Host {
	case "fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com":
		return true
	}
	return strings.HasSuffix(u.Host, ".notify.windows.com") || strings.HasSuffix(u.Host, ".web.push.apple.com")
}

func (s *shelf) notifications(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Subscription push.Subscription `json:"subscription"`
		Offset       int               `json:"offset"`
	}
	var err error
	if r.Method == http.MethodGet {
		var public string
		err = s.db.QueryRowContext(r.Context(), "SELECT public_key FROM notification_keys").Scan(&public)
		if err == nil {
			reply(w, 200, map[string]string{"key": public})
			return
		}
	} else {
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&input) != nil || !pushHost(input.Subscription.Endpoint) || input.Offset < -840 || input.Offset > 840 {
			problem(w, 400, "Unsupported push service or device.")
			return
		}
		sub := input.Subscription
		if r.Method == http.MethodDelete {
			_, err = s.db.ExecContext(r.Context(), "DELETE FROM push_devices WHERE endpoint=$1", sub.Endpoint)
		} else {
			auth, _ := base64.RawURLEncoding.DecodeString(sub.Keys.Auth)
			pub, _ := base64.RawURLEncoding.DecodeString(sub.Keys.P256dh)
			if _, keyErr := ecdh.P256().NewPublicKey(pub); keyErr != nil || len(auth) != 16 {
				problem(w, 400, "Invalid browser subscription.")
				return
			}
			data, _ := json.Marshal(sub)
			_, err = s.db.ExecContext(r.Context(), `INSERT INTO push_devices(endpoint,subscription,offset_minutes) VALUES($1,$2,$3) ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription,offset_minutes=excluded.offset_minutes`, sub.Endpoint, data, input.Offset)
		}
	}
	if err != nil {
		problem(w, 500, "Could not save this device.")
		return
	}
	reply(w, 200, true)
}

type releaseNotice struct {
	Tag  string `json:"tag"`
	Body string `json:"body"`
}

func dueNotices(books []Book, now time.Time) []releaseNotice {
	type key struct{ title, edition, language, kind string }
	groups := map[key][]Book{}
	for _, b := range books {
		if b.Inferred != "" {
			b.Edition = b.Inferred
		}
		k := key{strings.ToLower(b.Title), strings.ToLower(b.Edition), b.Language, b.Kind}
		groups[k] = append(groups[k], b)
	}
	var out []releaseNotice
	today, soon := now.Format(time.DateOnly), now.AddDate(0, 0, 7).Format(time.DateOnly)
next:
	for k, items := range groups {
		owned := map[int]string{}
		var report *Report
		for _, b := range items {
			if n, err := strconv.Atoi(b.Volume); err == nil && n > 0 {
				owned[n] = b.ISBN
			}
			if b.Report != nil {
				report = b.Report
			}
		}
		if report == nil || len(owned) == 0 || k.language == "" {
			continue
		}
		for _, v := range report.Releases {
			if code := owned[v.Number]; code != "" && v.ISBN != "" && code != v.ISBN {
				continue next
			}
		}
		for _, v := range report.Releases {
			_, have := owned[v.Number]
			if have || (v.Date != today && v.Date != soon) || (v.Published && v.Date == soon) {
				continue
			}
			when := "Out today"
			if v.Date == soon {
				when = "In one week"
			}
			tag := fmt.Sprintf("%x", sha256.Sum256([]byte(fmt.Sprint(k, v.Number, v.Date, when))))[:24]
			out = append(out, releaseNotice{tag, fmt.Sprintf("%s · %s, Vol. %d (%s)", when, items[0].Title, v.Number, strings.ToUpper(k.language))})
		}
	}
	return out
}
func (s *shelf) sendNotices(ctx context.Context) error {
	rows, err := s.db.QueryContext(ctx, "SELECT subscription,offset_minutes,sent,private_key,public_key FROM push_devices CROSS JOIN notification_keys")
	if err != nil {
		return err
	}
	defer rows.Close()
	var books []Book
	client := &http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	for rows.Next() {
		var raw, history []byte
		var offset int
		var private, public string
		if err = rows.Scan(&raw, &offset, &history, &private, &public); err != nil {
			return err
		}
		var sub push.Subscription
		var sent []string
		if json.Unmarshal(raw, &sub) != nil || !pushHost(sub.Endpoint) || json.Unmarshal(history, &sent) != nil {
			continue
		}
		if books == nil {
			books, err = s.list(ctx)
			if err != nil {
				return err
			}
		}
		now := time.Now().UTC().Add(time.Duration(offset) * time.Minute)
		if now.Hour() < 9 || now.Hour() >= 21 {
			continue
		}
		seen := map[string]bool{}
		for _, tag := range sent {
			seen[tag] = true
		}
		for _, notice := range dueNotices(books, now) {
			if seen[notice.Tag] {
				continue
			}
			payload, _ := json.Marshal(notice)
			resp, err := push.SendNotificationWithContext(ctx, payload, &sub, &push.Options{HTTPClient: client, TTL: 14400, Subscriber: "https://github.com/miguelsilva5989/manga-shelf", VAPIDPublicKey: public, VAPIDPrivateKey: private})
			if err != nil {
				break
			}
			resp.Body.Close()
			if resp.StatusCode == 404 || resp.StatusCode == 410 {
				_, err = s.db.ExecContext(ctx, "DELETE FROM push_devices WHERE endpoint=$1", sub.Endpoint)
				if err != nil {
					return err
				}
				break
			}
			if resp.StatusCode < 200 || resp.StatusCode >= 300 {
				break
			}
			sent = append(sent, notice.Tag)
			history, _ = json.Marshal(sent[max(0, len(sent)-500):])
			if _, err = s.db.ExecContext(ctx, "UPDATE push_devices SET sent=$1 WHERE endpoint=$2", history, sub.Endpoint); err != nil {
				return err
			}
		}
	}
	return rows.Err()
}
func (s *shelf) notificationWorker(ctx context.Context) {
	for ctx.Err() == nil {
		if s.sendNotices(ctx) != nil {
			log.Print("Release notifications deferred")
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(30 * time.Minute):
		}
	}
}
