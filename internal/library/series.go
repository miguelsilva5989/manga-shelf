package library

import (
	"strconv"
	"strings"
)

// Series identifies one print edition, matching packages/core/books.ts.
type Series struct {
	Title    string `json:"title"`
	Edition  string `json:"edition"`
	Language string `json:"language"`
	Kind     string `json:"kind"`
}

func (b Book) Series() Series {
	edition := b.Edition
	if b.Inferred != "" {
		edition = b.Inferred
	}
	return Series{b.Title, edition, b.Language, b.Kind}
}

func (s Series) Key() Series {
	s.Title = strings.ToLower(strings.Join(strings.Fields(s.Title), " "))
	s.Edition = strings.ToLower(strings.Join(strings.Fields(s.Edition), " "))
	return s
}

type Collection struct {
	Series
	Count    int
	Owned    map[string]string // printed volume or range -> ISBN, possibly empty
	Report   *Report
	Conflict bool
}

// Group preserves input order for pagination. A changed ISBN can invalidate
// the whole report, including unowned releases on a different print run.
func Group(books []Book) []*Collection {
	bySeries := make(map[Series]*Collection)
	var groups []*Collection
	for _, b := range books {
		s := b.Series()
		k := s.Key()
		c := bySeries[k]
		if c == nil {
			c = &Collection{Series: s, Owned: make(map[string]string)}
			bySeries[k] = c
			groups = append(groups, c)
		}
		c.Count++
		if b.Volume != "" {
			c.Owned[VolumeKey(b.Volume)] = b.ISBN
		}
		if b.Report != nil {
			c.Report = b.Report
		}
	}
	for _, c := range groups {
		if len(c.Owned) == 0 {
			c.Report = nil
		}
		if c.Report == nil {
			continue
		}
		for _, v := range c.Report.Releases {
			if code := c.Owned[v.Label()]; code != "" && v.ISBN != "" && code != v.ISBN {
				c.Report = nil
				c.Conflict = true
				break
			}
		}
	}
	return groups
}

// Status is relative to the report's check date. A listing without a date
// needs explicit publisher confirmation to count as released.
func (c *Collection) Status(r Release) string {
	if _, ok := c.Owned[r.Label()]; ok {
		return "owned"
	}
	if r.Published || (r.Date != "" && r.Date <= c.Report.Checked) {
		return "missing"
	}
	if r.Date > c.Report.Checked {
		return "upcoming"
	}
	return "unknown"
}

// PossibleGaps counts holes in numeric runs that have no catalog listing.
// Printed omnibus ranges are single books, never expanded into singles.
func (c *Collection) PossibleGaps() int {
	maximum := 0
	for label := range c.Owned {
		if n, err := strconv.Atoi(label); err == nil && n > maximum && n <= 2500 {
			maximum = n
		}
	}
	known := map[int]bool{}
	if c.Report != nil {
		lastRelease := 0
		omnibus := false
		for _, v := range c.Report.Releases {
			known[v.Number] = true
			omnibus = omnibus || v.Volume != ""
			if v.Number <= 2500 && (v.Published || v.Date != "" && v.Date <= c.Report.Checked) {
				lastRelease = max(lastRelease, v.Number)
			}
		}
		if c.Report.Partial && !omnibus {
			maximum = max(maximum, lastRelease)
		}
	}
	count := 0
	for n := 1; n < maximum; n++ {
		if _, ok := c.Owned[strconv.Itoa(n)]; !ok && !known[n] {
			count++
		}
	}
	return count
}
