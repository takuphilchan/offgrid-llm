package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/inference"
	"github.com/takuphilchan/offgrid-llm/internal/sessions"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func nativeAgentFixture(t *testing.T) (*Server, *nativeChatRuntimeFixture) {
	t.Helper()
	s := profileFixture(t)
	descriptor := inference.ProviderDescriptor{ProtocolRevision: inference.ProviderProtocolRevision, Provider: inference.ProviderTransformers, RunnerRevision: "fixture", AdapterRevision: "fixture", ModelDigest: "sha256:fixture", Format: inference.FormatSafetensors, Backend: "cpu", ContextLength: 8192, Capabilities: []inference.ProviderCapability{inference.CapabilityText, inference.CapabilityStreaming}}
	registry := inference.NewProviderRegistry()
	runtime := &nativeChatRuntimeFixture{descriptor: descriptor}
	if err := registry.Register(inference.ProviderTransformers, func(context.Context, inference.ProviderDescriptor) (inference.ProviderRuntime, error) {
		return runtime, nil
	}); err != nil {
		t.Fatal(err)
	}
	var err error
	s.providerScheduler, err = inference.NewProviderScheduler(registry, 1)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.providerScheduler.Close() })
	s.nativeChatSelector = nativeChatSelectorFixture{descriptor: descriptor}
	s.agentRunner = agents.NewRunner(s.agentManager, &browserRunTools{RunTools: s.toolRegistry, server: s}, s.callAgentModel)
	s.agentRunner.StreamCaller = s.streamAgentModel
	return s, runtime
}

