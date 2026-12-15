package server

import "testing"

func TestDescriptionMetadata(t *testing.T) {
	const text = "A doctor & a musician meet at a country hospital."
	if got := publisherSummary([]byte(`<meta content='A doctor &amp; a musician meet at a country hospital.' property="og:description">`)); got != text {
		t.Fatal(got)
	}
	if got := publisherSummary([]byte(`<meta name="description" content="short">`)); got != "" {
		t.Fatal(got)
	}
	for _, bad := range []string{"https://yenpress.com.evil.example/titles/", "https://user@yenpress.com/titles/book", "http://www.viz.com/product/1", "https://www.viz.com/blog", "https://localhost/books/1"} {
		if volumePublisher(bad) != "" {
			t.Fatal(bad)
		}
	}
	if volumePublisher("https://yenpress.com/titles/9781975363178-oshi-no-ko-vol-1") != "Yen Press" {
		t.Fatal("missing publisher")
	}
}
func TestDescriptionVolumeMatch(t *testing.T) {
	r := Report{Releases: []Release{{Number: 1, Volume: "1-2", ISBN: "9781975363178", URL: "first"}, {Number: 3, ISBN: "9781421536255", URL: "third"}}}
	for _, tc := range []struct{ vol, code, want string }{
		{"1", "", ""}, {"1–2", "", "first"}, {"3", "9781975363178", ""}, {"3", "9781421536255", "third"}, {"", "", ""},
	} {
		_, link := descriptionMatch(r, tc.vol, tc.code)
		if link != tc.want {
			t.Fatal(tc, link)
		}
	}
}
