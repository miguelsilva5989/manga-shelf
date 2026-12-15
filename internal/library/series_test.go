package library

import "testing"

func TestGroupEditionsAndReports(t *testing.T) {
	books := []Book{
		{Title: "Series", Volume: "1", Edition: "Press", Language: "en", Kind: "Manga", ISBN: "owned"},
		{Title: "SERIES", Volume: "6", Inferred: "press", Language: "en", Kind: "Manga", Report: &Report{Checked: "2026-03-01", Releases: []Release{
			{Number: 1, ISBN: "owned"}, {Number: 2, Date: "2026-03-01"}, {Number: 3, Published: true}, {Number: 4, Date: "2026-03-02"}, {Number: 7},
		}}},
		{Title: "Series", Volume: "1", Edition: "Press", Language: "es", Kind: "Manga"},
		{Title: "Series", Volume: "1", Edition: "Press", Language: "en", Kind: "Novel"},
		{Title: "Series", Volume: "1", Edition: "Deluxe", Language: "en", Kind: "Manga"},
	}
	groups := Group(books)
	if len(groups) != 4 || groups[0].Count != 2 || groups[0].PossibleGaps() != 1 {
		t.Fatal(groups)
	}
	c := groups[0]
	for i, want := range []string{"owned", "missing", "missing", "upcoming", "unknown"} {
		if got := c.Status(c.Report.Releases[i]); got != want {
			t.Errorf("release %d: %s, want %s", i, got, want)
		}
	}
	books[0].ISBN = "replacement"
	if c := Group(books)[0]; !c.Conflict || c.Report != nil || c.PossibleGaps() != 4 {
		t.Fatal(c)
	}
}

func TestOmnibusAndStandalone(t *testing.T) {
	r := &Report{Checked: "2026-01-01", Releases: []Release{{Number: 1, Volume: "1-2", Published: true}, {Number: 3, Volume: "3-4", Published: true}}}
	b := Book{Title: "Omnibus", Volume: "1 – 2", Report: r}
	c := Group([]Book{b})[0]
	if c.PossibleGaps() != 0 || c.Status(r.Releases[0]) != "owned" || c.Status(r.Releases[1]) != "missing" {
		t.Fatal(c)
	}
	b.Volume = ""
	if c := Group([]Book{b})[0]; c.Report != nil || c.Conflict {
		t.Fatal(c)
	}
}

func TestPartialReportShowsEarlierUnverifiedNumbers(t *testing.T) {
	c := Collection{Owned: map[string]string{"1": ""}, Report: &Report{Partial: true, Checked: "2026-12-15", Releases: []Release{
		{Number: 1, Published: true}, {Number: 7, Published: true}, {Number: 23, Date: "2027-01-01"},
	}}}
	if c.PossibleGaps() != 5 {
		t.Fatal(c.PossibleGaps())
	}
	c.Report.Releases[1].Volume = "7-8"
	if c.PossibleGaps() != 0 {
		t.Fatal("split an omnibus")
	}
}
