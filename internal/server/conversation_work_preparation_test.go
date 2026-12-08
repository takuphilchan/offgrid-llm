package server

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
	"github.com/takuphilchan/offgrid-llm/internal/users"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func foregroundWorkModel(_ context.Context, task *agents.Task, _ []api.ChatMessage, _ []api.Tool) (*api.ChatCompletionResponse, error) {
	message := api.ChatMessage{Role: "assistant", Content: "Work recorded; admission is pending."}
	finish := "stop"
	if task.ConversationTurn != nil && len(task.Steps) == 0 {
		finish, message.Content = "tool_calls", ""
		message.ToolCalls = []api.ToolCall{{Type: "function", Function: api.FunctionCall{Name: "conversation_decide", Arguments: `{"kind":"new_work","instruction_version":0,"expected_result":"A comparison with citations and limitations"}`}}}
	}
	if task.WorkID != "" {
		message.Content = "Comparison completed"
	}
	return &api.ChatCompletionResponse{Choices: []api.ChatCompletionChoice{{FinishReason: finish, Message: message}}}, nil
}

func TestConversationApplicationHandoffRequestsConsentBeforeWorkerInference(t *testing.T) {
	for _, tc := range []struct {
		name, question, application string
		narrow                      bool
	}{
		{"named-app", "Please put the notes into Notepad", "Notepad", false},
		{"ordinary-how-to", "How do I put notes into Notepad?", "", false},
		{"live-data", "Is it going to rain?", "", false},
		{"access-disabled-after-admission", "Please put the notes into Notepad", "Notepad", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, scope, c := contextInboxFixture(t)
			s.browserHub = computer.NewBrowserHub()
			s.config.DefaultModel = "model"
			configure := func(allow bool) {
				t.Helper()
				current, _ := s.agentManager.Conversation(scope, c.ID)
				limits := agents.ResourceRestrictions{Computer: &allow}
				if allow {
					limits.ComputerScope, limits.ComputerApprovalMode = "desktop", "full_task"
				}
				_, err := s.agentManager.ApplyConversationCommand(scope, agents.ConversationCommand{RequestID: "set-" + tc.name + limits.ComputerScope, TargetID: c.ID, Kind: "configure_conversation", ExpectedRevision: current.Revision, Payload: agents.ConversationCommandPayload{Preferences: &agents.ConversationPreferences{Model: "model", Restrictions: limits}}})
				if err != nil {
					t.Fatal(err)
				}
			}
			configure(true)
			calls := 0
			tools := &browserRunTools{RunTools: s.toolRegistry, server: s}
			s.agentRunner = agents.NewRunner(s.agentManager, tools, func(ctx context.Context, task *agents.Task, history []api.ChatMessage, offered []api.Tool) (*api.ChatCompletionResponse, error) {
				calls++
				if task.ConversationTurn == nil || tc.name == "ordinary-how-to" {
					return &api.ChatCompletionResponse{Choices: []api.ChatCompletionChoice{{FinishReason: "stop", Message: api.ChatMessage{Role: "assistant", Content: "A direct answer."}}}}, nil
				}
				result, err := foregroundWorkModel(ctx, task, history, offered)
				if tc.application != "" {
					result.Choices[0].Message.ToolCalls[0].Function.Arguments = `{"kind":"new_work","instruction_version":0,"expected_result":"Read the notes in the editor","application":"Notepad"}`
				}
				return result, err
			})
			input := acceptContextInput(t, s, scope, c.ID, "spoken", tc.question)
			fg, err := s.prepareConversationTurn(context.Background(), scope, c.ID, input.ID)
			if err != nil {
				t.Fatal(err)
			}
			fg, err = s.agentRunner.Continue(context.Background(), fg.ID, scope.Actor, "start", "", false)
			if err != nil || fg.Status != agents.TaskCompleted || calls != 1 {
				t.Fatal(err, fg.Status, calls)
			}
			if tc.name == "ordinary-how-to" {
				entry, err := s.agentRunner.ApplyConversationDecision(scope, c.ID, input.ID)
				if err != nil || entry.CreatedWorkID != "" || entry.Incorporation != "answered" || fg.PendingInput != nil {
					t.Fatal(entry, err)
				}
				return
			}
			if tc.narrow {
				configure(false)
			}
			entry, err := s.prepareConversationInputWork(context.Background(), scope, c.ID, input.ID)
			if err != nil {
				t.Fatal(err)
			}
			work, err := s.agentManager.WorkItem(scope, entry.CreatedWorkID)
			if err != nil {
				t.Fatal(err)
			}
			run, err := s.agentRunner.Continue(context.Background(), work.RunID, scope.Actor, "start", "", false)
			if err != nil {
				t.Fatal(err)
			}
			if tc.application == "" || tc.narrow {
				if run.Status != agents.TaskCompleted || run.PendingInput != nil || calls != 2 {
					t.Fatal(run.Status, run.Error, run.PendingInput, calls)
				}
				return
			}
			if calls != 1 || run.Config.ComputerSession != "" || run.Status != agents.TaskInput || run.PendingInput == nil || run.PendingInput.Target != "Notepad" || run.Checkpoint.BudgetedModelCalls != 0 || len(s.browserHub.List(scope.Actor)) != 0 {
				t.Fatal(run.Status, run.Error, run.PendingInput, calls)
			}
			retry, err := s.prepareConversationInputWork(context.Background(), scope, c.ID, input.ID)
			saved, _ := s.agentManager.GetTask(work.RunID)
			if err != nil || retry.CreatedWorkID != entry.CreatedWorkID || saved.PendingInput.ID != run.PendingInput.ID || calls != 1 {
				t.Fatal(retry, err)
			}
		})
	}
}

