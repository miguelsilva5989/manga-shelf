package library

import (
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

var Languages = map[string]string{"en": "eng", "es": "spa", "ja": "jpn", "fr": "fre", "de": "ger", "it": "ita", "pt": "por", "ca": "cat", "ko": "kor", "zh": "chi", "nl": "dut", "pl": "pol", "ru": "rus"}

type Release struct {
	Volume    string `json:"volume,omitempty"` // Printed range for an omnibus, e.g. 1-2.
	USD       int    `json:"usd,omitempty"`
	Hardcover bool   `json:"-"`
	Number    int    `json:"number"`
	Published bool   `json:"published,omitempty"`
	Date      string `json:"date"`
	ISBN      string `json:"isbn"`
	URL       string `json:"url"`
	Cover     string `json:"cover,omitempty"`
}

type Report struct {
	Alias    *CatalogAlias `json:"alias,omitempty"`
	Source   string        `json:"source"`
	URL      string        `json:"url"`
	Checked  string        `json:"checked"`
	Releases []Release     `json:"releases"`
	Partial  bool          `json:"partial"`
}

type CatalogAlias struct {
	Title   string `json:"title"`
	Edition string `json:"edition"`
}

type Book struct {
	ArtworkURL  string  `json:"-"`
	Rating      string  `json:"rating,omitempty"`
	Genre       string  `json:"genre,omitempty"`
	Binding     string  `json:"binding,omitempty"`
	Evidence    string  `json:"evidence,omitempty"`
	Inferred    string  `json:"inferred,omitempty"`
	LookupIssue string  `json:"lookupIssue,omitempty"`
	RetryAt     int64   `json:"retryAt,omitempty"`
	Standalone  bool    `json:"standalone"`
	FallbackArt bool    `json:"fallbackArt,omitempty"`
	Artwork     bool    `json:"artwork,omitempty"`
	ID          int64   `json:"id,omitempty"`
	Title       string  `json:"title"`
	Volume      string  `json:"volume"`
	Edition     string  `json:"edition"`
	ISBN        string  `json:"isbn"`
	Language    string  `json:"language"`
	Kind        string  `json:"kind"`
	Label       string  `json:"label,omitempty"`
	Cover       int64   `json:"cover,omitempty"`
	Report      *Report `json:"report,omitempty"`
	Uncertain   bool    `json:"uncertain,omitempty"`
}

func ValidISBN(v string) bool {
	if len(v) != 13 || !(strings.HasPrefix(v, "978") || strings.HasPrefix(v, "979")) {
		return false
	}
	sum := 0
	for i, c := range v {
		if c < '0' || c > '9' {
			return false
		}
		sum += int(c-'0') * (1 + 2*(i%2))
	}
	return sum%10 == 0
}

var zeros = regexp.MustCompile(`^0+([0-9]+)$`)

func (b *Book) Normalize() bool {
	if b.Kind == "" {
		b.Kind = "Manga"
	}
	switch b.Binding {
	case "", "Paperback", "Hardcover", "Deluxe hardcover":
	default:
		return false
	}
	switch b.Kind {
	case "Manga", "Manhwa", "Manhua", "Light novel", "Novel", "Book", "Art book", "Comic", "Other":
	default:
		return false
	}
	if b.Language != "" && Languages[b.Language] == "" {
		return false
	}
	switch b.Rating {
	case "", "All ages", "Teen", "13+", "Teen Plus", "Older Teen", "16+", "18+", "Mature", "Unrated":
	default:
		return false
	}
	b.Genre = strings.Join(strings.Fields(b.Genre), " ")
	if utf8.RuneCountInString(b.Genre) > 48 {
		return false
	}
	b.Label = strings.Join(strings.Fields(b.Label), " ")
	if utf8.RuneCountInString(b.Label) > 60 {
		return false
	}
	b.Title = strings.Join(strings.Fields(b.Title), " ")
	b.Edition = strings.Join(strings.Fields(b.Edition), " ")
	b.Volume = VolumeKey(strings.TrimSpace(b.Volume))
	b.ISBN = strings.NewReplacer("-", "", " ", "").Replace(b.ISBN)
	return b.Title != "" && utf8.RuneCountInString(b.Title) <= 180 && utf8.RuneCountInString(b.Edition) <= 120 && utf8.RuneCountInString(b.Volume) <= 20 && (b.ISBN == "" || ValidISBN(b.ISBN))
}

var PrintedRange = regexp.MustCompile(`^([1-9][0-9]{0,3})\s*[-–—]\s*([1-9][0-9]{0,3})$`)

func VolumeKey(label string) string {
	if m := PrintedRange.FindStringSubmatch(label); m != nil {
		return m[1] + "-" + m[2]
	}
	return zeros.ReplaceAllString(label, "$1")
}

func (r Release) Label() string {
	if r.Volume != "" {
		return r.Volume
	}
	return strconv.Itoa(r.Number)
}
