package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"sync/atomic"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/sessions"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestCanonicalConversationDeletionThroughSessionHTTP(t *testing.T) {
	f := newConversationFixture(t)
	f.s.bindCanonicalConversationGuard()
	r := httptest.NewRequest("POST", "/api/v2/conversations", nil)
	scope := f.s.controlScope(r)
	manifest, err := f.s.migrateConversation(r, "chat")
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.s.sessionHandlers.manager.WithAccess(sessions.Access{All: true}).CreateAttachment("chat", "evidence.txt", "text/plain", []byte("private retained source"))
	if err != nil {
		t.Fatal(err)
	}
	remove := func(query string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		f.s.sessionHandlers.HandleSessionDelete(w, httptest.NewRequest("DELETE", "/v1/sessions/chat"+query, nil), "chat")
		return w
	}
	if w := remove(""); w.Code != 409 {
		t.Fatal("legacy fence removed", w.Code, w.Body.String())
	}
	if w := remove("?canonical_id=other&revision=1"); w.Code != 404 {
		t.Fatal("identity mismatch", w.Code)
	}
	if w := remove("?canonical_id=" + manifest.ConversationID + "&revision=99"); w.Code != 409 {
		t.Fatal("stale revision", w.Code)
	}
	current, err := f.s.agentManager.Conversation(scope, manifest.ConversationID)
	if err != nil {
		t.Fatal(err)
	}
	query := "?canonical_id=" + manifest.ConversationID + "&revision=" + strconv.FormatInt(current.Revision, 10)
	// Simulate a cleanup failure after the canonical transaction has committed.
	dirs, err := filepath.Glob(filepath.Join(f.directory, ".attachments", "*"))
	if err != nil || len(dirs) != 1 {
		t.Fatal(dirs, err)
	}
	obstacle := filepath.Join(dirs[0], "unexpected")
	if err = os.Mkdir(obstacle, 0700); err != nil {
		t.Fatal(err)
	}
	if w := remove(query); w.Code != 503 {
		t.Fatal("cleanup failure was hidden", w.Code, w.Body.String())
	}
	if _, err = f.s.sessionHandlers.manager.WithAccess(sessions.Access{All: true}).Load("chat"); !errors.Is(err, sessions.ErrSessionNotFound) {
		t.Fatal("deleted source readable during cleanup failure", err)
	}
	if err = os.Remove(obstacle); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if w := remove(query); w.Code != 200 {
			t.Fatal("explicit delete/retry", w.Code, w.Body.String())
		}
	}
	if _, err = os.Stat(filepath.Join(f.directory, "chat.json")); !os.IsNotExist(err) {
		t.Fatal("legacy source not removed", err)
	}
	if _, err = f.s.agentManager.Conversation(scope, manifest.ConversationID); !errors.Is(err, agents.ErrControlNotFound) {
		t.Fatal("canonical conversation remains", err)
	}
	if source, err := f.s.agentManager.ImportedConversationSource(scope, manifest.ConversationID); err != nil || len(source) != 0 {
		t.Fatal("source remains readable", err)
	}
	page, err := f.s.agentManager.ControlRecords(scope, "conversation", "", 100)
	if err != nil || len(page.Items) != 0 {
		t.Fatal("deleted chat listed", page, err)
	}
	w := httptest.NewRecorder()
	f.s.sessionHandlers.HandleSessionsList(w, httptest.NewRequest("GET", "/v1/sessions", nil))
	if w.Code != 200 {
		t.Fatal("history unavailable after deletion", w.Code, w.Body.String())
	}
	if _, err = f.s.agentManager.ApplyConversationCommand(scope, agents.ConversationCommand{RequestID: "after-delete", TargetID: manifest.ConversationID, ExpectedRevision: current.Revision, Kind: "rename_conversation", Payload: agents.ConversationCommandPayload{Title: "resurrection"}}); !errors.Is(err, agents.ErrControlNotFound) {
		t.Fatal("deleted chat accepted write", err)
	}
	// A restart retains the deletion fence, not the removed body.
	f.s.agentManager = agents.NewManagerWithPersistence(nil, nil, nil, f.agentDirectory)
	if deleted, err := f.s.agentManager.ConversationDeleted(scope, manifest.ConversationID); err != nil || !deleted {
		t.Fatal("lost tombstone", err)
	}
}