func TestDictationWorkRetainsSelectedWindowPolicyWithoutGrant(t *testing.T) {
	s, scope, c := contextInboxFixture(t)
	profile, err := s.agentManager.SaveProfile(s.workspaceID, scope.Actor, "", 0, agents.ProfileSettings{Name: "Editor", Model: "model", Instructions: "Check spelling carefully.", Computer: true, MaxIterations: 8})
	if err != nil {
		t.Fatal(err)
	}
	configure := func(scopeName, mode string) *agents.Conversation {
		t.Helper()
		current, err := s.agentManager.Conversation(scope, c.ID)
		if err != nil {
			t.Fatal(err)
		}
		prefs := &agents.ConversationPreferences{ProfileID: profile.ID, ProfileRevision: profile.Revision, Restrictions: agents.ResourceRestrictions{ComputerScope: scopeName, ComputerApprovalMode: mode}}
		receipt, err := s.agentManager.ApplyConversationCommand(scope, agents.ConversationCommand{RequestID: "scope-" + scopeName, TargetID: c.ID, ExpectedRevision: current.Revision, Kind: "configure_conversation", Payload: agents.ConversationCommandPayload{Preferences: prefs}})
		if err != nil {
			t.Fatal(err)
		}
		return receipt.Conversation
	}
	current := configure("selected_window", "ask_every_time")
	s.agentRunner = agents.NewRunner(s.agentManager, s.toolRegistry, foregroundWorkModel)
	submitted, err := s.agentRunner.AcceptConversationInput(scope, api.ConversationInputCommand{RequestID: "dictate-editor", TargetID: c.ID, ExpectedRevision: current.Revision, Kind: "submit_input", Payload: api.ConversationInboxInput{Origin: "dictation", Content: "Open my editor", Generation: &api.ChatGenerationOptions{Instructions: "Your name is Atlas."}}})
	if err != nil {
		t.Fatal(err)
	}
	foreground, err := s.prepareConversationTurn(context.Background(), scope, c.ID, submitted.Input.ID)
	if err != nil {
		t.Fatal(err)
	}
	if foreground.Config.ComputerSession != "" || foreground.Config.RequestedComputerScope != "" || foreground.Config.ConversationConfiguration.Restrictions.ComputerScope != "selected_window" {
		t.Fatal("foreground received a grant or lost the native ceiling")
	}
	if _, err = s.agentRunner.Continue(context.Background(), foreground.ID, scope.Actor, "start", "", false); err != nil {
		t.Fatal(err)
	}
	configure("desktop", "full_task") // New preference for subsequent turns.
	entry, err := s.prepareConversationInputWork(context.Background(), scope, c.ID, submitted.Input.ID)
	if err != nil {
		t.Fatal(err)
	}
	work, err := s.agentManager.WorkItem(scope, entry.CreatedWorkID)
	if err != nil {
		t.Fatal(err)
	}
	run, ok := s.agentManager.GetTask(work.RunID)
	if !ok || run.Config.ComputerSession != "" || run.Config.RequestedComputerScope != "selected_window" || run.Config.RequestedComputerApprovalMode != "ask_every_time" ||
		agents.ComputerGrantMatches(run.Config.RequestedComputerScope, "app", "macos-accessibility", true) {
		t.Fatal("prepared native preference widened, or transferred a host grant")
	}
	for _, cfg := range []agents.AgentConfig{foreground.Config, run.Config} {
		if !strings.Contains(cfg.SystemPrompt, "Editor") || strings.Count(cfg.SystemPrompt, "Check spelling carefully.") != 1 || strings.Contains(cfg.SystemPrompt, "Atlas") || cfg.ChatInstructions != "" {
			t.Fatal("spoken input lost its pinned agent in handoff", cfg.SystemPrompt)
		}
	}
}

