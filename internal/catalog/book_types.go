package catalog

import (
	"regexp"
	"strings"
)

var artBookName = regexp.MustCompile(`(?i)\bart[ -]?books?\b`)
var artVolume = regexp.MustCompile(`(?i)^(.*?)[ ,:-]+(?:vol(?:ume)?\.?|#)\s*(\d{1,4})$`)

// Numbers in game and film titles identify the work. Only an explicit
// volume marker identifies a numbered art book.
func parseArtBook(b *Book) {
	if m := artVolume.FindStringSubmatch(b.Title); m != nil {
		b.Title, b.Volume = m[1], m[2]
	}
	b.Standalone = b.Volume == ""
}

var proseSuffix = regexp.MustCompile(`(?i)\s*\((?:light )?novel\)$`)

// Classify the edition before stripping its volume or format markers.
// Catalog subjects belong to the work and may include adaptations.
func catalogType(title, publisher string, subjects []string) string {
	name := strings.ToLower(title)
	imprint := Slug(publisher)
	switch {
	case artBookName.MatchString(name) || strings.HasPrefix(name, "the art of ") && strings.HasPrefix(imprint, "dark-horse"):
		return "Art book"
	case strings.Contains(name, "(manga)"):
		return "Manga"
	case strings.HasPrefix(imprint, "ize-press") || strings.Contains(name, "solo leveling") && strings.Contains(name, "(comic)"):
		return "Manhwa"
	case strings.Contains(name, "(comic)"):
		return "Comic"
	case strings.Contains(name, "light novel"):
		return "Light novel"
	case strings.HasPrefix(Slug(name), "lord-of-mysteries") && strings.HasPrefix(imprint, "yen-"):
		return "Novel"
	case strings.Contains(name, "(novel)"):
		return "Novel"
	case strings.HasPrefix(imprint, "yen-on"):
		return "Light novel"
	case strings.HasPrefix(imprint, "viz"), strings.Contains(imprint, "manga"), strings.HasPrefix(imprint, "shonen-"), strings.HasPrefix(imprint, "kodansha"), strings.HasPrefix(imprint, "yen-press"), strings.HasPrefix(imprint, "seven-seas"), strings.HasPrefix(imprint, "dark-horse"), strings.Contains(imprint, "ivrea"), strings.Contains(imprint, "norma-editorial"), imprint == "vertical", imprint == "ghost-ship":
		return "Manga"
	}
	for _, subject := range subjects {
		switch strings.ToLower(subject) {
		case "manga", "mangas":
			return "Manga"
		case "manhwa":
			return "Manhwa"
		case "light novels":
			return "Light novel"
		}
	}
	for _, subject := range subjects {
		s := strings.ToLower(subject)
		if (strings.Contains(s, "fiction") && !strings.Contains(s, "nonfiction") && !strings.Contains(s, "non-fiction")) || s == "fantasy" || s == "novels" {
			return "Novel"
		}
	}
	return "Book"
}

func canonicalEdition(b *Book) {
	if b.Language == "en" && Slug(b.Title) == "lord-of-mysteries" && (b.Kind == "Novel" || b.Kind == "Light novel") && (b.Edition == "" || strings.HasPrefix(Slug(b.Edition), "yen-")) {
		b.Title = "Lord of Mysteries"
		b.Edition = "Yen On"
		b.Kind = "Novel"
	}
	if SoloComic(*b) {
		b.Title = "Solo Leveling"
		b.Edition = "Ize Press"
	}
}

func NormalizeScan(b *Book) {
	title := Slug(b.Title)
	canonicalEdition(b)
	if b.Kind == "Art book" || catalogType(b.Title, b.Edition, nil) == "Art book" {
		b.Kind = "Art book"
		if b.Standalone {
			b.Volume = ""
		}
		parseArtBook(b)
		if b.Language == "en" && (b.Edition == "" || strings.HasPrefix(Slug(b.Edition), "dark-horse")) && (artQuery(b.Title) == artQuery(stalkerArt.Title) || artQuery(b.Title) == "theartofstalker2") {
			b.Title, b.Edition, b.Volume, b.Standalone = stalkerArt.Title, stalkerArt.Edition, "", true
			if b.Binding == "" {
				b.Binding = stalkerArt.Binding
			}
		}
	}
	if b.Standalone || title == "look-back" || title == "goodbye-eri" || title == "goodby-eri" {
		b.Standalone = true
		b.Volume = ""
	} else if b.Volume == "" {
		b.Uncertain = true
	}
	if b.Language == "en" && (title == "hellsing" || title == "berserk") && b.Binding == "Hardcover" && strings.HasPrefix(Slug(b.Edition), "dark-horse") {
		b.Binding = "Deluxe hardcover"
	}
	if b.Binding == "Deluxe hardcover" {
		if !strings.Contains(title, "deluxe") {
			b.Title = strings.TrimSpace(b.Title + " Deluxe")
		}
		if strings.TrimSpace(b.Evidence) == "" {
			b.Uncertain = true
		}
	} else if b.Binding == "" && (title == "berserk" || title == "hellsing" || title == "vinland-saga") {
		b.Uncertain = true
	}
}
