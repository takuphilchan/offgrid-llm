package server

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestConversationHistoryKeepsPreviousAgentRepliesAsQuotedContext(t *testing.T) {
	pinned := agents.AgentProfile{ID: "guide", Revision: 3, Digest: "rev-three"}
	config := agents.AgentConfig{Profile: &pinned}
	old := pinned
	old.Revision--
	old.Digest = "rev-two"
	old.Settings.Instructions = "An earlier private instruction"
	var h conversationHistory
	h.addReply(time.Time{}, "I was called Ember.", &agents.AgentConfig{Profile: &old})
	h.addReply(time.Time{}, "The folder is named workshop.", &config)
	h.add(time.Time{}, api.ChatMessage{Role: "assistant", Name: api.HistoricalWorkState, Content: "Recorded outcome"})
	h.apply(&config)
	view := config.ConversationContext
	if len(view) != 3 || view[0].Role != "assistant" || view[0].Name != api.HistoricalAgentReply || view[0].StringContent() != "I was called Ember." {
		t.Fatal("earlier revision lost its history marker or original reply", view)
	}
	if view[1].Role != "assistant" || view[1].Name != "" || view[1].StringContent() != "The folder is named workshop." || view[2].Name != api.HistoricalWorkState {
		t.Fatal("same-agent history and runtime observations must retain their provenance", view)
	}
	var plain conversationHistory
	plain.addReply(time.Time{}, "My name was Reed.", &agents.AgentConfig{ChatInstructions: "Use Reed."})
	defaults := agents.AgentConfig{ChatInstructions: "Use Fern."}
	plain.apply(&defaults)
	if got := defaults.ConversationContext[0]; got.Role != "assistant" || got.Name != api.HistoricalAgentReply || got.StringContent() != "My name was Reed." {
		t.Fatal("changing the general prompt must also preserve the previous reply as history", got)
	}
}

// Explicit opt-in for a separate, loopback-only model serving test weights.
// The standard test suite exercises the same prompt assembly with fixtures.
func TestConversationIdentityInstalledModel(t *testing.T) {
	model := os.Getenv("OFFGRID_TEST_STARTER_MODEL")
	engine := installedDocumentFixtureEngine(t, model, true)
	general := &api.ChatGenerationOptions{Instructions: "Your name is Solstice. Reply in English. When asked for your name, reply with just that name."}
	const identityQuestion = "What is your name? Give only your name."
	for _, tc := range []struct {
		name, instructions, previousReply, question, want string
	}{
		{"", "", "", identityQuestion, "Solstice"},
		{"Aster", "", "Solstice", identityQuestion, "Aster"},
		{"Aster", "Use Kestrel as your name. When asked for your name, reply with just that name.", "Aster", identityQuestion, "Kestrel"},
		{"Aster", "You translate English vocabulary into French. For each word, answer with just its French translation.", "", "Blue", "bleu"},
		{"", "", "Kestrel", identityQuestion, "Solstice"},
	} {
		t.Run(tc.want, func(t *testing.T) {
			s, adapter, _, _, _ := compositionFixture(t)
			cfg := agents.DefaultAgentConfig()
			cfg.TaskFirst, cfg.TextOnlyInference = true, true
			cfg.ContextWindow, cfg.MaxTokens, cfg.Temperature = 4096, 128, 0
			if tc.name != "" {
				cfg.Profile = &agents.AgentProfile{ID: "demo", Revision: 1, Settings: agents.ProfileSettings{Name: tc.name, Instructions: tc.instructions, Model: model}}
			}
			s.configureConversationForeground(&cfg, general)
			if tc.previousReply != "" {
				var previous *agents.AgentProfile
				if tc.previousReply != "Solstice" {
					previous = &agents.AgentProfile{ID: "demo", Revision: 2, Settings: agents.ProfileSettings{Name: "Aster"}}
				}
				history := conversationHistory{}
				history.add(time.Time{}, api.ChatMessage{Role: "user", Content: identityQuestion})
				history.addReply(time.Time{}, tc.previousReply, &agents.AgentConfig{Profile: previous, ChatInstructions: general.Instructions})
				history.apply(&cfg)
			}
			request := func(task *agents.Task, messages []api.ChatMessage) *api.ChatCompletionRequest {
				temperature := float32(task.Config.Temperature)
				return &api.ChatCompletionRequest{Model: task.Model, Messages: messages, Temperature: &temperature, MaxTokens: &task.Config.MaxTokens}
			}
			runner := agents.NewRunner(s.agentManager, adapter, func(ctx context.Context, task *agents.Task, messages []api.ChatMessage, offered []api.Tool) (*api.ChatCompletionResponse, error) {
				if len(offered) != 0 {
					return nil, fmt.Errorf("text-only identity turn offered %d tools", len(offered))
				}
				if tc.previousReply != "" {
					quoted := false
					for _, msg := range messages {
						if msg.Name == api.HistoricalAgentReply || msg.Role == "assistant" && msg.StringContent() == tc.previousReply {
							return nil, fmt.Errorf("previous identity arrived as an assistant message")
						}
						quoted = quoted || msg.Role == "user" && strings.Contains(msg.StringContent(), tc.previousReply)
					}
					if !quoted {
						return nil, fmt.Errorf("previous reply missing from quoted history")
					}
				}
				answer := agentStreamAccumulator{calls: make(map[int]*api.ToolCall)}
				err := engine.ChatCompletionStreamRaw(ctx, request(task, messages), func(data json.RawMessage) error {
					_, _, err := answer.add(data)
					return err
				})
				return answer.response(), err
			})
			defer runner.Shutdown(context.Background())
			runner.CountContext = func(ctx context.Context, task *agents.Task, messages []api.ChatMessage, _ []api.Tool) (int, error) {
				return engine.CountPromptTokens(ctx, request(task, messages))
			}
			task, err := runner.Create(tc.question, model, "fixture-actor", cfg)
			if err != nil {
				t.Fatal(err)
			}
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
			defer cancel()
			start := time.Now()
			task, err = runner.Continue(ctx, task.ID, task.Actor, "start", "", false)
			if err != nil {
				t.Fatal(err)
			}
			if task.Status != agents.TaskCompleted {
				t.Fatalf("identity turn ended in %s: %s", task.Status, task.Error)
			}
			got := strings.TrimSpace(task.Result)
			t.Logf("model=%s expected=%q response=%q elapsed=%v", model, tc.want, got, time.Since(start))
			if !strings.EqualFold(strings.Trim(got, ".!\"* "), tc.want) {
				t.Errorf("expected %q under the selected settings, got %q", tc.want, got)
			}
		})
	}
}
