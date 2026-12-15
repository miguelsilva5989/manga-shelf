package server

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAssistantConfiguration(t *testing.T) {
	t.Setenv("ASK_SHELF_MODEL", "local/model")
	t.Setenv("ASK_SHELF_API_KEY", "secret")
	for _, u := range []string{"file:///tmp/chat", "https://user:pass@example.com", "http://localhost/?key=secret", "bad url"} {
		t.Setenv("ASK_SHELF_URL", u)
		if _, err := configuredAssistant(); err == nil {
			t.Errorf("accepted invalid endpoint %q", u)
		}
	}
	t.Setenv("ASK_SHELF_URL", "http://127.0.0.1:8080/v1/chat/completions")
	p, err := configuredAssistant()
	raw, _ := json.Marshal(p)
	if err != nil || p.Model != "local/model" || p.Key != "secret" || p.Responses || strings.Contains(string(raw), "secret") || strings.Contains(string(raw), "127.0.0.1") {
		t.Fatal("server model configuration or credential exposure")
	}
	t.Setenv("ASK_SHELF_MODEL", "")
	if _, err := configuredAssistant(); err == nil {
		t.Fatal("missing model accepted")
	}
}

func TestAssistantGuard(t *testing.T) {
	s := shelf{asking: make(chan struct{}, 1)}
	for _, body := range []string{`{"question":"hello","endpoint":"https://example.com"}`, `{"quick":"delete_book"}`, `{"quick":"plan_purchases","budget":-1}`, `{"volume":true,"question":"hello"}`, `{"question":"hello"}`, `{"quick":"get_collection_stats"} {}`, `{"question":"` + strings.Repeat("a", 2001) + `"}`} {
		req := httptest.NewRequest("POST", "/api/assistant", strings.NewReader(body))
		w := httptest.NewRecorder()
		s.ask(w, req)
		if w.Code != 400 {
			t.Fatalf("expected 400, got %d", w.Code)
		}
	}
	s.assistant.Endpoint = "http://localhost"
	s.asking <- struct{}{}
	req := httptest.NewRequest("POST", "/api/assistant", strings.NewReader(`{"question":"hello"}`))
	w := httptest.NewRecorder()
	s.ask(w, req)
	if w.Code != 429 {
		t.Fatal("failed to enforce one in-flight question")
	}
}