func requireDeletionBlock(t *testing.T, w *httptest.ResponseRecorder, code string, task *agents.Task, retryable bool) {
	t.Helper()
	var result struct {
		Error struct {
			Code      string
			RunID     string `json:"run_id"`
			WorkID    string `json:"work_id"`
			Retryable bool
		}
	}
	if w.Code != 409 || json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Error.Code != code || result.Error.RunID != task.ID || result.Error.WorkID != task.WorkID || result.Error.Retryable != retryable {
		t.Fatal("unexpected deletion response", w.Code, w.Body.String())
	}
}

func TestCanonicalDeleteKeepsIndependentWorkAndUnknownEffect(t *testing.T) {
	f := newConversationFixture(t)
	f.s.bindCanonicalConversationGuard()
	r := httptest.NewRequest("POST", "/api/v2/conversations", nil)
	scope := f.s.controlScope(r)
	manifest, err := f.s.migrateConversation(r, "chat")
	if err != nil {
		t.Fatal(err)
	}
	var mutations atomic.Int32
	runner := agents.NewRunner(f.s.agentManager, conversationUncertainTools{f.s.toolRegistry, &mutations}, func(context.Context, *agents.Task, []api.ChatMessage, []api.Tool) (*api.ChatCompletionResponse, error) {
		f.calls.Add(1)
		call := api.ToolCall{Type: "function", Function: api.FunctionCall{Name: "write_file", Arguments: `{"path":"fixture.txt","content":"synthetic"}`}}
		return &api.ChatCompletionResponse{Choices: []api.ChatCompletionChoice{{FinishReason: "tool_calls", Message: api.ChatMessage{Role: "assistant", ToolCalls: []api.ToolCall{call}}}}}, nil
	})
	f.s.agentRunner = runner
	t.Cleanup(func() { _ = runner.Shutdown(context.Background()) })
	admit := func(request string) *agents.Task {
		t.Helper()
		c, err := f.s.agentManager.Conversation(scope, manifest.ConversationID)
		if err != nil {
			t.Fatal(err)
		}
		command := agents.ConversationCommand{TargetID: c.ID, ExpectedRevision: c.Revision, RequestID: request, Kind: "create_work", Payload: agents.ConversationCommandPayload{Input: &agents.ConversationInput{Content: request}}}
		receipt, err := runner.AdmitConversationWork(scope, command, "model", agents.DefaultAgentConfig())
		if err != nil {
			t.Fatal(err)
		}
		task, ok := f.s.agentManager.GetTask(receipt.Work.RunID)
		if !ok {
			t.Fatal("missing admitted task")
		}
		return task
	}
	untouched, before := admit("pending-work"), admit("unconfirmed-work")
	before, err = runner.Continue(context.Background(), before.ID, scope.Actor, "start", "", false)
	if err == nil || before == nil || before.Status != agents.TaskUncertain || before.Checkpoint.ExecutingCall == "" || mutations.Load() != 1 {
		t.Fatal("fixture did not record uncertain tool action", err)
	}
	// Order preflight explicitly as well as testing the public route, whose
	// work ordering uses generated IDs.
	w := httptest.NewRecorder()
	if f.s.prepareConversationDeletion(w, scope.Actor, []string{untouched.ID, before.ID}, "stop") {
		t.Fatal("unconfirmed action lost")
	}
	requireDeletionBlock(t, w, "conversation_work_unconfirmed", before, false)
	if _, err := runner.StopForConversationDeletion(before.ID, scope.Actor); !errors.Is(err, agents.ErrRunConflict) {
		t.Fatal("a stop racing an unknown outcome must observe the disposition again", err)
	}
	remove := func(choice string) *httptest.ResponseRecorder {
		t.Helper()
		c, err := f.s.agentManager.Conversation(scope, manifest.ConversationID)
		if err != nil {
			t.Fatal(err)
		}
		query := "?canonical_id=" + c.ID + "&revision=" + strconv.FormatInt(c.Revision, 10) + "&work=" + choice
		w := httptest.NewRecorder()
		f.s.sessionHandlers.HandleSessionDelete(w, httptest.NewRequest("DELETE", "/v1/sessions/chat"+query, nil), "chat")
		return w
	}
	for _, choice := range []string{"", "stop", "stop"} {
		requireDeletionBlock(t, remove(choice), "conversation_work_unconfirmed", before, false)
	}
	if w = remove("retain"); w.Code != 200 {
		t.Fatal("retain did not remove chat", w.Code, w.Body.String())
	}
	after, ok := f.s.agentManager.GetTask(before.ID)
	if !ok || after.Status != before.Status || after.Error != before.Error || after.ControlEpoch != before.ControlEpoch || after.Checkpoint.ExecutingCall != before.Checkpoint.ExecutingCall || mutations.Load() != 1 || f.calls.Load() != 1 {
		t.Fatal("changed uncertainty or repeated execution", after.Status)
	}
	other, ok := f.s.agentManager.GetTask(untouched.ID)
	if !ok || other.Status != untouched.Status || other.ControlEpoch != untouched.ControlEpoch {
		t.Fatal("deleted or stopped unrelated pending work")
	}
	if _, err := f.s.agentManager.WorkItem(scope, before.WorkID); err != nil {
		t.Fatal("retained work is no longer accessible", err)
	}
}

