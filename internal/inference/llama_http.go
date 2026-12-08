//go:build !llama
// +build !llama

package inference

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/jsonwire"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

// LlamaHTTPEngine proxies requests to llama.cpp HTTP server
// This is the modern, recommended approach - no CGO complexity!
type LlamaHTTPEngine struct {
	baseURL    string
	httpClient *http.Client
	loaded     bool
	modelPath  string
}

// NewLlamaHTTPEngine creates an engine that proxies to llama.cpp server
func NewLlamaHTTPEngine(llamaServerURL string) *LlamaHTTPEngine {
	if llamaServerURL == "" {
		llamaServerURL = "http://127.0.0.1:42382"
	}

	return &LlamaHTTPEngine{
		baseURL: llamaServerURL,
		httpClient: &http.Client{
			Timeout: 15 * time.Minute, // Increased for slow model loading on low-end systems
			Transport: &http.Transport{
				Proxy: func(req *http.Request) (*url.URL, error) {
					return nil, nil // Explicitly bypass all proxies for localhost
				},
			},
		},
		loaded: true, // llama-server handles model loading
	}
}

// Load is a no-op since llama-server manages the model
func (e *LlamaHTTPEngine) Load(ctx context.Context, modelPath string, opts LoadOptions) error {
	e.modelPath = modelPath

	// The model cache waits for llama-server readiness before this connection.
	// Generation failures remain visible to the caller; an uncertain request is
	// never replayed here or by the HTTP streaming handler.
	e.loaded = true
	return nil
}

// SetPort updates the llama-server port for this engine
func (e *LlamaHTTPEngine) SetPort(port int) {
	e.baseURL = fmt.Sprintf("http://127.0.0.1:%d", port)
}

// Unload is a no-op
func (e *LlamaHTTPEngine) Unload() error {
	e.loaded = false
	return nil
}

// ChatCompletion performs a chat completion via llama-server
func (e *LlamaHTTPEngine) ChatCompletion(ctx context.Context, req *api.ChatCompletionRequest) (*api.ChatCompletionResponse, error) {
	if !e.loaded {
		return nil, fmt.Errorf("no model loaded")
	}

	// Forward request to llama-server
	// Ensure we don't pass the model name to llama-server, as it might confuse it
	// llama-server only serves one model at a time
	reqCopy := *req
	reqCopy.Model = "" // Clear model name for the backend request

	// Let the model's verified chat template define termination. Preserve explicit caller stops.

	// Log the backend URL for debugging model switching
	fmt.Printf("Sending request to backend: %s (Model: %s)\n", e.baseURL, req.Model)

	reqBody, err := marshalLlamaRequest(&reqCopy, requiresSingleSystem(req.Model, e.modelPath))
	if err != nil {
		return nil, fmt.Errorf("failed to marshal request: %w", err)
	}

	// Simple retry logic for 503 (slots busy) with exponential backoff
	maxRetries := 15
	if boundedDocumentGeneration(ctx) {
		maxRetries = 0
	}
	for attempt := 0; attempt <= maxRetries; attempt++ {
		// Check if context was cancelled before making request
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		default:
		}

		httpReq, err := http.NewRequestWithContext(ctx, "POST", e.baseURL+"/v1/chat/completions", bytes.NewReader(reqBody))
		if err != nil {
			return nil, fmt.Errorf("failed to create request: %w", err)
		}
		httpReq.Header.Set("Content-Type", "application/json")

		resp, err := e.httpClient.Do(httpReq)
		if err != nil {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			return nil, fmt.Errorf("request to llama-server failed: %w", err)
		}

		// Check for 503 (slots busy - wait and retry with exponential backoff)
		if resp.StatusCode == http.StatusServiceUnavailable {
			resp.Body.Close()
			if attempt < maxRetries {
				if attempt == 0 {
					fmt.Printf("Waiting for inference slot...\n")
				}
				// Exponential backoff: 500ms, 1s, 2s, capped at 3s
				waitTime := time.Duration(500<<attempt) * time.Millisecond
				if waitTime > 3*time.Second {
					waitTime = 3 * time.Second
				}
				select {
				case <-ctx.Done():
					return nil, ctx.Err()
				case <-time.After(waitTime):
				}
				continue
			}
			return nil, fmt.Errorf("all inference slots busy, please try again")
		}

		if resp.StatusCode != http.StatusOK {
			var errorReader io.Reader = resp.Body
			if boundedDocumentGeneration(ctx) {
				errorReader = io.LimitReader(resp.Body, 64<<10)
			}
			body, _ := io.ReadAll(errorReader)
			resp.Body.Close()
			if len(req.Tools) > 0 && resp.StatusCode == http.StatusInternalServerError {
				if rejection := singleStepRuntimeRejection(body); rejection != nil {
					return nil, rejection
				}
			}
			return nil, classifyLlamaServerError(resp.StatusCode, body)
		}

		defer resp.Body.Close()
		var chatResp api.ChatCompletionResponse
		var reader io.Reader = resp.Body
		if len(req.Tools) > 0 || boundedDocumentGeneration(ctx) {
			body, err := io.ReadAll(io.LimitReader(reader, (4<<20)+1))
			if err != nil || len(body) > 4<<20 || jsonwire.Validate(body) != nil {
				return nil, fmt.Errorf("ambiguous, malformed or oversized tool response")
			}
			reader = bytes.NewReader(body)
		}
		if err := json.NewDecoder(reader).Decode(&chatResp); err != nil {
			return nil, fmt.Errorf("failed to decode response: %w", err)
		}

		if singleStepRequest(req) {
			if len(chatResp.Choices) != 1 {
				return nil, fmt.Errorf("unexpected sequential model choices")
			}
			if err := decodeSingleStep(req, &chatResp.Choices[0]); err != nil {
				return nil, err
			}
		}
		if len(req.Tools) > 0 {
			if err := ValidateToolDecision(req, &chatResp); err != nil {
				return nil, err
			}
		}
		return &chatResp, nil
	}

	return nil, fmt.Errorf("unexpected: exceeded max retries")
}

