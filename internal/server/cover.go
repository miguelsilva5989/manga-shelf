package server

import (
	"bytes"
	"image/jpeg"
	"io"
	"net/http"
	"strconv"
)

func (s *shelf) cover(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		problem(w, 400, "Invalid volume.")
		return
	}
	var data []byte
	switch r.Method {
	case http.MethodGet, http.MethodHead:
		if s.DB.QueryRowContext(r.Context(), "SELECT coalesce(cover,artwork) FROM volumes WHERE id=$1", id).Scan(&data) != nil || len(data) == 0 {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", http.DetectContentType(data))
		w.Write(data)
		return
	case http.MethodPut:
		raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
		cfg, decodeErr := jpeg.DecodeConfig(bytes.NewReader(raw))
		if err != nil || decodeErr != nil || cfg.Width > 800 || cfg.Height > 800 {
			problem(w, 400, "Choose a smaller cover photo.")
			return
		}
		image, err := jpeg.Decode(bytes.NewReader(raw))
		var out bytes.Buffer
		if err != nil || jpeg.Encode(&out, image, &jpeg.Options{Quality: 90}) != nil {
			problem(w, 400, "Unreadable cover photo.")
			return
		}
		data = out.Bytes()
	case http.MethodDelete:
	// Restore catalog artwork.
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	res, err := s.DB.ExecContext(r.Context(), "UPDATE volumes SET cover=$1,next_lookup=NULL,cover_version=cover_version+1 WHERE id=$2", data, id)
	if err != nil {
		problem(w, 500, "Could not save artwork.")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		problem(w, 404, "This volume was removed.")
		return
	}
	reply(w, 200, true)
}
