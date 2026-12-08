package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/inference"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

// Optional installed-model test: unlike declaration-only coverage this continues
// through actual executor input against an in-memory fixture and final read-back.
// It cannot launch apps, contact tools outside the fixture, or download weights.
func TestDocumentWorkflowInstalledModel(t *testing.T) {
	runInstalledDocumentWorkflow(t, "document-action", os.Getenv("OFFGRID_TEST_CONTEXT_MODEL"))
}

func TestStarterDocumentWorkflowInstalledModel(t *testing.T) {
	// Explicit opt-in avoids running this on an existing unrelated model.
	runInstalledDocumentWorkflow(t, "starter-save", os.Getenv("OFFGRID_TEST_STARTER_MODEL"))
}

func installedDocumentFixtureEngine(t *testing.T, model string, starter bool) *inference.LlamaHTTPEngine {
	t.Helper()
	endpoint := os.Getenv("OFFGRID_TEST_COMPLETION_URL")
	if endpoint == "" || model == "" {
		t.Skip("requires explicit installed local model endpoint; no native input")
	}
	parsed, err := url.Parse(endpoint)
	if err != nil || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" || (parsed.Scheme != "http" && parsed.Scheme != "https") || net.ParseIP(parsed.Hostname()) == nil || !net.ParseIP(parsed.Hostname()).IsLoopback() {
		t.Fatal("installed model test requires a literal loopback URL without credentials, query or fragment")
	}
	base, _ := url.Parse(strings.TrimSuffix(endpoint, "/v1/chat/completions"))
	// Exercise the production engine's direct runtime transport for counting and
	// generation. A tracing reverse proxy introduces a separate connection pool
	// and can turn transport failures into HTTP 502, changing the tested path.
	engine := inference.NewLlamaHTTPEngine(base.String())
	if starter {
		runtime, err := engine.ToolRuntimeInfo(context.Background())
		if err != nil || runtime == nil || runtime.Context != 4096 || runtime.TemplateSHA256 == "" {
			t.Fatal("starter qualification requires the actual isolated runtime's 4096-token slot and identifiable chat template", err)
		}
		t.Logf("configured model=%s runtime_build=%s context=%d template_sha256=%s", model, runtime.Build, runtime.Context, runtime.TemplateSHA256)
	}
	t.Logf("synthetic prompt counts and generation use the installed runtime directly: %s; no diagnostic proxy or generation retry", base.String())
	return engine
}

func runInstalledDocumentWorkflow(t *testing.T, scenario, model string) {
	t.Helper()
	engine := installedDocumentFixtureEngine(t, model, scenario == "starter-save")
	for repetition := 1; repetition <= 3; repetition++ {
		passed := t.Run(fmt.Sprintf("repeat-%d", repetition), func(t *testing.T) {
			calls, tokens := 0, 0
			modelDuration := time.Duration(0)
			runConversationQualificationFixture(t, "none", func(ctx context.Context, task *agents.Task, messages []api.ChatMessage, tools []api.Tool) (*api.ChatCompletionResponse, error) {
				zero, max := float32(0), task.Config.MaxTokens
				request := &api.ChatCompletionRequest{Model: model, Messages: messages, Tools: tools, ToolChoice: "auto", Temperature: &zero, MaxTokens: &max}
				request.StreamOptions = &api.StreamOptions{IncludeUsage: true}
				configureComputerRequest(request, task)
				if calls == 0 {
					for _, message := range messages {
						if message.Role == "user" {
							t.Logf("fixture user: %s", message.StringContent())
						}
					}
				}
				started := time.Now()
				count, err := engine.CountPromptTokens(ctx, request)
				countDuration := time.Since(started)
				if err != nil || count+max+512 > task.Config.ContextWindow {
					return nil, fmt.Errorf("prompt count %d with reserve %d exceeds %d or count unavailable: %v", count, max+512, task.Config.ContextWindow, err)
				}
				accumulator := agentStreamAccumulator{calls: make(map[int]*api.ToolCall)}
				err = engine.ChatCompletionStreamRaw(ctx, request, func(data json.RawMessage) error { _, _, err := accumulator.add(data); return err })
				modelDuration += time.Since(started)
				calls++
				if err != nil {
					if errors.Is(err, context.DeadlineExceeded) {
						return nil, fmt.Errorf("local model deadline exceeded; no successful inference measurement")
					}
					return nil, fmt.Errorf("synthetic local model request failed: %w", err)
				}
				result := accumulator.response()
				if result.Usage.PromptTokens <= 0 {
					return nil, fmt.Errorf("actual prompt token measurement unavailable")
				}
				if result.Usage.PromptTokens+max+512 > task.Config.ContextWindow {
					return nil, fmt.Errorf("actual prompt %d plus reserve %d exceeds %d", result.Usage.PromptTokens, max+512, task.Config.ContextWindow)
				}
				tokens += result.Usage.PromptTokens
				t.Logf("step %d: prompt=%d output=%d tools=%d result_calls=%d finish=%s count_ms=%d generation_ms=%d", calls, count, result.Usage.CompletionTokens, len(tools), len(result.Choices[0].Message.ToolCalls), result.Choices[0].FinishReason, countDuration.Milliseconds(), (time.Since(started) - countDuration).Milliseconds())
				for _, call := range result.Choices[0].Message.ToolCalls {
					t.Logf("fixture proposal: %s %s", call.Function.Name, call.Function.Arguments)
				}
				if len(result.Choices[0].Message.ToolCalls) == 0 {
					t.Logf("fixture reply: %.1000s", result.Choices[0].Message.StringContent())
				}
				return result, nil
			}, true, scenario, func(ctx context.Context, task *agents.Task, messages []api.ChatMessage, tools []api.Tool) (int, error) {
				zero, max := float32(0), task.Config.MaxTokens
				request := &api.ChatCompletionRequest{Model: model, Messages: messages, Tools: tools, ToolChoice: "auto", Temperature: &zero, MaxTokens: &max}
				configureComputerRequest(request, task)
				return engine.CountPromptTokens(ctx, request)
			})
			t.Logf("installed-model synthetic workflow: calls=%d prompt_tokens=%d model_ms=%.3f", calls, tokens, float64(modelDuration)/float64(time.Millisecond))
		})
		if !passed {
			break
		} // A failed repetition is not recovered by more inference.
	}
}
