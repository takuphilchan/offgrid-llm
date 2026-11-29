package agents

import (
	"context"
	"strings"
	"testing"

	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestForegroundConfirmationKeepsPreviousQuestionWhenCompacting(t *testing.T) {
	m, r, scope, conversation := controlFixture(t)
	cfg := taskConfig()
	cfg.ContextWindow, cfg.MaxTokens = 8192, 1024
	older, question := strings.Repeat("Old notes. ", 900), "Should I repeat your label?"
	cfg.ConversationContext = []api.ChatMessage{
		{Role: "user", Content: "Read my notes."}, {Role: "assistant", Content: older},
		{Role: "user", Content: "My label is KITE-47."}, {Role: "assistant", Content: question},
	}
	receipt, err := r.AcceptConversationInput(scope, inboxCommand(conversation, "confirmation", "Yes"))
	if err != nil {
		t.Fatal(err)
	}
	task, err := r.AdmitConversationTurn(scope, conversation.ID, receipt.Input.ID, receipt.Conversation.Revision, "model", cfg)
	if err != nil {
		t.Fatal(err)
	}
	task, err = m.updateTask(task.ID, func(saved *Task) error { saved.Status = TaskRunning; return nil })
	if err != nil {
		t.Fatal(err)
	}
	r.CountContext = func(_ context.Context, _ *Task, messages []api.ChatMessage, _ []api.Tool) (int, error) {
		for _, message := range messages {
			if message.StringContent() == older {
				return 9000, nil
			}
		}
		return 5400, nil
	}
	messages, err := r.prepareContext(task, nil)
	if err != nil {
		t.Fatal(err)
	}
	n := len(messages)
	if n < 2 || messages[n-2].StringContent() != question || messages[n-1].StringContent() != "Yes" || len(task.ContextArchive) != 1 {
		t.Fatalf("lost the exchange while archiving older messages (archives %d)", len(task.ContextArchive))
	}
}
