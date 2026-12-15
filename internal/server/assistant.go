package server

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"app/internal/assistant"
)

// A dedicated Chat Completions endpoint is controlled by the operator.
// Never forward credentials from the browser or a scan provider to it.
func configuredAssistant() (assistant.Provider, error) {
	endpoint := strings.TrimSpace(os.Getenv("ASK_SHELF_URL"))
	if endpoint == "" {
		return assistant.Provider{}, nil
	}
	u, err := url.Parse(endpoint)
	model := strings.TrimSpace(os.Getenv("ASK_SHELF_MODEL"))
	if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.RawQuery != "" || u.Fragment != "" || !modelName.MatchString(model) {
		return assistant.Provider{}, fmt.Errorf("configure ASK_SHELF_URL as a Chat Completions URL and set ASK_SHELF_MODEL")
	}
	return assistant.Provider{Name: "Server model", Model: model, Endpoint: endpoint, Key: os.Getenv("ASK_SHELF_API_KEY")}, nil
}

func (s *shelf) ask(w http.ResponseWriter, r *http.Request) {
	var input assistant.Request
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 80<<10))
	dec.DisallowUnknownFields()
	if dec.Decode(&input) != nil || dec.Decode(new(any)) != io.EOF {
		problem(w, 400, "Check the question and conversation length.")
		return
	}
	if err := input.Validate(); err != nil {
		problem(w, 400, err.Error())
		return
	}
	model := s.assistant
	if input.Quick == "" {
		if model.Endpoint == "" {
			p, err := s.aiProvider(r)
			if err != nil {
				problem(w, 400, "Select a model and API key in Ask Shelf settings.")
				return
			}
			model = assistant.Provider{Name: p.Name, Model: p.Model, Endpoint: p.endpoint, Key: p.key, Responses: p.Name == "OpenAI"}
		}
		select {
		case s.asking <- struct{}{}:
			defer func() { <-s.asking }()
		default:
			problem(w, 429, "Another question is in progress. Try again shortly.")
			return
		}
	}
	ctx, cancel := context.WithTimeout(r.Context(), 100*time.Second)
	defer cancel()
	var prices assistant.Prices
	if err := s.DB.QueryRowContext(ctx, "SELECT valuation FROM shelf_preferences WHERE singleton").Scan(&prices); err != nil {
		problem(w, 500, "Could not load your shelf settings.")
		return
	}
	w.Header().Set("Content-Type", "application/x-ndjson")
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Accel-Buffering", "no")
	enc := json.NewEncoder(w)
	send := func(e assistant.Event) error {
		if err := enc.Encode(e); err != nil {
			return err
		}
		return http.NewResponseController(w).Flush()
	}
	if err := assistant.Ask(ctx, s.Store, prices, model, input, send); err != nil {
		if r.Context().Err() == nil {
			send(assistant.Event{Error: err.Error()})
		}
		return
	}
	send(assistant.Event{Done: true})
}
