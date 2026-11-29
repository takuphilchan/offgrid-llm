package server

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestConversationForegroundProfileDoesNotRequestHostAccess(t *testing.T) {
	s, scope, c := contextInboxFixture(t)
	s.config.DefaultModel = "model"
	settings := agents.ProfileSettings{Name: "Optional specialist", Model: "model", Instructions: "Use concise explanations", MaxIterations: 8, Computer: true}
	response := profileHTTP(s, "POST", "/api/v2/agent-profiles", map[string]any{"settings": settings})
	var profile agents.AgentProfile
	if response.Code != 201 || json.Unmarshal(response.Body.Bytes(), &profile) != nil {
		t.Fatal(response.Code, response.Body.String())
	}
	configured, err := s.agentManager.ApplyConversationCommand(scope, agents.ConversationCommand{RequestID: "specialize", TargetID: c.ID, ExpectedRevision: c.Revision, Kind: "configure_conversation", Payload: agents.ConversationCommandPayload{Preferences: &agents.ConversationPreferences{ProfileID: profile.ID, ProfileRevision: profile.Revision}}})
	if err != nil {
		t.Fatal(err)
	}
	input := acceptContextInput(t, s, scope, configured.TargetID, "input", "Explain this briefly")
	task, err := s.prepareConversationTurn(context.Background(), scope, c.ID, input.ID)
	if err != nil {
		t.Fatal(err)
	}
	if task.Config.Profile == nil || task.Config.Profile.Digest != profile.Digest || !strings.Contains(task.Config.SystemPrompt, settings.Instructions) || task.PendingInput != nil || task.Config.RequestedComputerScope != "" || task.Config.ComputerSession != "" || task.Config.ComputerAccessOnDemand || len(task.Config.AllowedCapabilities) != 0 {
		t.Fatal("specialization introduced host setup or lost its revision/instructions", task)
	}
}

func TestChatInstructionsReachModelOnEachTurn(t *testing.T) {
	for _, withProfile := range []bool{false, true} {
		s, scope, conversation := contextInboxFixture(t)
		s.config.DefaultModel = "model"
		var captured string
		var temperature float64
		s.agentRunner = agents.NewRunner(s.agentManager, s.toolRegistry, func(_ context.Context, task *agents.Task, messages []api.ChatMessage, _ []api.Tool) (*api.ChatCompletionResponse, error) {
			if len(messages) == 0 || messages[0].Role != "system" {
				t.Fatal("missing leading system message")
			}
			captured, temperature = messages[0].StringContent(), task.Config.Temperature
			return &api.ChatCompletionResponse{Choices: []api.ChatCompletionChoice{{FinishReason: "stop", Message: api.ChatMessage{Role: "assistant", Content: "Hello"}}}}, nil
		})
		if withProfile {
			settings := agents.ProfileSettings{Name: "Writer", Model: "model", Instructions: "Use short paragraphs.", MaxIterations: 8}
			response := profileHTTP(s, "POST", "/api/v2/agent-profiles", map[string]any{"settings": settings})
			var profile agents.AgentProfile
			if response.Code != 201 || json.Unmarshal(response.Body.Bytes(), &profile) != nil {
				t.Fatal(response.Code)
			}
			_, err := s.agentManager.ApplyConversationCommand(scope, agents.ConversationCommand{RequestID: "writer", TargetID: conversation.ID, ExpectedRevision: conversation.Revision, Kind: "configure_conversation", Payload: agents.ConversationCommandPayload{Preferences: &agents.ConversationPreferences{ProfileID: profile.ID, ProfileRevision: profile.Revision}}})
			if err != nil {
				t.Fatal(err)
			}
		}
		override := float32(1.85)
		for _, name := range []string{"Optimus", "Atlas", ""} {
			current, err := s.agentManager.Conversation(scope, conversation.ID)
			if err != nil {
				t.Fatal(err)
			}
			input := api.ConversationInboxInput{Content: "What is your name?"}
			if name != "" {
				input.Generation = &api.ChatGenerationOptions{Instructions: "Your name is " + name + ".", Temperature: &override}
			}
			receipt, err := s.agentRunner.AcceptConversationInput(scope, api.ConversationInputCommand{RequestID: "ask-" + name + "name", TargetID: current.ID, ExpectedRevision: current.Revision, Kind: "submit_input", Payload: input})
			if err != nil {
				t.Fatal(err)
			}
			task, err := s.prepareConversationTurn(context.Background(), scope, current.ID, receipt.Input.ID)
			if err != nil {
				t.Fatal(err)
			}
			captured = ""
			if _, err = s.agentRunner.Continue(context.Background(), task.ID, scope.Actor, "start", "", false); err != nil {
				t.Fatal(err)
			}
			for _, candidate := range []string{"Optimus", "Atlas"} {
				if strings.Contains(captured, candidate) != (candidate == name) {
					t.Fatalf("wrong instructions at model boundary for %q, profile %v", name, withProfile)
				}
			}
			if strings.Contains(captured, "Your default chat name is OffGrid.") != (name == "") ||
				strings.Contains(captured, "Use short paragraphs.") != withProfile ||
				(temperature == float64(override)) != (name != "" && !withProfile) {
				t.Fatalf("wrong defaults, sampling, or profile for %q, profile %v", name, withProfile)
			}
		}
	}
}
