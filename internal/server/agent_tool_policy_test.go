package server

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/inference"
	"github.com/takuphilchan/offgrid-llm/internal/models"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestAgentRequestAdapterPreservesOldJobsAndFailsClosed(t *testing.T) {
	s := profileFixture(t)
	task := &agents.Task{Model: "model", Config: agents.AgentConfig{TaskFirst: true, ContextWindow: 8192}}
	request := &api.ChatCompletionRequest{}
	if err := s.configureAgentRequest(context.Background(), request, task); err != nil || !request.SingleStepTools || request.ParallelToolCalls == nil || *request.ParallelToolCalls {
		t.Fatal("old adapter changed", err)
	}
	task.Config.ToolAdapter = &inference.AgentToolPin{Adapter: inference.NativeAgentToolAdapter, EvidenceID: "untrusted", FingerprintID: "untrusted"}
	if err := s.configureAgentRequest(context.Background(), request, task); err == nil {
		t.Fatal("unqualified native pin enabled")
	}
	if !request.SingleStepTools {
		t.Fatal("failure changed request adapter")
	}
}

func TestForegroundThinkingPolicyDoesNotChangeWorkRuns(t *testing.T) {
	s := profileFixture(t)
	task := &agents.Task{Model: "model", Config: agents.AgentConfig{TaskFirst: true, ContextWindow: 4096}}
	request := &api.ChatCompletionRequest{}
	if err := s.configureAgentRequest(context.Background(), request, task); err != nil || request.DisableThinking {
		t.Fatal("changed work policy", err)
	}
	task.ConversationTurn = &agents.ConversationTurnBinding{InputID: "fixture"}
	if err := s.configureAgentRequest(context.Background(), request, task); err != nil || !request.DisableThinking || !request.SingleStepTools {
		t.Fatal("foreground policy missing or weakened", err)
	}
}

func TestUndecidedForegroundRoutesOnlyWithOfferedControl(t *testing.T) {
	s := profileFixture(t)
	request := &api.ChatCompletionRequest{ToolChoice: "auto", Tools: []api.Tool{{Type: "function", Function: api.FunctionDef{Name: "conversation_decide"}}}}
	task := &agents.Task{Config: agents.AgentConfig{TaskFirst: true, TopP: new(float32)}, ConversationTurn: &agents.ConversationTurnBinding{}}
	check := func(want bool) {
		t.Helper()
		if err := s.configureAgentRequest(context.Background(), request, task); err != nil || request.ConversationRouting != want || request.TopP != task.Config.TopP || request.ToolChoice != "auto" {
			t.Fatal("incorrect foreground adapter, sampling or forced tool policy", want, request, err)
		}
	}
	check(true) // Also the policy used by foreground prefix preparation.
	task.ConversationTurn.Decision = &api.ConversationDecision{Kind: "new_work", ExpectedResult: "Verified requested file"}
	check(false)
	task.ConversationTurn = nil
	check(false)
	task.ConversationTurn = &agents.ConversationTurnBinding{}
	request.Tools = nil
	check(false)
}

func TestCompactDesktopThinkingPreservesOtherProfiles(t *testing.T) {
	base := agents.AgentConfig{TaskFirst: true, ContextWindow: 4096, ComputerDriver: "windows-uia", ComputerSession: "fixture", NativeActionContractVersion: agents.NativeActionContractVersion, NativeWorkflowVersion: agents.DocumentWorkflowEvidenceVersion}
	for _, tc := range []struct {
		name     string
		edit     func(*agents.AgentConfig)
		disabled bool
	}{
		{"compact default", func(c *agents.AgentConfig) {}, true},
		{"extended", func(c *agents.AgentConfig) { c.ConversationProfile = "extended" }, false},
		{"larger window", func(c *agents.AgentConfig) { c.ContextWindow = 32768 }, false},
		{"reasoning profile", func(c *agents.AgentConfig) { c.ReasoningStyle = "cot" }, false},
		{"qualified adapter", func(c *agents.AgentConfig) { c.ToolAdapter = &inference.AgentToolPin{} }, false},
		{"browser", func(c *agents.AgentConfig) { c.ComputerDriver = "browser" }, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			config := base
			tc.edit(&config)
			request := &api.ChatCompletionRequest{Model: "Qwen3.5-2B-Q4_K_M"}
			configureComputerRequest(request, &agents.Task{Config: config})
			if request.DisableThinking != tc.disabled {
				t.Fatal("unexpected reasoning policy", request.DisableThinking)
			}
		})
	}
}

