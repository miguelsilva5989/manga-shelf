package server

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestProviderSeparation(t *testing.T) {
	for _, name := range []string{"OPENAI", "GEMINI", "OPENROUTER"} {
		for _, suffix := range []string{"_KEY_FILE", "_API_KEY", "_MODEL"} {
			t.Setenv(name+suffix, "")
		}
	}
	t.Setenv("AI_PROVIDER", "openai")
	t.Setenv("OPENAI_API_KEY", "fake-for-test")
	t.Setenv("GEMINI_MODEL", "vision-test")
	id, all, err := providers()
	if err != nil {
		t.Fatal(err)
	}
	public, _ := json.Marshal(all)
	if strings.Contains(string(public), "fake-for-test") || strings.Contains(string(public), "https://") {
		t.Fatal("private provider fields exposed")
	}
	s := shelf{providers: all, defaultProvider: id}
	req := httptest.NewRequest("POST", "/api/scan", nil)
	p, err := s.aiProvider(req)
	if err != nil || p.key != "fake-for-test" || !p.HasKey {
		t.Fatal("default provider unavailable")
	}
	req.Header.Set("X-Scan-Provider", "gemini")
	req.Header.Set("X-OpenAI-Key", "wrong-provider")
	if _, err = s.aiProvider(req); err == nil {
		t.Fatal("reused another provider's credentials")
	}
	req.Header.Set("X-Scan-Key", "test-only")
	for _, providerID := range []string{"gemini", "openrouter"} {
		req.Header.Set("X-Scan-Provider", providerID)
		req.Header.Set("X-Scan-Model", "vendor/vision-v1")
		p, err = s.aiProvider(req)
		if err != nil || p.key != "test-only" || p.Model != "vendor/vision-v1" {
			t.Fatal("override rejected")
		}
		for _, target := range []string{"", "isbn", "collectible"} {
			payload := p.payload([]byte("image"), target)
			if payload["input"] != nil || payload["messages"] == nil || payload["response_format"].(object)["type"] != "json_schema" {
				t.Fatal("wrong request format")
			}
		}
	}
	req.Header.Set("X-Scan-Provider", "https://example.org")
	if _, err = s.aiProvider(req); err == nil {
		t.Fatal("unexpected provider")
	}
	req.Header.Set("X-Scan-Provider", "openai")
	req.Header.Set("X-Scan-Model", "invalid model")
	if _, err = s.aiProvider(req); err == nil {
		t.Fatal("invalid model accepted")
	}
}

func TestChatCompletion(t *testing.T) {
	response := `{"choices":[{"finish_reason":"stop","message":{"content":"{\"books\":[{\"title\":\"Orchard\",\"volume\":\"2\"}]}"}}]}`
	if b, err := readVision(strings.NewReader(response)); err != nil || len(b) != 1 || b[0].Title != "Orchard" {
		t.Fatal(err)
	}
	if _, err := readVision(strings.NewReader(strings.Replace(response, "stop", "length", 1))); err == nil {
		t.Fatal("accepted incomplete response")
	}
}