func TestQualifiedNativeTextProfileRunsInCanonicalJobWithoutTools(t *testing.T) {
	s, runtime := nativeAgentFixture(t)
	settings := agents.ProfileSettings{Name: "Text only", Model: "test@revision", MaxIterations: 3}
	w := profileHTTP(s, http.MethodPost, "/api/v2/agent-profiles", map[string]any{"settings": settings})
	if w.Code != http.StatusCreated {
		t.Fatal(w.Code, w.Body.String())
	}
	var profile agents.AgentProfile
	if err := json.Unmarshal(w.Body.Bytes(), &profile); err != nil {
		t.Fatal(err)
	}
	payload := fmt.Sprintf(`{"prompt":"hello","request_id":"native-text-task-001","profile_id":%q,"profile_revision":1}`, profile.ID)
	accepted := httptest.NewRecorder()
	s.handleJobSubmit(accepted, httptest.NewRequest(http.MethodPost, "/api/v2/jobs", strings.NewReader(payload)))
	if accepted.Code != http.StatusAccepted {
		t.Fatal(accepted.Code, accepted.Body.String())
	}
	var submitted struct {
		ID string `json:"task_id"`
	}
	if err := json.Unmarshal(accepted.Body.Bytes(), &submitted); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(5 * time.Second)
	var task *agents.Task
	for time.Now().Before(deadline) {
		task, _ = s.agentManager.GetTask(submitted.ID)
		if task != nil && (task.Status == agents.TaskCompleted || task.Status == agents.TaskFailed) {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if task == nil || task.Status != agents.TaskCompleted || task.Result != "fixture answer" || !task.Config.TextOnlyInference || task.Config.ContextWindow != 8192 || runtime.called != 1 {
		t.Fatalf("qualified native text job did not finish safely: task=%+v runtime calls=%d", task, runtime.called)
	}
	if len(task.Steps) != 0 {
		t.Fatalf("text-only model caused tool activity: %+v", task.Steps)
	}
}

func TestNativeTextJobRejectsToolsAndNeverFallsBackToLlama(t *testing.T) {
	s, runtime := nativeAgentFixture(t)
	d, _ := s.toolRegistry.Capability("calculator")
	settings := agents.ProfileSettings{Name: "Needs tools", Model: "test@revision", MaxIterations: 3, Tools: []agents.ProfileToolReference{{Provider: d.Source, Tool: d.Name, SchemaRevision: d.Revision, Location: d.Location}}}
	w := profileHTTP(s, http.MethodPost, "/api/v2/agent-profiles", map[string]any{"settings": settings})
	if w.Code != http.StatusUnprocessableEntity || !strings.Contains(w.Body.String(), "native_tools_unqualified") || runtime.called != 0 {
		t.Fatal("tool-enabled native profile was admitted", w.Code, w.Body.String())
	}
	textOnly := agents.DefaultAgentConfig()
	textOnly.TaskFirst, textOnly.TextOnlyInference = true, true
	textOnly.MaxIterations = 3
	task := &agents.Task{Model: settings.Model, Config: textOnly}
	if _, err := s.callNativeTextAgent(context.Background(), task, []api.ChatMessage{{Role: "user", Content: "hello"}}, []api.Tool{{Type: "function", Function: api.FunctionDef{Name: "calculator"}}}, nil); err == nil || runtime.called != 0 {
		t.Fatal("tool catalog reached an unqualified native worker")
	}
	s.nativeChatSelector = nativeChatSelectorFixture{err: errors.New("stale qualification")}
	if _, err := s.callNativeTextAgent(context.Background(), task, []api.ChatMessage{{Role: "user", Content: "hello"}}, nil, nil); err == nil || runtime.called != 0 {
		t.Fatal("stale native model silently fell back or generated")
	}
}

func TestQualifiedProviderOwnsExtendedAgentWindow(t *testing.T) {
	s, runtime := nativeAgentFixture(t)
	runtime.descriptor.ContextLength = 32768
	s.nativeChatSelector = nativeChatSelectorFixture{descriptor: runtime.descriptor}
	s.config.MaxContextSize, s.config.ChatContextSize = 4096, 2048
	messages := []api.ChatMessage{{Role: "user", Content: "Explain the materials."}}
	for _, entry := range []struct {
		profile        string
		window, output int
	}{
		{"extended", 32768, 4096}, {"interactive", 2048, 512}, {"", 32768, 4096},
	} {
		w := httptest.NewRecorder()
		req := jobSubmitRequest{Model: "test@revision", Prompt: "Explain the materials.", ResponseProfile: entry.profile, ResponseTokens: 4096}
		got, ok := s.resolveJobConfig(w, httptest.NewRequest(http.MethodPost, "/api/v2/jobs", nil), &req)
		if !ok || !got.TextOnlyInference || got.ContextWindow != entry.window || got.MaxTokens != entry.output || got.MaxIterations != 30 {
			t.Fatalf("%q: context=%d output=%d steps=%d status=%d", entry.profile, got.ContextWindow, got.MaxTokens, got.MaxIterations, w.Code)
		}
		_, err := s.callAgentModel(context.Background(), &agents.Task{Model: req.Model, Config: got}, messages, nil)
		if err != nil || runtime.lastRequest.ContextLength != entry.window || runtime.lastRequest.MaxOutputTokens != entry.output {
			t.Fatalf("%q provider received context=%d output=%d: %v", entry.profile, runtime.lastRequest.ContextLength, runtime.lastRequest.MaxOutputTokens, err)
		}
	}
	request := &api.ChatCompletionRequest{Model: "test@revision", Messages: messages}
	for _, entry := range []struct {
		profile string
		window  int
	}{{"extended", 32768}, {"interactive", 2048}} {
		result, err := s.streamSessionChat(context.Background(), request, entry.profile, func(ChatStreamEvent) error { return nil })
		if err != nil || result.Metrics.ContextWindow != entry.window || runtime.lastRequest.ContextLength != entry.window {
			t.Fatalf("%q session reported %d, provider used %d: %v", entry.profile, result.Metrics.ContextWindow, runtime.lastRequest.ContextLength, err)
		}
	}
	request.InteractiveContext = true
	if _, err := s.completeChat(context.Background(), request); err != nil || runtime.lastRequest.ContextLength != 2048 {
		t.Fatalf("interactive completion used context %d: %v", runtime.lastRequest.ContextLength, err)
	}
}

func TestExtendedNativeSessionUsesProviderWindowForSources(t *testing.T) {
	s, runtime := nativeAgentFixture(t)
	runtime.descriptor.ContextLength = 32768
	s.nativeChatSelector = nativeChatSelectorFixture{descriptor: runtime.descriptor}
	s.config.MaxContextSize, s.config.ChatContextSize = 4096, 2048
	turn := &sessions.Turn{Prompt: "Which part did we order?", MaxTokens: 4096}
	sources := []sessions.AttachmentText{{Attachment: sessions.Attachment{ID: "sheet", Name: "parts.txt"}, Text: "The workshop order includes part WX-714."}}
	ctx := withChatSources(context.Background(), sources, turn)
	request := &api.ChatCompletionRequest{Model: "test@revision", Messages: []api.ChatMessage{{Role: "user", Content: turn.Prompt}}, MaxTokens: &turn.MaxTokens}
	emit := func(ChatStreamEvent) error { return nil }
	if _, err := s.streamSessionChat(ctx, request, "interactive", emit); err == nil || runtime.called != 0 {
		t.Fatal("source admission exceeded the chosen interactive window", err)
	}
	result, err := s.streamSessionChat(ctx, request, "extended", emit)
	if err != nil || result.Metrics.ContextWindow != 32768 || runtime.called != 1 || !strings.Contains(string(runtime.lastRequest.Prompt), "WX-714") {
		t.Fatalf("extended source did not reach provider: context=%d calls=%d err=%v", result.Metrics.ContextWindow, runtime.called, err)
	}
}

func TestNativeTextChildProfileIsNotAdvertisedBeforeDelegationQualification(t *testing.T) {
	s, _ := nativeAgentFixture(t)
	child := profileHTTP(s, http.MethodPost, "/api/v2/agent-profiles", map[string]any{"settings": agents.ProfileSettings{Name: "Native reader", Model: "test@revision", MaxIterations: 3}})
	if child.Code != http.StatusCreated {
		t.Fatal(child.Code, child.Body.String())
	}
	var profile agents.AgentProfile
	if err := json.Unmarshal(child.Body.Bytes(), &profile); err != nil {
		t.Fatal(err)
	}
	parent := profileHTTP(s, http.MethodPost, "/api/v2/agent-profiles", map[string]any{"settings": agents.ProfileSettings{Name: "Parent", Model: "model", MaxIterations: 6, Delegates: []string{profile.ID}}})
	if parent.Code != http.StatusUnprocessableEntity || !strings.Contains(parent.Body.String(), "delegate_unavailable") {
		t.Fatal("unqualified native child reached profile admission", parent.Code, parent.Body.String())
	}
}
