package catalog

import (
	"context"
	"encoding/json"
	"net/url"
	"slices"
	"strings"
	"time"
)

// Use the same per-host cooldown as release lookups after a rate limit.
// Each fallback has its own budget so one stalled provider can't use both.
func searchJSON(ctx context.Context, address string, out any) bool {
	if ctx.Err() != nil {
		return false
	}
	ctx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
	defer cancel()
	return json.Unmarshal([]byte(publisherPage(ctx, address)), out) == nil
}

func googleSuggestions(ctx context.Context, title, lang string) ([]Book, bool) {
	params := url.Values{"q": {"intitle:" + title}, "langRestrict": {lang}, "printType": {"books"}, "maxResults": {"15"}, "fields": {"totalItems,items(volumeInfo(title,publisher,language,categories))"}}
	var result struct {
		TotalItems *int
		Items      []struct {
			VolumeInfo struct {
				Title, Publisher, Language string
				Categories                 []string
			}
		}
	}
	if !searchJSON(ctx, "https://www.googleapis.com/books/v1/volumes?"+params.Encode(), &result) || result.TotalItems == nil {
		return nil, false
	}
	books := []Book{}
	for _, item := range result.Items {
		v := item.VolumeInfo
		if v.Language != lang {
			continue
		}
		b := fromTitle(v.Title, v.Publisher, "")
		b.Language, b.Volume, b.Evidence = lang, "", "Google Books"
		if strings.Contains(strings.ToLower(strings.Join(v.Categories, " ")), "manga") && b.Kind == "Book" {
			b.Kind, b.Standalone = "Manga", false
		}
		canonicalEdition(&b)
		addSuggestion(&books, title, b)
	}
	return books, true
}

// Apple lists digital books by storefront. The storefront does not establish
// the language, publisher, ISBN or binding of the user's physical copy.
func appleSuggestions(ctx context.Context, title, lang string) []Book {
	country := map[string]string{"en": "US", "es": "ES", "ca": "ES", "fr": "FR", "it": "IT", "pt": "PT", "de": "DE", "ja": "JP", "nl": "NL", "pl": "PL", "zh": "TW", "ko": "KR", "ru": "RU"}[lang]
	if country == "" {
		return nil
	}
	params := url.Values{"term": {title}, "entity": {"ebook"}, "country": {country}, "limit": {"10"}}
	var result struct {
		Results []struct {
			TrackName, Kind  string
			GenreIDs, Genres []string
		}
	}
	if !searchJSON(ctx, "https://itunes.apple.com/search?"+params.Encode(), &result) {
		return nil
	}
	var books []Book
	for _, item := range result.Results {
		if item.Kind != "ebook" || (!slices.Contains(item.GenreIDs, "10016") && !slices.Contains(item.Genres, "Manga")) {
			continue
		}
		name := item.TrackName
		if m := coverSuffix.FindStringSubmatch(standardNumber(name)); m != nil {
			name = m[1]
		}
		addSuggestion(&books, title, Book{Title: name, Kind: "Manga", Evidence: "Apple Books", Uncertain: true})
	}
	return books
}
