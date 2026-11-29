//go:build !llama

package inference

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func (e *LlamaEngine) PreparePromptPrefix(ctx context.Context, request *api.ChatCompletionRequest) (int, error) {
	return e.httpEngine.PreparePromptPrefix(ctx, request)
}

func (e *LlamaHTTPEngine) PreparePromptPrefix(ctx context.Context, request *api.ChatCompletionRequest) (int, error) {
	if request == nil || len(request.Messages) == 0 {
		return 0, fmt.Errorf("prompt preparation requires system instructions")
	}
	for _, message := range request.Messages {
		if _, text := message.Content.(string); message.Role != "system" || !text || len(message.ToolCalls) != 0 {
			return 0, fmt.Errorf("prompt preparation accepts system text only")
		}
	}
	copy := *request
	copy.Model, copy.Stream, copy.StreamOptions = "", false, nil
	// Some templates require a user message even when rendering a prefix.
	// A random boundary is used only by the formatter, then removed before
	// inference. No invented user text or answer enters the model cache.
	var nonce [24]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return 0, err
	}
	boundary := "OFFGRID_PREFIX_BOUNDARY_" + hex.EncodeToString(nonce[:])
	copy.Messages = append(append([]api.ChatMessage(nil), request.Messages...), api.ChatMessage{Role: "user", Content: boundary})
	body, err := marshalLlamaRequest(&copy, requiresSingleSystem(request.Model, e.modelPath))
	if err != nil {
		return 0, err
	}
	var templating map[string]any
	if err = json.Unmarshal(body, &templating); err != nil {
		return 0, err
	}
	// An assistant suffix would diverge from the first real user's header. This
	// is particularly costly for recurrent models whose state cannot roll back
	// to every arbitrary token. Stop before the first user's content.
	templating["add_generation_prompt"] = false
	var applied struct {
		Prompt string `json:"prompt"`
	}
	if err = e.prefixJSON(ctx, "/apply-template", templating, &applied); err != nil {
		return 0, err
	}
	if strings.Count(applied.Prompt, boundary) != 1 {
		return 0, fmt.Errorf("runtime template did not preserve the preparation boundary")
	}
	prefix := applied.Prompt[:strings.Index(applied.Prompt, boundary)]
	if prefix == "" {
		return 0, fmt.Errorf("runtime returned an empty preparation prefix")
	}
	var result struct {
		Content   string `json:"content"`
		Evaluated int    `json:"tokens_evaluated"`
		Predicted *int   `json:"tokens_predicted"`
		Truncated bool   `json:"truncated"`
	}
	// The pinned runtime samples one token even for n_predict=0. Explicitly
	// bound the probe to one token and discard it; only the prompt is reusable.
	// No continuation is returned, saved as a message, or dispatched as a tool.
	err = e.prefixJSON(ctx, "/completion", map[string]any{
		"prompt": prefix, "n_predict": 1, "cache_prompt": true,
		"stream": false, "response_fields": []string{"content", "tokens_evaluated", "tokens_predicted", "truncated"},
	}, &result)
	if err != nil {
		return 0, err
	}
	if result.Predicted == nil || *result.Predicted < 0 || *result.Predicted > 1 || result.Evaluated <= 0 || result.Truncated {
		return 0, fmt.Errorf("runtime did not complete bounded prefix preparation")
	}
	return result.Evaluated, nil
}

func (e *LlamaHTTPEngine) prefixJSON(ctx context.Context, route string, body, result any) error {
	encoded, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, e.baseURL+route, bytes.NewReader(encoded))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	response, err := e.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		// A runtime error may echo prompts. Keep it out of logs and API errors.
		return fmt.Errorf("runtime prefix preparation failed (HTTP %d)", response.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, (1<<20)+1))
	if err != nil {
		return err
	}
	if len(data) > 1<<20 || json.Unmarshal(data, result) != nil {
		return fmt.Errorf("invalid runtime prefix preparation response")
	}
	return nil
}