// ChatCompletionStream performs a streaming chat completion
func (e *LlamaHTTPEngine) ChatCompletionStream(ctx context.Context, req *api.ChatCompletionRequest, callback TokenCallback) error {
	return e.ChatCompletionStreamRaw(ctx, req, func(data json.RawMessage) error {
		var chunk api.ChatCompletionChunk
		if err := json.Unmarshal(data, &chunk); err != nil {
			return nil
		}
		for _, choice := range chunk.Choices {
			if content, ok := choice.Delta.Content.(string); ok && content != "" {
				if err := callback(content); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

// ChatCompletionStreamRaw forwards complete JSON chunks from llama-server so
// callers retain tool-call deltas and other structured streaming fields.
func (e *LlamaHTTPEngine) ChatCompletionStreamRaw(ctx context.Context, req *api.ChatCompletionRequest, callback ChatCompletionStreamCallback) error {
	if !e.loaded {
		return fmt.Errorf("no model loaded")
	}

	// Enable streaming in request
	reqCopy := *req
	reqCopy.Stream = true
	reqCopy.Model = "" // Clear model name for the backend request

	// Let the model's verified chat template define termination. Preserve explicit caller stops.

	// Log the backend URL for debugging model switching
	fmt.Printf("Sending stream request to backend: %s (Model: %s)\n", e.baseURL, req.Model)

	reqBody, err := marshalLlamaRequest(&reqCopy, requiresSingleSystem(req.Model, e.modelPath))
	if err != nil {
		return fmt.Errorf("failed to marshal request: %w", err)
	}

	// Retry logic for 503 (slots busy) with exponential backoff
	// Model should already be loaded by the time we get here
	// Just wait for a slot to become available
	maxRetries := 15
	for attempt := 0; attempt <= maxRetries; attempt++ {
		// Check if context was cancelled before making request
		select {
		case <-ctx.Done():
			return ctx.Err()
		default:
		}

		httpReq, err := http.NewRequestWithContext(ctx, "POST", e.baseURL+"/v1/chat/completions", bytes.NewReader(reqBody))
		if err != nil {
			return fmt.Errorf("failed to create request: %w", err)
		}
		httpReq.Header.Set("Content-Type", "application/json")
		httpReq.Header.Set("Accept", "text/event-stream")

		resp, err := e.httpClient.Do(httpReq)
		if err != nil {
			// Cancellation is not a successful generation.
			if ctx.Err() != nil {
				return ctx.Err()
			}
			return fmt.Errorf("request to llama-server failed: %w", err)
		}

		// Check for 503 (slots busy - wait and retry with exponential backoff)
		if resp.StatusCode == http.StatusServiceUnavailable {
			resp.Body.Close()
			if attempt < maxRetries {
				if attempt == 0 {
					fmt.Printf("Waiting for inference slot...\n")
				}
				// Exponential backoff: 500ms, 1s, 2s, capped at 3s
				waitTime := time.Duration(500<<attempt) * time.Millisecond
				if waitTime > 3*time.Second {
					waitTime = 3 * time.Second
				}
				select {
				case <-ctx.Done():
					return ctx.Err()
				case <-time.After(waitTime):
				}
				continue
			}
			return fmt.Errorf("all inference slots busy, please try again")
		}

		if resp.StatusCode != http.StatusOK {
			body, _ := io.ReadAll(resp.Body)
			resp.Body.Close()
			if len(req.Tools) > 0 && resp.StatusCode == http.StatusInternalServerError {
				if rejection := singleStepRuntimeRejection(body); rejection != nil {
					return rejection
				}
			}
			return classifyLlamaServerError(resp.StatusCode, body)
		}

		defer resp.Body.Close()

		// Read SSE stream. Tool schemas and tool-call argument fragments can
		// exceed Scanner's 64 KiB default token size.
		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)
		completed := false
		sequential := singleStepStream{}
		preview := singleStepPreview{foreground: req.ConversationRouting}
		toolStarted := false
		native := nativeToolStream{}
		for scanner.Scan() {
			line := scanner.Text()

			if !strings.HasPrefix(line, "data: ") {
				continue
			}

			data := strings.TrimPrefix(line, "data: ")
			if data == "[DONE]" {
				completed = true
				break
			}

			if jsonwire.Validate([]byte(data)) != nil {
				return fmt.Errorf("invalid JSON in inference stream")
			}
			deliver := callback
			if singleStepRequest(req) {
				deliver = func(data json.RawMessage) error {
					if err := sequential.add(data); err != nil {
						return err
					}
					if err := observeToolDecision(sequential.text.String(), req.ConversationRouting, &toolStarted, toolDecisionActivity(ctx)); err != nil {
						return err
					}
					return preview.update(sequential.text.String(), decisionPreview(ctx))
				}
			} else if len(req.Tools) > 0 {
				deliver = func(data json.RawMessage) error { return native.add(data, callback) }
			}
			if err := deliver(json.RawMessage(append([]byte(nil), data...))); err != nil {
				return err
			}
		}

		if err := ctx.Err(); err != nil {
			return err
		}
		// A partial response must never masquerade as a completed turn.
		if err := scanner.Err(); err != nil {
			return fmt.Errorf("generation failed: %w (try reducing context size or using a smaller model)", err)
		}
		if !completed {
			return fmt.Errorf("inference stream interrupted: %w", io.ErrUnexpectedEOF)
		}
		if singleStepRequest(req) {
			return sequential.emit(req, callback)
		}
		if len(req.Tools) > 0 {
			return native.emit(req, callback)
		}

		return nil
	}

	return fmt.Errorf("unexpected: exceeded max retries")
}

// Completion performs a text completion
func (e *LlamaHTTPEngine) Completion(ctx context.Context, req *api.CompletionRequest) (*api.CompletionResponse, error) {
	if !e.loaded {
		return nil, fmt.Errorf("no model loaded")
	}

	reqBody, err := json.Marshal(req)
	if err != nil {
		return nil, fmt.Errorf("failed to marshal request: %w", err)
	}

	httpReq, err := http.NewRequestWithContext(ctx, "POST", e.baseURL+"/v1/completions", bytes.NewReader(reqBody))
	if err != nil {
		return nil, fmt.Errorf("failed to create request: %w", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := e.httpClient.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("request to llama-server failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		return nil, classifyLlamaServerError(resp.StatusCode, body)
	}

	var completionResp api.CompletionResponse
	if err := json.NewDecoder(resp.Body).Decode(&completionResp); err != nil {
		return nil, fmt.Errorf("failed to decode response: %w", err)
	}

	return &completionResp, nil
}

// IsLoaded returns whether the engine is connected to llama-server
func (e *LlamaHTTPEngine) IsLoaded() bool {
	return e.loaded
}

func classifyLlamaServerError(status int, body []byte) error {
	var backendErr struct {
		Error struct {
			Message string `json:"message"`
		} `json:"error"`
	}

	message := strings.TrimSpace(string(body))
	if err := json.Unmarshal(body, &backendErr); err == nil {
		if backendErr.Error.Message != "" {
			message = backendErr.Error.Message
		}
	}

	lower := strings.ToLower(message)
	if status == http.StatusBadRequest && strings.Contains(lower, "failed to parse grammar") {
		// Do not retain the raw grammar: it may contain private tool schemas.
		return &EngineError{Code: ErrCodeInvalidToolGrammar, Message: InvalidToolGrammarMessage}
	}
	if status == http.StatusBadRequest && (strings.Contains(lower, "exceed_context_size") || strings.Contains(lower, "exceeds the available context") || strings.Contains(lower, "context size") || strings.Contains(lower, "context window")) {
		return &EngineError{Code: "context_exceeded", Message: "This conversation exceeds the allocated context. Select Extended in Response settings if supported, or start a new conversation. History has not been removed.", Details: message}
	}
	if strings.Contains(lower, "mmproj") || strings.Contains(lower, "image input is not supported") {
		return &EngineError{
			Code:    ErrCodeMissingMmproj,
			Message: "Image input is not supported because the model's mmproj adapter is missing. Download the matching .mmproj file, place it next to the GGUF, and reload the model.",
			Details: message,
		}
	}

	if message == "" {
		message = string(body)
	}

	return fmt.Errorf("llama-server returned status %d: %s", status, message)
}

// GetModelInfo returns information about the model from llama-server
func (e *LlamaHTTPEngine) GetModelInfo() (*ModelInfo, error) {
	// llama-server doesn't expose detailed model info via API
	// Return basic info
	return &ModelInfo{
		VocabSize:   32000, // Typical for Llama models
		ContextSize: 2048,  // Default
		EmbedSize:   4096,
		NumLayers:   32,
		NumHeads:    32,
	}, nil
}
