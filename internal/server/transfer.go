package server

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// Keep the portable format independent of sessions, derived reports and local IDs.
type record struct {
	Title    string `json:"title"`
	Volume   string `json:"volume"`
	Edition  string `json:"edition"`
	Language string `json:"language"`
	Kind     string `json:"kind"`
	Binding  string `json:"binding"`
	ISBN     string `json:"isbn"`
	Label    string `json:"label"`
	Genre    string `json:"genre,omitempty"`
	Rating   string `json:"rating,omitempty"`
}

var columns = []string{"title", "volume", "edition", "language", "kind", "binding", "isbn", "label", "genre", "rating"}

func exportCell(v string) string {
	if strings.HasPrefix(v, "'") || strings.ContainsAny(v[:min(1, len(v))], "=+-@\t\r\n") {
		return "'" + v
	}
	return v
}

func (s *shelf) exportBooks(w http.ResponseWriter, r *http.Request) {
	books, err := s.Books(r.Context())
	if err != nil {
		problem(w, 500, "Could not export your shelf.")
		return
	}
	rows := make([]record, 0, len(books))
	for _, b := range books {
		rows = append(rows, record{b.Title, b.Volume, b.Edition, b.Language, b.Kind, b.Binding, b.ISBN, b.Label, b.Genre, b.Rating})
	}
	w.Header().Set("Cache-Control", "no-store")
	if r.URL.Query().Get("format") == "csv" {
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="manga-shelf.csv"`)
		out := csv.NewWriter(w)
		out.Write(columns)
		for _, v := range rows {
			row := []string{v.Title, v.Volume, v.Edition, v.Language, v.Kind, v.Binding, v.ISBN, v.Label, v.Genre, v.Rating}
			for i, x := range row {
				row[i] = exportCell(x)
			}
			out.Write(row)
		}
		out.Flush()
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="manga-shelf.json"`)
	reply(w, 200, rows)
}

func readBooks(data []byte) ([]Book, error) {
	data = bytes.TrimSpace(bytes.TrimPrefix(data, []byte("\xef\xbb\xbf")))
	var rows []record
	if bytes.HasPrefix(data, []byte("[")) {
		if err := json.Unmarshal(data, &rows); err != nil {
			return nil, fmt.Errorf("Use a Manga Shelf JSON array with text fields.")
		}
	} else {
		rd := csv.NewReader(bytes.NewReader(data))
		head, err := rd.Read()
		if err != nil {
			return nil, fmt.Errorf("Choose a Manga Shelf CSV or JSON file.")
		}
		index := map[string]int{}
		for i, name := range head {
			index[strings.ToLower(strings.TrimSpace(name))] = i
		}
		for _, key := range columns[:2] {
			if _, ok := index[key]; !ok {
				return nil, fmt.Errorf("CSV needs title and volume columns. Leave volume empty for one-shots.")
			}
		}
		for len(rows) <= 10000 {
			fields, err := rd.Read()
			if err == io.EOF {
				break
			}
			if err != nil {
				return nil, fmt.Errorf("Check CSV row %d.", len(rows)+2)
			}
			var v record
			for j, dst := range []*string{&v.Title, &v.Volume, &v.Edition, &v.Language, &v.Kind, &v.Binding, &v.ISBN, &v.Label, &v.Genre, &v.Rating} {
				if k, ok := index[columns[j]]; ok {
					val := fields[k]
					if strings.HasPrefix(val, "'") && exportCell(val[1:]) == val {
						val = val[1:]
					}
					*dst = val
				}
			}
			rows = append(rows, v)
		}
	}
	if len(rows) < 1 || len(rows) > 10000 {
		return nil, fmt.Errorf("Choose a file with 1 to 10,000 books.")
	}
	books := make([]Book, len(rows))
	for i, v := range rows {
		books[i] = Book{Title: v.Title, Volume: v.Volume, Edition: v.Edition, Language: v.Language, Kind: v.Kind, Binding: v.Binding, ISBN: v.ISBN, Label: v.Label, Genre: v.Genre, Rating: v.Rating}
		if !books[i].Normalize() {
			return nil, fmt.Errorf("Check book %d for an invalid title, language, type, binding, genre, age rating or ISBN-13.", i+1)
		}
	}
	return books, nil
}

func (s *shelf) importBooks(w http.ResponseWriter, r *http.Request) {
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 8<<20))
	if err != nil {
		problem(w, 400, "Choose a file under 8 MB.")
		return
	}
	books, err := readBooks(raw)
	if err != nil {
		problem(w, 400, err.Error())
		return
	}
	if r.URL.Query().Get("preview") == "1" {
		reply(w, 200, books)
		return
	}
	s.insertBooks(w, r, books, true)
}
