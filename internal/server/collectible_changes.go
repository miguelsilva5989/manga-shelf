package server

import (
	"net/http"
	"strconv"
	"sync"
	"time"
)

// All writes on this shelf go through the same app. Closing a generation
// wakes every connected device without tying up database connections.
type collectibleChanges struct {
	mu      sync.Mutex
	version int64
	changed chan struct{}
}

func (c *collectibleChanges) snapshot() (string, <-chan struct{}) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.changed == nil {
		c.changed = make(chan struct{})
		c.version = time.Now().UnixNano()
	}
	return strconv.FormatInt(c.version, 10), c.changed
}

func (c *collectibleChanges) notify() {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.changed != nil {
		close(c.changed)
		c.changed = make(chan struct{})
		c.version++
	}
}

func (c *collectibleChanges) wait(w http.ResponseWriter, r *http.Request) {
	version, changed := c.snapshot()
	if r.URL.Query().Get("since") == version {
		select {
		case <-r.Context().Done():
			return
		case <-time.After(25 * time.Second):
			reply(w, 200, false)
			return
		case <-changed:
		}
	}
	reply(w, 200, true)
}
