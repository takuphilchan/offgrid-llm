package agents

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestConversationDecisionQueueRecoveryAndReceiptFault(t *testing.T) {
	m, r, scope, c := controlFixture(t)
	work := admitControlTestWork(t, r, scope, c)
	c, _ = m.Conversation(scope, c.ID)
	input := acceptTestConversationInput(t, r, scope, c, "question")
	finishTestConversationTurn(t, r, scope, c, input)
	issue := api.ConversationDeliveryIssue{Code: "waiting", Message: "Waiting for dispatch settlement", RetryAt: time.Now().Add(time.Second).UTC()}
	if err := m.DeferConversationDecision(scope, c.ID, input.ID, issue); err != nil {
		t.Fatal(err)
	}
	foreign, err := m.ConversationDecisions("foreign", 0, 1)
	if err != nil || len(foreign.Items) != 0 {
		t.Fatal(foreign, err)
	}
	page, err := m.ConversationDecisions(scope.Workspace, 0, 1)
	if err != nil || len(page.Items) != 1 || page.Items[0].Scope != scope || page.Items[0].Input.ID != input.ID || page.Items[0].Input.DecisionIssue == nil {
		t.Fatal(page, err)
	}
	if _, err = r.ApplyConversationDecision(ControlScope{scope.Workspace, "foreign"}, c.ID, input.ID); !errors.Is(err, ErrControlNotFound) {
		t.Fatal("foreign decision access", err)
	}
	m = NewManagerWithPersistence(nil, nil, nil, m.dataDir)
	if err = m.StorageError(); err != nil {
		t.Fatal(err)
	}
	r = NewRunner(m, NewToolRegistry(), nil)
	db, err := m.controlDatabase()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(`CREATE TRIGGER reject_decision BEFORE INSERT ON agent_control_events WHEN NEW.kind='input_applied' BEGIN SELECT RAISE(ABORT,'decision fault'); END`); err != nil {
		t.Fatal(err)
	}
	if _, err = r.ApplyConversationDecision(scope, c.ID, input.ID); err == nil {
		t.Fatal("receipt write failure ignored")
	}
	entry, _ := m.ConversationInput(scope, c.ID, input.ID)
	root, _ := m.GetTask(work.RunID)
	if entry.AppliedAt != nil || !hasConversationHold(root) || entry.DecisionIssue == nil {
		t.Fatal("partial decision published", entry)
	}
	if _, err = db.Exec(`DROP TRIGGER reject_decision`); err != nil {
		t.Fatal(err)
	}
	if entry, err = r.ApplyConversationDecision(scope, c.ID, input.ID); err != nil || entry.DecisionIssue != nil {
		t.Fatal(entry, err)
	}
	root, _ = m.GetTask(work.RunID)
	if root.Status != TaskInterrupted || root.SchedulerReady || hasConversationHold(root) {
		t.Fatal("bookkeeping resumed interrupted work", root)
	}
	if err = m.DeferConversationDecision(scope, c.ID, input.ID, issue); !errors.Is(err, ErrRunConflict) {
		t.Fatal("late deferral overwrote application receipt", err)
	}
	page, err = m.ConversationDecisions(scope.Workspace, 0, 1)
	if err != nil || len(page.Items) != 0 {
		t.Fatal("applied decision still queued", page, err)
	}
}

func TestConversationDecisionRecordedBeforeInterruptionResumesWithoutInference(t *testing.T) {
	m, r, scope, c := controlFixture(t)
	work := admitControlTestWork(t, r, scope, c)
	c, _ = m.Conversation(scope, c.ID)
	input := acceptTestConversationInput(t, r, scope, c, "correction")
	calls := 0
	r = NewRunner(m, NewToolRegistry(), func(context.Context, *Task, []api.ChatMessage, []api.Tool) (*api.ChatCompletionResponse, error) {
		calls++
		return taskCall("conversation_decide", `{"kind":"correction","instruction_version":1}`), nil
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	r.Observer = func(saved *Task) {
		if saved.Status == TaskRunning && saved.ConversationTurn != nil && saved.ConversationTurn.Decision != nil {
			cancel() // stop immediately after the decision and inbox receipt committed
		}
	}
	foreground, err := r.AdmitConversationTurn(scope, c.ID, input.ID, c.Revision, "model", taskConfig())
	if err != nil {
		t.Fatal(err)
	}
	foreground, err = r.Continue(ctx, foreground.ID, scope.Actor, "start", "", false)
	if !errors.Is(err, context.Canceled) || foreground.Status != TaskInterrupted || calls != 1 {
		t.Fatal(foreground, err)
	}
	entry, _ := m.ConversationInput(scope, c.ID, input.ID)
	if entry.Decision == nil || entry.AppliedAt != nil {
		t.Fatal("failed decision lost or applied", entry)
	}
	if _, err = r.ApplyConversationDecision(scope, c.ID, input.ID); !errors.Is(err, ErrRunConflict) {
		t.Fatal("failed foreground applied decision", err)
	}
	root, _ := m.GetTask(work.RunID)
	if !hasConversationHold(root) || root.InstructionVersion != 1 {
		t.Fatal("failure changed work", root)
	}
	// Older versions could have persisted another proposal after the first
	// decision, then crashed before dispatch. Preserve its transcript pairing.
	repeat := taskCall("conversation_decide", `{"kind":"correction","instruction_version":1}`).Choices[0].Message.ToolCalls
	repeat[0].ID = "legacy-undispatched"
	if _, err = m.updateTask(foreground.ID, func(task *Task) error {
		task.Checkpoint.Messages = append(task.Checkpoint.Messages, api.ChatMessage{Role: "assistant", ToolCalls: repeat})
		task.Checkpoint.Calls = repeat
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	m = NewManagerWithPersistence(nil, nil, nil, m.dataDir)
	if err = m.StorageError(); err != nil {
		t.Fatal(err)
	}
	r = NewRunner(m, NewToolRegistry(), nil)
	foreground, err = r.Continue(context.Background(), foreground.ID, scope.Actor, "resume", "", false)
	if err != nil || foreground.Status != TaskCompleted || foreground.Result != "Your update is recorded." || foreground.Checkpoint.BudgetedModelCalls != 1 || len(foreground.Checkpoint.Calls) != 0 || len(foreground.Steps) != 1 {
		t.Fatal("replay generated or dispatched an extra decision", foreground, err)
	}
	messages := foreground.Checkpoint.Messages
	skipped := messages[len(messages)-2]
	if skipped.Role != "tool" || skipped.ToolCallID != "legacy-undispatched" || messages[len(messages)-1].StringContent() != foreground.Result {
		t.Fatal("recovered transcript lost pairing or truthful acknowledgement", messages)
	}
	for i := 0; i < 2; i++ {
		entry, err = r.ApplyConversationDecision(scope, c.ID, input.ID)
		if err != nil || entry.AppliedInstructionVersion != 2 {
			t.Fatal(entry, err)
		}
	}
	root, _ = m.GetTask(work.RunID)
	if root.InstructionVersion != 2 || len(root.Instructions) != 1 {
		t.Fatal("replayed correction duplicated work", root)
	}
}
