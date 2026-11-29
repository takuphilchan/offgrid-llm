package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestInferencePreparationUsesChatAdmissionWithoutGeneration(t *testing.T) {
	s := newTestServer(t)
	if err := os.WriteFile(filepath.Join(s.config.ModelsDir, "prepare.gguf"), []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := s.registry.ScanModels(); err != nil {
		t.Fatal(err)
	}
	model := s.registry.ListModels()[0].ID
	p := &retryDetectLlamaProcess{}
	s.llamaProcess = p
	s.engine = &beforeOutputFailureEngine{}
	body, _ := json.Marshal(map[string]string{"model": model})
	for range 2 {
		w := httptest.NewRecorder()
		s.handleInferencePrepare(w, httptest.NewRequest("POST", "/v1/inference/prepare", strings.NewReader(string(body))))
		if w.Code != 200 || !strings.Contains(w.Body.String(), `"prepared":true`) {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	if p.activations != 1 || s.engine.(*beforeOutputFailureEngine).calls != 0 {
		t.Fatal("preparation generated text or reloaded a healthy resident", p.activations)
	}
	for _, bad := range []string{`{}`, `{"model":"missing"}`, `{"model":"endpoint:remote@v1"}`, `{"model":"prepare","messages":[]}`, string(body) + string(body)} {
		w := httptest.NewRecorder()
		s.handleInferencePrepare(w, httptest.NewRequest("POST", "/v1/inference/prepare", strings.NewReader(bad)))
		if w.Code < 400 {
			t.Fatal("invalid preparation accepted", bad)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	cancelled := httptest.NewRecorder()
	s.handleInferencePrepare(cancelled, httptest.NewRequest("POST", "/v1/inference/prepare", strings.NewReader(string(body))).WithContext(ctx))
	if cancelled.Code != 499 || p.activations != 1 {
		t.Fatal("cancelled preparation was replayed", cancelled.Code, p.activations)
	}
	s.config.RequireAuth = true
	w := httptest.NewRecorder()
	s.handleInferencePrepare(w, httptest.NewRequest("POST", "/v1/inference/prepare", strings.NewReader(string(body))))
	if w.Code != http.StatusUnauthorized || p.activations != 1 {
		t.Fatal("preparation bypassed authorization", w.Code)
	}
}

type prefixPreparationEngine struct {
	beforeOutputFailureEngine
	prefixes []*api.ChatCompletionRequest
	fail     bool
}

func TestPreparationUsesSelectedChatContext(t *testing.T) {
	s := newTestServer(t)
	// Exercise configured profile limits independently of the test host's free RAM.
	s.config.AdaptiveContext = false
	s.config.MaxContextSize = 8192
	s.config.ChatContextSize = 4096
	if err := os.WriteFile(filepath.Join(s.config.ModelsDir, "context.gguf"), []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := s.registry.ScanModels(); err != nil {
		t.Fatal(err)
	}
	s.llamaProcess = &llamaLifecycleFixture{}
	s.engine = &beforeOutputFailureEngine{}
	for _, tc := range []struct {
		profile string
		window  int
	}{{"", 4096}, {"interactive", 4096}, {"extended", 8192}} {
		body, _ := json.Marshal(map[string]string{"model": s.registry.ListModels()[0].ID, "response_profile": tc.profile})
		w := httptest.NewRecorder()
		s.handleInferencePrepare(w, httptest.NewRequest("POST", "/v1/inference/prepare", strings.NewReader(string(body))))
		var result struct {
			Window int `json:"context_window"`
		}
		if w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Window != tc.window {
			t.Fatalf("profile %q expected %d: %d %s", tc.profile, tc.window, w.Code, w.Body.String())
		}
	}
}

func (e *prefixPreparationEngine) PreparePromptPrefix(ctx context.Context, request *api.ChatCompletionRequest) (int, error) {
	e.prefixes = append(e.prefixes, request)
	if e.fail {
		return 0, errors.New("prefix fixture failure")
	}
	return 580, ctx.Err()
}

func TestInferencePreparationWaitsForPrefixAndPropagatesFailure(t *testing.T) {
	s := newTestServer(t)
	if err := os.WriteFile(filepath.Join(s.config.ModelsDir, "prepare.gguf"), []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := s.registry.ScanModels(); err != nil {
		t.Fatal(err)
	}
	model := s.registry.ListModels()[0].ID
	process := &llamaLifecycleFixture{}
	s.llamaProcess = process
	engine := &prefixPreparationEngine{}
	s.engine = engine
	body, _ := json.Marshal(map[string]string{"model": model})
	invoke := func() *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		s.handleInferencePrepare(w, httptest.NewRequest("POST", "/v1/inference/prepare", strings.NewReader(string(body))))
		return w
	}
	w := invoke()
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"prefix_prepared":true`) || !strings.Contains(w.Body.String(), `"prefix_tokens":580`) || engine.calls != 0 || len(engine.prefixes) != 1 {
		t.Fatal(w.Code, w.Body.String())
	}
	prefix := engine.prefixes[0]
	if len(prefix.Messages) != 1 || prefix.Messages[0].Role != "system" || !prefix.DisableThinking || !prefix.SingleStepTools || prefix.Model != model {
		t.Fatal("prefix did not use foreground policy")
	}
	if len(prefix.Tools) != 2 || prefix.Tools[0].Function.Name != "task_find_tools" || prefix.Tools[1].Function.Name != "conversation_decide" {
		t.Fatal("unexpected foreground schemas")
	}
	for range 3 {
		if w = invoke(); w.Code != 200 || len(engine.prefixes) != 1 || len(process.calls) != 1 {
			t.Fatal("healthy navigation repeated loading or prefix work", w.Code, len(engine.prefixes), process.calls)
		}
	}
	// A restarted worker can keep its model ID and port; its generation must
	// invalidate the receipt, and a failed prefill must never become cached.
	process.generation++
	engine.fail = true
	if w = invoke(); w.Code != 503 || strings.Contains(w.Body.String(), `"prepared":true`) {
		t.Fatal("failed prefix reported ready", w.Code, w.Body.String())
	}
	engine.fail = false
	if w = invoke(); w.Code != 200 || len(engine.prefixes) != 3 {
		t.Fatal("failed prefix was cached instead of retried", w.Code, len(engine.prefixes))
	}
	if w = invoke(); w.Code != 200 || len(engine.prefixes) != 3 {
		t.Fatal("successful retry was not reused", w.Code, len(engine.prefixes))
	}
	s.config.RequireAuth = true
	if w = invoke(); w.Code != 401 || len(engine.prefixes) != 3 {
		t.Fatal("prefix bypassed authorization")
	}
}

func TestPrepareProfilePrefixUsesAccessibleRevisionWithoutCreatingWork(t *testing.T) {
	f := newConversationFixture(t)
	type firstCall struct {
		messages []api.ChatMessage
		tools    []api.Tool
	}
	actual := make(chan firstCall, 1)
	runner := agents.NewRunner(f.s.agentManager, &browserRunTools{RunTools: f.s.toolRegistry, server: f.s}, func(_ context.Context, _ *agents.Task, messages []api.ChatMessage, tools []api.Tool) (*api.ChatCompletionResponse, error) {
		actual <- firstCall{messages, tools}
		return &api.ChatCompletionResponse{Choices: []api.ChatCompletionChoice{{FinishReason: "stop", Message: api.ChatMessage{Role: "assistant", Content: "Hello."}}}}, nil
	})
	runner.Observer = f.s.projectConversationTask
	f.s.agentRunner = runner
	t.Cleanup(func() { _ = runner.Shutdown(context.Background()) })
	engine := &prefixPreparationEngine{}
	f.s.engine = engine
	f.s.llamaProcess = &llamaLifecycleFixture{}
	prepare := func(agent any) *httptest.ResponseRecorder {
		body, err := json.Marshal(map[string]any{"model": "model", "agent": agent})
		if err != nil {
			t.Fatal(err)
		}
		w := httptest.NewRecorder()
		f.s.handleInferencePrepare(w, httptest.NewRequest("POST", "/v1/inference/prepare", strings.NewReader(string(body))))
		return w
	}
	if w := prepare(map[string]any{"id": f.request.Agent.ID, "revision": 100}); w.Code == 200 || len(engine.prefixes) != 0 {
		t.Fatal("unknown revision reached inference", w.Code)
	}
	foreign, err := f.s.agentManager.SaveProfile(f.s.workspaceID, "another-actor", "", 0, agents.ProfileSettings{Name: "Private", Model: "model", Instructions: "Another actor's instructions.", MaxIterations: 8})
	if err != nil {
		t.Fatal(err)
	}
	if w := prepare(map[string]any{"id": foreign.ID, "revision": foreign.Revision}); w.Code == 200 || len(engine.prefixes) != 0 {
		t.Fatal("another actor's profile reached inference", w.Code)
	}
	if w := prepare(f.request.Agent); w.Code != 200 || len(engine.prefixes) != 1 {
		t.Fatal(w.Code, w.Body.String())
	}
	prefix := engine.prefixes[0]
	if len(prefix.Messages) < 2 || !strings.Contains(prefix.Messages[0].StringContent(), "Be concise.") || prefix.DisableThinking {
		t.Fatal("preparation did not use the selected agent's own template and policy")
	}
	for _, message := range prefix.Messages {
		if message.Role != "system" {
			t.Fatal("profile preparation included a non-system message")
		}
	}
	if len(f.s.agentManager.ListTasks()) != 0 || f.calls.Load() != 0 {
		t.Fatal("preparation created or executed a job")
	}
	if w := f.submit(f.request); w.Code != http.StatusAccepted {
		t.Fatal(w.Code, w.Body.String())
	}
	f.waitComplete(t)
	select {
	case first := <-actual:
		if len(first.messages) != len(prefix.Messages)+1 || first.messages[len(first.messages)-1].StringContent() != f.request.Content ||
			!reflect.DeepEqual(prefix.Messages, first.messages[:len(prefix.Messages)]) || !reflect.DeepEqual(prefix.Tools, first.tools) {
			t.Fatal("prepared system messages or tool schemas differed from the first submitted turn")
		}
	default:
		t.Fatal("submitted turn did not reach the runner")
	}
}
