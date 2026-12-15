package server

import (
	"fmt"
	"net/http"
	"os"
	"regexp"
	"strings"

	"github.com/joho/godotenv"
)

// The browser selects a provider by name only. Never accept a destination URL
// from clients or reuse credentials between providers.
type provider struct {
	Name          string `json:"name"`
	Model         string `json:"model"`
	HasKey        bool   `json:"hasKey"`
	endpoint, key string
}

var modelName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9.:_/-]{0,159}$`)

func providers() (string, map[string]provider, error) {
	selected := strings.ToLower(strings.TrimSpace(os.Getenv("AI_PROVIDER")))
	if selected == "" {
		selected = "openai"
	}
	all := map[string]provider{
		"openai":     {Name: "OpenAI", endpoint: "https://api.openai.com/v1/responses", Model: defaultScanModel},
		"gemini":     {Name: "Google Gemini", endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"},
		"openrouter": {Name: "OpenRouter", endpoint: "https://openrouter.ai/api/v1/chat/completions"},
	}
	if _, ok := all[selected]; !ok {
		return "", nil, fmt.Errorf("AI_PROVIDER must be openai, gemini or openrouter")
	}
	for id, p := range all {
		prefix := strings.ToUpper(id)
		if v := strings.TrimSpace(os.Getenv(prefix + "_MODEL")); v != "" {
			p.Model = v
		}
		if p.Model != "" && !modelName.MatchString(p.Model) {
			return "", nil, fmt.Errorf("invalid %s_MODEL", prefix)
		}
		p.key = strings.TrimSpace(os.Getenv(prefix + "_API_KEY"))
		if path := os.Getenv(prefix + "_KEY_FILE"); p.key == "" && path != "" {
			values, err := godotenv.Read(path)
			if err != nil {
				return "", nil, fmt.Errorf("could not load %s_KEY_FILE", prefix)
			}
			p.key = strings.TrimSpace(values[prefix+"_API_KEY"])
		}
		p.HasKey = p.key != ""
		all[id] = p
	}
	return selected, all, nil
}

func (s *shelf) aiProvider(r *http.Request) (provider, error) {
	id := r.Header.Get("X-Scan-Provider")
	if id == "" {
		id = s.defaultProvider
	}
	p, ok := s.providers[id]
	if !ok {
		return provider{}, fmt.Errorf("Choose a supported AI provider.")
	}
	if model := strings.TrimSpace(r.Header.Get("X-Scan-Model")); model != "" {
		p.Model = model
	}
	if !modelName.MatchString(p.Model) {
		return provider{}, fmt.Errorf("Enter a valid model ID for %s.", p.Name)
	}
	header := "X-Scan-Key"
	if id == "openai" {
		header = "X-OpenAI-Key"
	}
	if key := strings.TrimSpace(r.Header.Get(header)); key != "" {
		p.key = key
	}
	if p.key == "" {
		return provider{}, fmt.Errorf("Enter a %s API key to use photo recognition.", p.Name)
	}
	return p, nil
}

func (p provider) payload(data []byte, target string) object {
	build := visionPayload
	if target == "collectible" {
		build = collectiblePayload
	} else if target == "isbn" {
		build = isbnPayload
	}
	body := build(data)
	if p.Name == "OpenAI" {
		body["model"] = p.Model
		delete(body, "reasoning")
		if p.Model == defaultScanModel {
			body["reasoning"] = object{"effort": "low"}
		}
		return body
	}
	format := body["text"].(object)["format"].(object)
	image := body["input"].([]object)[0]["content"].([]object)[0]["image_url"]
	return object{"model": p.Model, "messages": []object{
		{"role": "user", "content": []object{
			{"type": "text", "text": body["instructions"].(string) + " Respond with JSON matching the supplied schema."},
			{"type": "image_url", "image_url": object{"url": image}},
		}},
	}, "response_format": object{"type": "json_schema", "json_schema": object{"name": format["name"], "strict": true, "schema": format["schema"]}}}
}
