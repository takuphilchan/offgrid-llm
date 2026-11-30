package server

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
	"github.com/takuphilchan/offgrid-llm/internal/execution"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func namedSaveFixture(filename, identity string, at time.Time) *agents.Task {
	task, action, read := documentAssessmentFixture("document_edit_matches")
	task.Steps[1].ToolResult = documentJSON(action)
	task.Steps[2].ToolResult, task.Steps[2].Timestamp = documentJSON(read), at.Add(-time.Second)
	task.Workflow.Checks = (&browserRunTools{}).AssessWorkflow(task)
	task.Config.Execution = &execution.Reference{Host: "approved-host", Session: "folder-session"}
	opened := computer.DocumentReference{Binding: read.Binding, SHA256: read.TextSHA256}
	opened.Binding.Document = identity
	file := execution.WriteResult{
		Location: execution.Location{Host: "approved-host", Backend: "local", Path: "folder/" + filename},
		Verified: true, Created: true, FileIdentity: identity, RootIdentity: "root", Revision: read.TextSHA256, Bytes: read.Bytes,
	}
	step := agents.Step{ID: 4, Type: "action", Timestamp: at, ToolName: execution.SaveDocumentTool,
		ToolArgs: documentJSON(execution.DocumentSaveArguments{Name: filename, ReadStep: 3}),
		ToolResult: documentJSON(map[string]any{"host": "approved-host", "session": "folder-session", "operation": "file_write",
			"editor_reopen": "verified", "opened_document": opened, "receipt": map[string]any{"state": "complete", "result": file}})}
	task.Steps = append(task.Steps, step)
	return task
}

func TestCompactSavedStageRequiresIndependentFileReceipt(t *testing.T) {
	for _, tc := range []struct {
		change, editor string
		disk           bool
	}{
		{"none", "verified", true}, {"dispatch", "dispatched", true}, {"unavailable", "unavailable", true}, {"uncertain-editor", "uncertain", true}, {"forged-editor", "unverified", true},
		{"wrong-filename", "", false}, {"wrong-read", "", false}, {"other-session", "", false}, {"uncertain-disk", "", false}, {"changed-bytes", "", false}, {"wrong-digest", "", false}, {"failed-create", "", false}, {"no-readback", "", false}, {"model-text", "", false},
	} {
		t.Run(tc.change, func(t *testing.T) {
			task := namedSaveFixture("Part inventory.txt", "saved-tab", time.Now().UTC())
			task.Config.TaskFirst, task.Config.ComputerScope, task.Config.ContextWindow, task.Config.NativeActionContractVersion = true, "desktop", 4096, agents.NativeActionContractVersion
			task.Checkpoint = &agents.Checkpoint{}
			// Retain the independent inventory preceding the read so that later
			// requests for generic controls use the normal native stage as well.
			source, save := task.Steps[2], task.Steps[3]
			var read computer.DocumentReadback
			if json.Unmarshal([]byte(source.ToolResult), &read) != nil {
				t.Fatal("fixture read")
			}
			_, _, inv, _ := documentGuardFixture("insert_text")
			inv.Active = &read.Binding
			inv.Observation.ID, inv.Observation.Target = read.Binding.Observation, read.Binding.Target
			inv.Documents[0].Container = read.Binding.Container
			task.Steps[2] = agents.Step{ID: 3, Type: "action", ToolName: "computer_documents", ToolResult: documentJSON(inv), Timestamp: source.Timestamp}
			source.ID, save.ID = 4, 5
			save.ToolArgs = documentJSON(execution.DocumentSaveArguments{Name: "Part inventory.txt", ReadStep: 4})
			task.Steps[3] = source
			task.Steps = append(task.Steps, save)
			step := &task.Steps[4]
			var body map[string]any
			if err := json.Unmarshal([]byte(step.ToolResult), &body); err != nil {
				t.Fatal(err)
			}
			receipt := body["receipt"].(map[string]any)
			file := receipt["result"].(map[string]any)
			switch tc.change {
			case "dispatch", "unavailable", "uncertain-editor":
				body["editor_reopen"] = tc.editor
				delete(body, "opened_document")
			case "forged-editor":
				body["opened_document"].(map[string]any)["sha256"] = strings.Repeat("0", 64)
			case "wrong-filename":
				step.ToolArgs = documentJSON(execution.DocumentSaveArguments{Name: "Another.txt", ReadStep: 4})
			case "wrong-read":
				step.ToolArgs = documentJSON(execution.DocumentSaveArguments{Name: "Part inventory.txt", ReadStep: 2})
			case "other-session":
				body["session"] = "foreign-folder"
			case "uncertain-disk":
				receipt["state"] = "uncertain"
			case "changed-bytes":
				file["bytes"] = 777
			case "wrong-digest":
				file["revision"] = strings.Repeat("0", 64)
			case "failed-create":
				file["created"] = false
			case "no-readback":
				file["verified"] = false
			case "model-text":
				body = map[string]any{"text": "Saved and reopened successfully"}
			}
			step.ToolResult = documentJSON(body)
			saved, ok := agents.JustVerifiedDocumentSave(task)
			if ok != tc.disk || saved.Editor != tc.editor {
				t.Fatalf("disk=%t editor=%q", ok, saved.Editor)
			}
			hint := actionCoupledStageGuidance(task, nil)
			if strings.Contains(hint, "Save complete.") != tc.disk || strings.Contains(hint, "reopened the saved file and its text was verified") != (tc.editor == "verified") {
				t.Fatal(hint)
			}
			if !ok {
				return
			}
			var allowed []api.Tool
			for _, name := range []string{execution.SaveDocumentTool, "computer_observe", "computer_documents", "computer_windows", "task_find_tools", "mcp__docs__docs"} {
				allowed = append(allowed, api.Tool{Type: "function", Function: api.FunctionDef{Name: name}})
			}
			menu := func() map[string]bool { return availableNames((&browserRunTools{}).ProjectModelTools(task, allowed)) }
			if names := menu(); names[execution.SaveDocumentTool] || names["computer_observe"] || names["computer_documents"] || names["computer_windows"] || !names["task_find_tools"] || !names["mcp__docs__docs"] {
				t.Fatal("post-save menu", names)
			}
			task.Instructions = []agents.Instruction{{Text: "Actually inspect the document list again.", At: step.Timestamp}}
			if names := menu(); !names["computer_documents"] || !names[execution.SaveDocumentTool] {
				t.Fatal("steering lost", names)
			}
			task.Instructions = nil
			task.Steps = append(task.Steps, agents.Step{ID: 6, Type: "task_metadata", ToolName: "task_find_tools"})
			if names := menu(); !names["computer_observe"] || !names[execution.SaveDocumentTool] {
				t.Fatal("separate operation could not be rediscovered", names)
			}
		})
	}
}

