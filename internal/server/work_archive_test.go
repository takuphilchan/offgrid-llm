package server

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/sessions"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestWorkArchiveAPIAndProjection(t *testing.T) {
	m := agents.NewManagerWithPersistence(nil, nil, nil, t.TempDir())
	s := &Server{agentManager: m, agentRunner: agents.NewRunner(m, nil, nil)}
	const id = "run-archive-legacy"
	if _, err := m.CreateTask(id, "historical test", nil); err != nil {
		t.Fatal(err)
	}
	if err := m.CompleteTask(id, "preserved result", nil); err != nil {
		t.Fatal(err)
	}
	command := func(method, action, body string, want int) {
		t.Helper()
		w := httptest.NewRecorder()
		req := httptest.NewRequest(method, "/api/v2/jobs/"+id+"/"+action, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		s.handleJobCommand(w, req, id, action)
		if w.Code != want {
			t.Fatalf("%s %s: %d %s", method, action, w.Code, w.Body.String())
		}
	}
	read := func(bucket string) workPage {
		t.Helper()
		w := httptest.NewRecorder()
		s.handleWorkSummary(w, httptest.NewRequest("GET", "/api/v2/work?bucket="+bucket, nil))
		var page workPage
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil {
			t.Fatalf("summary: %d %s", w.Code, w.Body.String())
		}
		return page
	}
	command("GET", "archive", "", 405)
	command("POST", "archive", `{"status":"completed"}`, 400)
	command("POST", "archive", "{}", 202)
	command("POST", "archive", "{}", 202)
	for _, bucket := range []string{"all", "attention", "running", "history"} {
		page := read(bucket)
		if len(page.Items) != 0 || page.Counts["archived"] != 1 || page.Counts["all"] != 0 {
			t.Fatalf("archive leaked into %s: %+v", bucket, page)
		}
	}
	page := read("archived")
	if len(page.Items) != 1 || page.Items[0].ArchivedAt == nil || page.Items[0].Status != agents.TaskCompleted {
		t.Fatalf("archive unavailable: %+v", page)
	}
	command("POST", "restore", "{}", 202)
	page = read("history")
	if len(page.Items) != 1 || page.Counts["archived"] != 0 || page.Counts["all"] != 1 {
		t.Fatalf("restore projection: %+v", page)
	}
	task, _ := m.GetTask(id)
	if task.Result != "preserved result" {
		t.Fatal("archive erased evidence")
	}
}

func TestWorkArchiveAfterChatAttachmentIsRemoved(t *testing.T) {
	f := newConversationFixture(t)
	s := f.s
	s.config.EnableConversationPreview = true
	request := httptest.NewRequest("POST", "/api/v2/conversations/import", nil)
	manifest, err := s.migrateConversation(request, "chat")
	if err != nil {
		t.Fatal(err)
	}
	scope := s.controlScope(request)
	upload := uploadChatFile(t, s.sessionHandlers, "report.txt", "Private source text")
	var file struct{ Attachment sessions.Attachment }
	if upload.Code != 200 || json.Unmarshal(upload.Body.Bytes(), &file) != nil || file.Attachment.ID == "" {
		t.Fatalf("upload failed: %d", upload.Code)
	}
	cfg := agents.DefaultAgentConfig()
	cfg.AttachmentSession = "chat"
	cfg.InputAttachments = []api.ConversationAttachment{{ID: file.Attachment.ID, Revision: file.Attachment.Revision}}
	origin := agents.ConversationOrigin{Workspace: scope.Workspace, Conversation: manifest.ConversationID, TurnID: "document-turn"}
	task, _, err := s.agentRunner.CreateHeldRequest("Private question", "model", scope.Actor, cfg, "document-request", "fixture-digest", origin)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.agentRunner.ReleaseConversationAdmission(task.ID, scope.Actor, "fixture-digest", origin); err != nil {
		t.Fatal(err)
	}
	if err = s.agentManager.CompleteTask(task.ID, "Private answer", nil); err != nil {
		t.Fatal(err)
	}
	call := func(method, suffix string, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := httptest.NewRecorder()
		r := httptest.NewRequest(method, "/api/v2/jobs/"+task.ID+suffix, strings.NewReader("{}"))
		r.Header.Set("Content-Type", "application/json")
		s.handleJobRead(w, r)
		if w.Code != want {
			t.Fatalf("%s %s: %d %s", method, suffix, w.Code, w.Body.String())
		}
		return w
	}
	call("GET", "", 200)
	c, err := s.agentManager.Conversation(scope, origin.Conversation)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.agentManager.DeleteImportedConversation(scope, "chat", c.ID, c.Revision, true); err != nil {
		t.Fatal(err)
	}
	if err = s.sessionHandlers.scoped(request).DeleteAttachment("chat", file.Attachment.ID); err != nil {
		t.Fatal(err)
	}
	for _, action := range []string{"archive", "restore"} {
		call("GET", "", 403)
		call("GET", "/export", 403)
		response := call("POST", "/"+action, 202)
		var receipt map[string]any
		if json.Unmarshal(response.Body.Bytes(), &receipt) != nil || len(receipt) != 4 ||
			receipt["run_id"] != task.ID || receipt["task_id"] != task.ID || receipt["status"] != string(agents.TaskCompleted) ||
			(receipt["archived_at"] != nil) != (action == "archive") {
			t.Fatalf("unexpected archive receipt: %s", response.Body.String())
		}
	}
}