func TestServiceConversationWorkPreparationUsesCurrentConfigAndOneRun(t *testing.T) {
	s, scope, c := contextInboxFixture(t)
	s.config.DefaultModel = "model"
	calls := 0
	s.agentRunner = agents.NewRunner(s.agentManager, s.toolRegistry, func(ctx context.Context, task *agents.Task, messages []api.ChatMessage, tools []api.Tool) (*api.ChatCompletionResponse, error) {
		calls++
		if strings.Count(messages[0].StringContent(), "Your name is Atlas.") != 1 {
			t.Fatal("unprofiled chat and its admitted work must share the accepted General preference", messages[0])
		}
		if task.WorkID != "" {
			if task.Config.Profile != nil || task.Config.Execution != nil || task.Config.ComputerSession != "" || task.Prompt != "Compare the two approaches" {
				t.Error("new work lost input or inherited authority", task)
			}
			found := false
			for _, message := range messages {
				found = found || message.Name == api.HistoricalWorkState && strings.Contains(message.StringContent(), "A comparison with citations and limitations")
			}
			if !found {
				t.Error("proposed acceptance missing from work context")
			}
		}
		return foregroundWorkModel(ctx, task, messages, tools)
	})
	s.agentRunner.SourceAccess = s.taskSourceAllowed
	receipt, err := s.agentRunner.AcceptConversationInput(scope, api.ConversationInputCommand{RequestID: "new-work", TargetID: c.ID, ExpectedRevision: c.Revision, Kind: "submit_input", Payload: api.ConversationInboxInput{Content: "Compare the two approaches", Generation: &api.ChatGenerationOptions{Instructions: "Your name is Atlas."}}})
	if err != nil {
		t.Fatal(err)
	}
	input := receipt.Input
	foreground, err := s.prepareConversationTurn(context.Background(), scope, c.ID, input.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.agentRunner.Continue(context.Background(), foreground.ID, scope.Actor, "start", "", false); err != nil {
		t.Fatal(err)
	}
	controller := &conversationDeliveryController{server: s}
	now := time.Now()
	for i := 0; i < 2; i++ {
		if err = controller.coordinate(context.Background(), now.Add(time.Duration(i)*time.Second)); err != nil {
			t.Fatal(err)
		}
	}
	entry, _ := s.agentManager.ConversationInput(scope, c.ID, input.ID)
	if entry.CreatedWorkID == "" || entry.Incorporation != "new_work" || entry.AppliedAt == nil || calls != 1 {
		t.Fatal("work not admitted or admission performed inference", entry, calls)
	}
	work, _ := s.agentManager.WorkItem(scope, entry.CreatedWorkID)
	if _, err = s.agentRunner.Continue(context.Background(), work.RunID, scope.Actor, "start", "", false); err != nil || calls != 2 {
		t.Fatal("admitted run did not use existing runner", err, calls)
	}
	followUp := acceptContextInput(t, s, scope, c.ID, "follow-up", "Now update the comparison.")
	next, err := s.prepareConversationTurn(context.Background(), scope, c.ID, followUp.ID)
	if err != nil {
		t.Fatal(err)
	}
	var decisionSeen, outcomeSeen, focusSeen bool
	for _, message := range next.Checkpoint.Messages {
		text := message.StringContent()
		if text == "Your work request is recorded." {
			t.Fatal("service acknowledgement presented as a model answer to an action")
		}
		decisionSeen = decisionSeen || message.Name == api.HistoricalConversationDecision && strings.Contains(text, `"kind":"new_work"`)
		outcomeSeen = outcomeSeen || message.Name == api.HistoricalWorkState && text == "Comparison completed"
		focusSeen = focusSeen || message.Name == api.HistoricalWorkState && strings.Contains(text, `"status":"completed"`)
	}
	if !decisionSeen || !outcomeSeen || !focusSeen || !strings.Contains(next.Config.SystemPrompt, "previous work is complete") || next.Prompt != followUp.Input.Content {
		t.Fatal("next turn lost the committed route, independent work state or current user request", next.Checkpoint.Messages)
	}
	s.registry = nil
	retry, err := s.prepareConversationInputWork(context.Background(), scope, c.ID, input.ID)
	if err != nil || retry.CreatedWorkID != work.ID || calls != 2 {
		t.Fatal("completed retry prepared or dispatched another run", retry, err)
	}
}

func TestServiceConversationWorkPreparationDefersMissingModel(t *testing.T) {
	s, scope, c := contextInboxFixture(t)
	s.agentRunner = agents.NewRunner(s.agentManager, s.toolRegistry, foregroundWorkModel)
	input := acceptContextInput(t, s, scope, c.ID, "new-work", "Compare approaches")
	config := agents.DefaultAgentConfig()
	config.TaskFirst = true
	completeContextInput(t, s, scope, input, config)
	s.config.DefaultModel = ""
	controller := &conversationDeliveryController{server: s}
	now := time.Now()
	if err := controller.coordinate(context.Background(), now); err != nil {
		t.Fatal(err)
	}
	entry, _ := s.agentManager.ConversationInput(scope, c.ID, input.ID)
	if entry.CreatedWorkID != "" || entry.DecisionIssue == nil || entry.DecisionIssue.Code != "model_unavailable" {
		t.Fatal("missing model lost decision or admitted work", entry)
	}
	s.config.DefaultModel = "model"
	if err := controller.coordinate(context.Background(), now.Add(31*time.Second)); err != nil {
		t.Fatal(err)
	}
	entry, _ = s.agentManager.ConversationInput(scope, c.ID, input.ID)
	if entry.CreatedWorkID == "" || entry.DecisionIssue != nil {
		t.Fatal("saved decision did not recover", entry)
	}
}

func TestServiceConversationWorkChecksRevokedActorBeforeDispatch(t *testing.T) {
	s := profileFixture(t)
	s.config.RequireAuth, s.config.DefaultModel = true, "model"
	s.userStore = users.NewUserStore(t.TempDir())
	actor, _, err := s.userStore.CreateUser("owner", "fixture-password", users.RoleGuest)
	if err != nil {
		t.Fatal(err)
	}
	scope := agents.ControlScope{Workspace: s.workspaceID, Actor: actor.ID}
	created, err := s.agentManager.ApplyConversationCommand(scope, agents.ConversationCommand{RequestID: "conversation", Kind: "create_conversation"})
	if err != nil {
		t.Fatal(err)
	}
	calls := 0
	s.agentRunner = agents.NewRunner(s.agentManager, s.toolRegistry, func(ctx context.Context, task *agents.Task, messages []api.ChatMessage, tools []api.Tool) (*api.ChatCompletionResponse, error) {
		calls++
		return foregroundWorkModel(ctx, task, messages, tools)
	})
	s.agentRunner.SourceAccess = s.taskSourceAllowed
	input := acceptContextInput(t, s, scope, created.TargetID, "new-work", "Compare approaches")
	config := agents.DefaultAgentConfig()
	config.TaskFirst = true
	completeContextInput(t, s, scope, input, config)
	entry, err := s.prepareConversationInputWork(context.Background(), scope, created.TargetID, input.ID)
	if err != nil {
		t.Fatal(err)
	}
	work, _ := s.agentManager.WorkItem(scope, entry.CreatedWorkID)
	if err = s.userStore.UpdateUser(actor.ID, map[string]any{"disabled": true}); err != nil {
		t.Fatal(err)
	}
	task, err := s.agentRunner.Continue(context.Background(), work.RunID, scope.Actor, "start", "", false)
	if err != nil || task.Status != agents.TaskFailed || calls != 1 {
		t.Fatal("disabled actor reached work inference", task, err, calls)
	}
}
