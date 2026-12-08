//go:build !llama

package inference

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestPromptPrefixUsesActualProjectionWithoutUserTextOrGeneration(t *testing.T) {
	t.Run("work", func(t *testing.T) { checkPreparedPromptPrefix(t, false) })
	t.Run("foreground-routing", func(t *testing.T) { checkPreparedPromptPrefix(t, true) })
}

func checkPreparedPromptPrefix(t *testing.T, routing bool) {
	t.Helper()
	parallel := false
	request := &api.ChatCompletionRequest{Model: "Qwen3.5-fixture", DisableThinking: true, SingleStepTools: true, ParallelToolCalls: &parallel, ToolChoice: "auto", Messages: []api.ChatMessage{{Role: "system", Content: "Preserve authority."}}, Tools: []api.Tool{{Type: "function", Function: api.FunctionDef{Name: "fixture", Parameters: map[string]any{"type": "object"}}}}}
	if routing {
		request.ConversationRouting = true
		request.Tools[0].Function.Name = "conversation_decide"
	}
	original, _ := json.Marshal(request)
	realRequest := *request
	realRequest.Messages = append(append([]api.ChatMessage(nil), request.Messages...), api.ChatMessage{Role: "user", Content: "An unseen question"})
	actualBody, err := marshalLlamaRequest(&realRequest, true)
	if err != nil {
		t.Fatal(err)
	}
	var actual map[string]any
	_ = json.Unmarshal(actualBody, &actual)
	var rendered string
	calls := 0
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		var body map[string]any
		if json.NewDecoder(r.Body).Decode(&body) != nil {
			t.Error("invalid payload")
		}
		switch r.URL.Path {
		case "/apply-template":
			if body["add_generation_prompt"] != false || !reflect.DeepEqual(body["chat_template_kwargs"], actual["chat_template_kwargs"]) {
				t.Error("template policy differs")
			}
			messages := body["messages"].([]any)
			if !reflect.DeepEqual(messages[0], actual["messages"].([]any)[0]) {
				t.Error("prefix differs from real foreground request")
			}
			boundary := messages[1].(map[string]any)["content"].(string)
			rendered = "<system>" + messages[0].(map[string]any)["content"].(string) + "</system><user>"
			_ = json.NewEncoder(w).Encode(map[string]any{"prompt": rendered + boundary + "</user>"})
		case "/completion":
			if body["prompt"] != rendered || strings.Contains(body["prompt"].(string), "OFFGRID_PREFIX_BOUNDARY") || body["n_predict"] != float64(1) || body["cache_prompt"] != true || body["stream"] != false {
				t.Error("not bounded prefix evaluation", body)
			}
			_, _ = w.Write([]byte(`{"content":"discarded","tokens_evaluated":550,"tokens_predicted":1,"truncated":false}`))
		default:
			t.Error("unexpected inference route", r.URL.Path)
		}
	}))
	defer backend.Close()
	count, err := NewLlamaHTTPEngine(backend.URL).PreparePromptPrefix(context.Background(), request)
	if err != nil || count != 550 || calls != 2 {
		t.Fatal(count, calls, err)
	}
	after, _ := json.Marshal(request)
	if string(original) != string(after) {
		t.Fatal("request mutated")
	}
}

func TestPromptPrefixRejectsRuntimeFailureInsteadOfClaimingReady(t *testing.T) {
	for _, response := range []string{
		`{}`, `{"tokens_evaluated":20,"tokens_predicted":2,"content":"invented"}`,
		`{"tokens_evaluated":20,"tokens_predicted":0,"truncated":true}`, `{"tokens_evaluated":0,"tokens_predicted":0}`, `malformed`,
	} {
		t.Run(response, func(t *testing.T) {
			backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/apply-template" {
					var body struct {
						Messages []api.ChatMessage `json:"messages"`
					}
					_ = json.NewDecoder(r.Body).Decode(&body)
					_ = json.NewEncoder(w).Encode(map[string]string{"prompt": "prefix\n" + body.Messages[len(body.Messages)-1].StringContent()})
				} else {
					_, _ = w.Write([]byte(response))
				}
			}))
			defer backend.Close()
			_, err := NewLlamaHTTPEngine(backend.URL).PreparePromptPrefix(context.Background(), &api.ChatCompletionRequest{Messages: []api.ChatMessage{{Role: "system", Content: "instructions"}}})
			if err == nil {
				t.Fatal("unverified preparation accepted")
			}
		})
	}
}

func TestPromptPrefixCancellationAndPrivateRuntimeErrors(t *testing.T) {
	request := &api.ChatCompletionRequest{Messages: []api.ChatMessage{{Role: "system", Content: "instructions"}}}
	calls := 0
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		http.Error(w, "private-prompt-must-not-escape", http.StatusInternalServerError)
	}))
	defer backend.Close()
	engine := NewLlamaHTTPEngine(backend.URL)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := engine.PreparePromptPrefix(ctx, request); err == nil {
		t.Fatal("cancelled request succeeded")
	}
	if calls != 0 {
		t.Fatal("cancelled prefix sent")
	}
	if _, err := engine.PreparePromptPrefix(context.Background(), request); err == nil || strings.Contains(err.Error(), "private-prompt") {
		t.Fatal("private error exposed", err)
	}
	if calls != 1 {
		t.Fatal("failed request replayed", calls)
	}
	request.Messages[0].Role = "user"
	if _, err := engine.PreparePromptPrefix(context.Background(), request); err == nil || calls != 1 {
		t.Fatal("user input accepted for warmup")
	}
}

func TestPromptPrefixRequiresUniqueTemplateBoundary(t *testing.T) {
	for _, duplicate := range []bool{false, true} {
		t.Run(map[bool]string{false: "missing", true: "duplicate"}[duplicate], func(t *testing.T) {
			backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/apply-template" {
					t.Error("unsafe prefix entered inference")
				}
				var body struct {
					Messages []api.ChatMessage `json:"messages"`
				}
				_ = json.NewDecoder(r.Body).Decode(&body)
				prompt := "template changed the boundary"
				if duplicate {
					prompt = strings.Repeat(body.Messages[len(body.Messages)-1].StringContent(), 2)
				}
				_ = json.NewEncoder(w).Encode(map[string]string{"prompt": prompt})
			}))
			defer backend.Close()
			if _, err := NewLlamaHTTPEngine(backend.URL).PreparePromptPrefix(context.Background(), &api.ChatCompletionRequest{Messages: []api.ChatMessage{{Role: "system", Content: "instructions"}}}); err == nil {
				t.Fatal("ambiguous boundary accepted")
			}
		})
	}
}

func TestPromptPrefixCancelsInFlightEvaluation(t *testing.T) {
	started, stopped := make(chan struct{}), make(chan struct{})
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/apply-template" {
			var body struct {
				Messages []api.ChatMessage `json:"messages"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			_ = json.NewEncoder(w).Encode(map[string]string{"prompt": "prefix\n" + body.Messages[len(body.Messages)-1].StringContent()})
			return
		}
		// Consume the request before observing its connection's cancellation.
		var body any
		_ = json.NewDecoder(r.Body).Decode(&body)
		close(started)
		<-r.Context().Done()
		close(stopped)
	}))
	defer backend.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	result := make(chan error, 1)
	go func() {
		_, err := NewLlamaHTTPEngine(backend.URL).PreparePromptPrefix(ctx, &api.ChatCompletionRequest{Messages: []api.ChatMessage{{Role: "system", Content: "instructions"}}})
		result <- err
	}()
	<-started
	cancel()
	if err := <-result; err == nil {
		t.Fatal("cancelled evaluation reported success")
	}
	<-stopped
}
