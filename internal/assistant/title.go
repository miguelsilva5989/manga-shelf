package assistant

import (
	"strings"
	"unicode"

	"app/internal/library"
)

func words(text string) string {
	return strings.Join(strings.FieldsFunc(strings.ToLower(text), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsNumber(r)
	}), " ")
}

// Match complete titles in a question even when it omits punctuation. Don't
// impose a scope for ambiguous questions or incidental single-word matches.
func mentionedTitle(books []library.Book, question string) string {
	text := " " + words(question) + " "
	var found string
	for _, b := range books {
		if b.Title == found {
			continue
		}
		title := words(b.Title)
		if !strings.Contains(title, " ") || !strings.Contains(text, " "+title+" ") {
			continue
		}
		if found != "" && words(found) != title {
			return ""
		}
		found = b.Title
	}
	return found
}

// Tool calls sometimes shorten "My Dress-Up Darling" to just "Darling".
// Apply an exact title filter before pagination, keeping translations distinct.
func (s *snapshot) focus(title, query string) (*snapshot, string) {
	key := words(title)
	match := words(query)
	if key == "" && strings.Contains(match, " ") {
		// A follow-up may supply just the title in the tool arguments.
		for _, b := range s.books {
			if words(b.Title) == match {
				key = match
				break
			}
		}
	}
	if key == "" || !strings.Contains(key, match) {
		return s, query
	}
	focused := *s
	focused.books = nil
	for _, b := range s.books {
		if words(b.Title) == key {
			focused.books = append(focused.books, b)
		}
	}
	return &focused, ""
}
