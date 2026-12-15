package catalog

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"time"
)

// VIZ publishes its autocomplete index as a JavaScript assignment. Decode
// only its JSON array. A refresh never sends a user's search to VIZ.
type vizIndex struct {
	mu      sync.Mutex
	refresh time.Time
	titles  []string
}

var englishSeries vizIndex

func (v *vizIndex) load(ctx context.Context) []string {
	v.mu.Lock()
	defer v.mu.Unlock()
	if time.Now().Before(v.refresh) || ctx.Err() != nil {
		return v.titles
	}
	ctx, cancel := context.WithTimeout(ctx, 1200*time.Millisecond)
	defer cancel()
	page := publisherPage(ctx, viz+"/search/series_titles.js")
	_, data, ok := strings.Cut(page, "var series_suggestions =")
	var entries []struct{ Title string }
	if ok && json.Unmarshal([]byte(strings.TrimSuffix(strings.TrimSpace(data), ";")), &entries) == nil {
		var names []string
		for _, entry := range entries {
			if name := strings.TrimSpace(entry.Title); name != "" {
				names = append(names, name)
			}
		}
		if len(names) > 0 {
			v.titles = names
			v.refresh = time.Now().Add(24 * time.Hour)
			return names
		}
	}
	// Keep the last good list. A cancelled keystroke shouldn't block a retry.
	if ctx.Err() != context.Canceled {
		v.refresh = time.Now().Add(5 * time.Minute)
	}
	return v.titles
}
