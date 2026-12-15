package main

import (
	"regexp"
	"strings"
)

var proseSuffix = regexp.MustCompile(`(?i)\s*\((?:light )?novel\)$`)

// Classify the edition before stripping its volume or format markers.
// Catalog subjects belong to the work and may include adaptations.
func catalogType(title, publisher string, subjects []string) string {
	name := strings.ToLower(title)
	imprint := slug(publisher)
	switch {
	case strings.Contains(name, "(manga)"):
		return "Manga"
	case strings.HasPrefix(imprint, "ize-press") || strings.Contains(name, "solo leveling") && strings.Contains(name, "(comic)"):
		return "Manhwa"
	case strings.Contains(name, "(comic)"):
		return "Comic"
	case strings.Contains(name, "light novel"):
		return "Light novel"
	case strings.HasPrefix(slug(name), "lord-of-mysteries") && strings.HasPrefix(imprint, "yen-"):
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
	if b.Language == "en" && slug(b.Title) == "lord-of-mysteries" && (b.Kind == "Novel" || b.Kind == "Light novel") && (b.Edition == "" || strings.HasPrefix(slug(b.Edition), "yen-")) {
		b.Title = "Lord of Mysteries"
		b.Edition = "Yen On"
		b.Kind = "Novel"
	}
	if soloComic(*b) {
		b.Title = "Solo Leveling"
		b.Edition = "Ize Press"
	}
}