func TestNamedDocumentReturnUsesVerifiedFileIdentity(t *testing.T) {
	first := time.Now().UTC()
	workshop := namedSaveFixture("Workshop packing list.txt", "workshop-editor", first)
	budget := namedSaveFixture("Budget notes.txt", "budget-editor", first.Add(time.Minute))
	secondList := namedSaveFixture("Workshop guest list.txt", "guest-editor", first.Add(time.Hour))
	duplicate := namedSaveFixture("Workshop packing list.txt", "another-packing-list", first.Add(2*time.Hour))
	for _, tc := range []struct {
		input string
		extra *agents.Task
		want  string
		ask   bool
	}{
		{"Back to Workshop packing list.", nil, "workshop-editor", false},
		{"Could you take me back to the workshop list and read it aloud?", nil, "workshop-editor", false},
		{"Save this as Workshop packing list.", nil, "budget-editor", false},
		{"Read that back.", nil, "budget-editor", false},
		{"Show me the forecast source.", nil, "budget-editor", false},
		{"Back to the workshop list.", secondList, "", true},
		{"Workshop packing list.txt", secondList, "workshop-editor", false},
		{"Back to the missing supply list.", nil, "", true},
		{"Return to Workshop packing list.", duplicate, "", true},
		{"The older Workshop packing list", duplicate, "workshop-editor", false},
		{"The newer Workshop packing list", duplicate, "another-packing-list", false},
	} {
		t.Run(tc.input, func(t *testing.T) {
			var h conversationHistory
			// History enumeration order need not equal event order.
			h.rememberVerifiedDocument(budget)
			if tc.extra != nil {
				h.rememberVerifiedDocument(tc.extra)
			}
			h.rememberVerifiedDocument(workshop)
			h.rememberVerifiedDocument(workshop) // duplicated work/inbox link
			var cfg agents.AgentConfig
			h.selectNamedDocument(tc.input, &cfg)
			h.apply(&cfg)
			if cfg.DocumentReturnNeedsClarification != tc.ask || cfg.ComputerSession != "" || cfg.Execution != nil {
				t.Fatalf("clarification or authority mismatch: %+v", cfg)
			}
			if tc.ask {
				if cfg.PreviousDocument != nil {
					t.Fatal("ambiguous return picked a document", cfg.PreviousDocument)
				}
			} else if cfg.PreviousDocument == nil || cfg.PreviousDocument.Binding.Document != tc.want {
				t.Fatalf("expected %q, got %+v", tc.want, cfg.PreviousDocument)
			}
		})
	}
}

func TestNamedDocumentRejectsMismatchedSavedFilename(t *testing.T) {
	task := namedSaveFixture("Workshop packing list.txt", "editor", time.Now())
	task.Steps[3].ToolArgs = documentJSON(execution.DocumentSaveArguments{Name: "Mismatched.txt", ReadStep: 3})
	var h conversationHistory
	h.rememberVerifiedDocument(task)
	var cfg agents.AgentConfig
	h.selectNamedDocument("Return to the file named Mismatched.txt", &cfg)
	if !cfg.DocumentReturnNeedsClarification || len(h.savedDocuments) != 0 {
		t.Fatal("filename in arguments replaced independently verified file identity")
	}
}

func TestAmbiguousDocumentReturnFinishesWithoutDispatch(t *testing.T) {
	s, adapter, _, _, _ := compositionFixture(t)
	r := agents.NewRunner(s.agentManager, adapter, func(context.Context, *agents.Task, []api.ChatMessage, []api.Tool) (*api.ChatCompletionResponse, error) {
		t.Fatal("ambiguous file return requested a model decision")
		return nil, nil
	})
	defer r.Shutdown(context.Background())
	config := agents.DefaultAgentConfig()
	config.TaskFirst, config.DocumentReturnNeedsClarification = true, true
	task, err := r.Create("Back to the workshop list", "fixture-model", "alice", config)
	if err != nil {
		t.Fatal(err)
	}
	got, err := r.Continue(context.Background(), task.ID, "alice", "start", "", false)
	if err != nil || got.Status != agents.TaskCompleted || got.Checkpoint.BudgetedModelCalls != 0 || !strings.Contains(got.Result, "Which saved document") {
		t.Fatal("clarification was not delivered", got, err)
	}
	for _, step := range got.Steps {
		if step.Type == "action" {
			t.Fatalf("dispatched a tool despite ambiguous document: %s", step.ToolName)
		}
	}
}
