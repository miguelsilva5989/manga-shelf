package server

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"go.laravel.com/hash"
)

const accountSchema = `
CREATE TABLE IF NOT EXISTS shelf_account (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 username text NOT NULL,
 password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS shelf_sessions (
 digest bytea PRIMARY KEY,
 expires_at timestamptz NOT NULL
);`

const sessionCookie = "__Host-manga-session"
const sessionLifetime = 30 * 24 * time.Hour

type account struct {
	db       *sql.DB
	mu       sync.Mutex
	failures int
	resetAt  time.Time
}

func validPassword(password string) bool {
	return utf8.ValidString(password) && utf8.RuneCountInString(password) >= 12 && len(password) <= hash.MaxBytes && strings.TrimSpace(password) != ""
}

// Provisioning and recovery are only available from the server console.
func SetPassword(db *sql.DB, username string, input io.Reader) error {
	if strings.TrimSpace(username) == "" {
		return errors.New("use set-password USERNAME with the password on stdin")
	}
	raw, err := io.ReadAll(io.LimitReader(input, 1000))
	if err != nil {
		return err
	}
	password := strings.TrimSuffix(strings.TrimSuffix(string(raw), "\n"), "\r")
	if !validPassword(password) {
		return errors.New("use at least 12 characters and at most 72 bytes")
	}
	h, err := (hash.Hasher{}).Make(password)
	if err != nil {
		return err
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.Exec(`INSERT INTO shelf_account(username,password_hash) VALUES ($1,$2)
 ON CONFLICT(singleton) DO UPDATE SET username=excluded.username,password_hash=excluded.password_hash`, username, h); err != nil {
		return err
	}
	if _, err = tx.Exec("DELETE FROM shelf_sessions"); err != nil {
		return err
	}
	return tx.Commit()
}

func digest(token string) []byte { v := sha256.Sum256([]byte(token)); return v[:] }
func sessionID(r *http.Request) []byte {
	c, err := r.Cookie(sessionCookie)
	if err != nil || c.Value == "" {
		return nil
	}
	return digest(c.Value)
}

func (a *account) username(r *http.Request) (string, error) {
	id := sessionID(r)
	if id == nil {
		return "", nil
	}
	var name string
	err := a.db.QueryRowContext(r.Context(), `SELECT username FROM shelf_account WHERE EXISTS
 (SELECT 1 FROM shelf_sessions WHERE digest=$1 AND expires_at>now())`, id).Scan(&name)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return name, err
}

func (a *account) protect(api http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name, err := a.username(r)
		if err != nil {
			problem(w, 503, "Unable to verify your session.")
			return
		}
		if name == "" {
			problem(w, 401, "Sign in to Manga Shelf.")
			return
		}
		api.ServeHTTP(w, r)
	})
}

func sendSession(w http.ResponseWriter, value string) {
	age := int(sessionLifetime.Seconds())
	if value == "" {
		age = -1
	}
	http.SetCookie(w, &http.Cookie{Name: sessionCookie, Value: value, Path: "/", HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode, MaxAge: age})
}

func (a *account) logout(w http.ResponseWriter, r *http.Request) {
	if _, err := a.db.ExecContext(r.Context(), "DELETE FROM shelf_sessions WHERE digest=$1", sessionID(r)); err != nil {
		problem(w, 503, "Unable to sign out. Try again.")
		return
	}
	sendSession(w, "")
	reply(w, 200, true)
}

type credentials struct{ Username, Password, NewPassword string }

func (a *account) authenticate(w http.ResponseWriter, r *http.Request) {
	var c credentials
	change := r.URL.Path == "/api/password"
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&c) != nil || len(c.Password) > hash.MaxBytes {
		problem(w, 400, "Check the password and try again.")
		return
	}
	// A single household account has one shared retry budget. Serialize bcrypt work.
	if !a.mu.TryLock() {
		problem(w, 429, "Another sign-in is in progress. Try again shortly.")
		return
	}
	defer a.mu.Unlock()
	if time.Now().After(a.resetAt) {
		a.failures = 0
		a.resetAt = time.Now().Add(time.Minute)
	}
	if a.failures >= 6 {
		problem(w, 429, "Too many attempts. Try again in a minute.")
		return
	}
	var name, h string
	err := a.db.QueryRowContext(r.Context(), "SELECT username,password_hash FROM shelf_account").Scan(&name, &h)
	if err != nil {
		problem(w, 503, "Account unavailable. Contact the server owner.")
		return
	}
	if !(hash.Hasher{}).CheckLogin(c.Password, h) || (!change && c.Username != name) {
		a.failures++
		if change {
			problem(w, 403, "Current password is incorrect.")
		} else {
			problem(w, 401, "Incorrect username or password.")
		}
		return
	}
	next := ""
	if change {
		if !validPassword(c.NewPassword) {
			problem(w, 400, "Use at least 12 characters and at most 72 bytes.")
			return
		}
		if c.NewPassword == c.Password {
			problem(w, 400, "Choose a different password.")
			return
		}
		next, err = (hash.Hasher{}).Make(c.NewPassword)
		if err != nil {
			problem(w, 500, "Could not update your password.")
			return
		}
	}
	token := rand.Text()
	if err = a.issue(r.Context(), sessionID(r), token, h, next); err != nil {
		problem(w, 503, "Could not save your session. Sign in again.")
		return
	}
	a.failures = 0
	sendSession(w, token)
	reply(w, 200, true)
}

func (a *account) issue(ctx context.Context, old []byte, token, expected, next string) error {
	tx, err := a.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var current string
	if err = tx.QueryRowContext(ctx, "SELECT password_hash FROM shelf_account FOR UPDATE").Scan(&current); err != nil {
		return err
	}
	if current != expected {
		return fmt.Errorf("account changed")
	}
	if next != "" {
		if _, err = tx.ExecContext(ctx, "UPDATE shelf_account SET password_hash=$1", next); err != nil {
			return err
		}
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM shelf_sessions WHERE $1 OR expires_at<=now() OR digest=$2", next != "", old); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO shelf_sessions(digest,expires_at) VALUES($1,$2)", digest(token), time.Now().Add(sessionLifetime)); err != nil {
		return err
	}
	return tx.Commit()
}
