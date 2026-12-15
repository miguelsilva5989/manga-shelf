package server

import (
	"encoding/json"
	"io"
	"net/http"
)

// One confirmation inserts new pieces or updates only the selected estimates.
// A stale revision must not silently overwrite a price entered on another device.
func (s *shelf) batchCollectibles(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Pieces    []collectibleInput `json:"pieces"`
		Estimates []struct {
			ID       int64    `json:"id"`
			Revision int64    `json:"revision"`
			Estimate estimate `json:"estimate"`
		} `json:"estimates"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 6<<20))
	dec.DisallowUnknownFields()
	if dec.Decode(&input) != nil || dec.Decode(new(any)) != io.EOF {
		problem(w, 400, "Check the details and photo size.")
		return
	}
	adding, pricing := len(input.Pieces) > 0, len(input.Estimates) > 0
	if adding == pricing || len(input.Pieces) > 20 || len(input.Estimates) > 10000 {
		problem(w, 400, "Choose up to 20 pieces or a list of estimates.")
		return
	}
	photos := make([][]byte, len(input.Pieces))
	for i := range input.Pieces {
		photo, err := input.Pieces[i].prepare()
		if err != nil {
			problem(w, 400, err.Error())
			return
		}
		photos[i] = photo
	}
	seen := map[int64]bool{}
	for _, v := range input.Estimates {
		if v.ID <= 0 || v.Revision <= 0 || seen[v.ID] || !v.Estimate.valid() {
			problem(w, 400, "Check the estimated value and source.")
			return
		}
		seen[v.ID] = true
	}
	ctx := r.Context()
	fail := func() { problem(w, 500, "Could not save your selection.") }
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		fail()
		return
	}
	defer tx.Rollback()
	for i, p := range input.Pieces {
		details, _ := json.Marshal(p.Details)
		if _, err := tx.ExecContext(ctx, "INSERT INTO collectibles(details,photo) VALUES($1,$2)", details, photos[i]); err != nil {
			fail()
			return
		}
	}
	for _, v := range input.Estimates {
		data, _ := json.Marshal(v.Estimate)
		res, err := tx.ExecContext(ctx, `UPDATE collectibles SET details=jsonb_set(details,'{estimate}',$1::jsonb), revision=revision+1 WHERE id=$2 AND revision=$3`, data, v.ID, v.Revision)
		if err != nil {
			fail()
			return
		}
		if n, _ := res.RowsAffected(); n != 1 {
			problem(w, 409, "A piece changed. Reload before saving estimates. No changes were made.")
			return
		}
	}
	if err := tx.Commit(); err != nil {
		fail()
		return
	}
	s.pieceChanges.notify()
	reply(w, 200, object{"saved": len(input.Pieces) + len(input.Estimates)})
}