func TestConversationDeleteDoesNotStopWorkWithQueuedInput(t *testing.T) {
	f := newConversationFixture(t)
	f.s.bindCanonicalConversationGuard()
	r := httptest.NewRequest("POST", "/api/v2/conversations", nil)
	scope := f.s.controlScope(r)
	manifest, err := f.s.migrateConversation(r, "chat")
	if err != nil {
		t.Fatal(err)
	}
	c, err := f.s.agentManager.Conversation(scope, manifest.ConversationID)
	if err != nil {
		t.Fatal(err)
	}
	work, err := f.s.agentRunner.AdmitConversationWork(scope, agents.ConversationCommand{TargetID: c.ID, ExpectedRevision: c.Revision, RequestID: "ordinary-work", Kind: "create_work", Payload: agents.ConversationCommandPayload{Input: &agents.ConversationInput{Content: "Write notes"}}}, "model", agents.DefaultAgentConfig())
	if err != nil {
		t.Fatal(err)
	}
	input := acceptContextInput(t, f.s, scope, c.ID, "another-input", "One more thing")
	before, exists := f.s.agentManager.GetTask(work.Work.RunID)
	if !exists {
		t.Fatal("missing accepted task")
	}
	c, err = f.s.agentManager.Conversation(scope, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, choice := range []string{"stop", "retain"} {
		w := httptest.NewRecorder()
		f.s.sessionHandlers.HandleSessionDelete(w, httptest.NewRequest("DELETE", "/v1/sessions/chat?canonical_id="+c.ID+"&revision="+strconv.FormatInt(c.Revision, 10)+"&work="+choice, nil), "chat")
		var body struct{ Error struct{ Code string } }
		if w.Code != 409 || json.Unmarshal(w.Body.Bytes(), &body) != nil || body.Error.Code != "conversation_input_pending" {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	job, ok := f.s.agentManager.GetTask(work.Work.RunID)
	entry, err := f.s.agentManager.ConversationInput(scope, c.ID, input.ID)
	if !ok || job.Status != before.Status || job.ControlEpoch != before.ControlEpoch || err != nil || entry.State != input.State {
		t.Fatal("pending work or inbox changed", err)
	}
}