func TestStarterDesktopAccessRequestUsesShortDecisionBeforeConsent(t *testing.T) {
	config := agents.AgentConfig{TaskFirst: true, ContextWindow: 4096, ComputerAccessOnDemand: true, RequestedComputerScope: "desktop"}
	request := &api.ChatCompletionRequest{Model: "Qwen3.5-4B-Q4_K_M", Tools: []api.Tool{{Type: "function", Function: api.FunctionDef{Name: computerAccessToolName}}}}
	for _, tc := range []struct {
		name   string
		adjust func(*agents.AgentConfig, *api.ChatCompletionRequest)
		short  bool
	}{
		{"desktop", func(*agents.AgentConfig, *api.ChatCompletionRequest) {}, true},
		{"unavailable", func(_ *agents.AgentConfig, r *api.ChatCompletionRequest) { r.Tools = nil }, false},
		{"scope absent", func(c *agents.AgentConfig, _ *api.ChatCompletionRequest) { c.RequestedComputerScope = "" }, false},
		{"larger model slot", func(c *agents.AgentConfig, _ *api.ChatCompletionRequest) { c.ContextWindow = 8192 }, false},
		{"reasoning requested", func(_ *agents.AgentConfig, r *api.ChatCompletionRequest) { r.ReasoningEffort = "high" }, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, r := config, *request
			tc.adjust(&c, &r)
			configureComputerRequest(&r, &agents.Task{Config: c})
			if r.DisableThinking != tc.short || !r.SingleStepTools {
				t.Fatal("unexpected starter decision configuration", r)
			}
		})
	}
}

func TestQualifiedAgentRequestKeepsToolsAndChecksCurrentEvidence(t *testing.T) {
	s := profileFixture(t)
	ctx := context.Background()
	f := models.CapabilityFingerprint{ModelSHA256: strings.Repeat("a", 64), TemplateSHA256: strings.Repeat("b", 64), Quantization: "fixture", RuntimeBuild: "fixture", Adapter: inference.NativeAgentToolAdapter, ContextWindow: 8192, Backend: "cpu", HardwareID: "fixture"}
	q := &models.WorkflowQualification{SuiteSHA256: strings.Repeat("c", 64), Platform: "fixture", ArtifactID: strings.Repeat("d", 64), Cases: 30, Repetitions: 3, Verified: 90}
	f.RuntimeSHA256, f.RuntimeConfigSHA256 = strings.Repeat("e", 64), strings.Repeat("f", 64)
	store := models.NewCapabilityEvidenceStore(t.TempDir())
	if _, err := store.Record(ctx, models.CapabilityEvidence{Version: 1, ModelID: "fixture", CheckID: inference.NativeAgentToolAdapter, Fingerprint: f, Outcome: "passed", Code: "fixture_passed", RecordedAt: time.Now(), Qualification: q}); err != nil {
		t.Fatal(err)
	}
	lookup := func(context.Context, string, int) (*models.CapabilityEvidenceTarget, error) {
		return &models.CapabilityEvidenceTarget{Fingerprint: f, SuiteSHA256: q.SuiteSHA256, Platform: q.Platform}, nil
	}
	policy, err := inference.NewAgentToolPolicy(store, lookup, lookup)
	if err != nil {
		t.Fatal(err)
	}
	s.agentToolPolicy = policy
	pin, err := policy.Select(ctx, "fixture", 8192)
	if err != nil || pin == nil {
		t.Fatal(pin, err)
	}
	task := &agents.Task{Model: "fixture", Config: agents.AgentConfig{TaskFirst: true, ContextWindow: 8192, ToolAdapter: pin}}
	request := &api.ChatCompletionRequest{Model: "fixture", Tools: []api.Tool{{Type: "function", Function: api.FunctionDef{Name: "fixture_read"}}}}
	if err := s.configureAgentRequest(ctx, request, task); err != nil || request.SingleStepTools || request.ParallelToolCalls == nil || *request.ParallelToolCalls || len(request.Tools) != 1 || request.Tools[0].Function.Name != "fixture_read" {
		t.Fatal("native request changed tool contract", err)
	}
	f.TemplateSHA256 = strings.Repeat("e", 64)
	if err := s.configureAgentRequest(ctx, request, task); err == nil {
		t.Fatal("changed runtime accepted")
	}
}
