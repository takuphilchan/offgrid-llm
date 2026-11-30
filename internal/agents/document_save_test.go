package agents

import (
	"encoding/json"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/computer"
	"github.com/takuphilchan/offgrid-llm/internal/execution"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestDocumentSaveRecoveryRequiresExactNativeReadAndReopenedFile(t *testing.T) {
	const text = "notes — café\r\n"
	for _, receiptState := range []string{"valid", "unverified", "missing"} {
		t.Run(receiptState, func(t *testing.T) {
			dir := t.TempDir()
			m, task, before := executionReceiptFixture(t, dir)
			read := computer.DocumentReadback{
				Version: 1, Snapshot: "snapshot", Complete: true, Composition: "stable", TextSHA256: computer.DocumentTextDigest(text), Bytes: len(text),
				Binding: computer.DocumentBinding{Document: "doc", Generation: "gen", Container: "tab", Editor: "editor", Observation: "obs", Revision: "rev",
					Target: computer.TargetIdentity{ID: "window", Driver: "windows-uia", OSSession: "os", ProcessGeneration: "process", Surface: "surface"}},
			}
			if err := read.Validate(); err != nil {
				t.Fatal(err)
			}
			rawRead, _ := json.Marshal(read)
			args := `{"name":"notes.txt","read_step":1}`
			d, _ := execution.Descriptor(execution.SaveDocumentTool)
			_, err := m.updateTask(task.ID, func(t *Task) error {
				t.Steps = []Step{{ID: 1, Type: "action", ToolName: "computer_read_text", ToolResult: string(rawRead)}}
				t.Checkpoint = &Checkpoint{ExecutingCall: "save", ExecutingCapability: &d, Calls: []api.ToolCall{{ID: "save", Type: "function", Function: api.FunctionCall{Name: d.Name, Arguments: args}}}}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
			payload, _ := json.Marshal(execution.FileWritePayload{Path: "notes.txt", Data: []byte(text)})
			request, err := execution.NewIntent(before.Binding, "save", "file_write", payload, false)
			if err != nil {
				t.Fatal(err)
			}
			if err := m.RecordExecutionIntent(task.ID, task.Actor, d.Name, []byte(args), request); err != nil {
				t.Fatal(err)
			}
			if receiptState != "missing" {
				result, _ := json.Marshal(execution.WriteResult{Location: execution.Location{Host: request.Binding.Host, Path: "/approved/notes.txt", Backend: "local"}, Created: true, Verified: receiptState == "valid", Bytes: len(text), Revision: read.TextSHA256})
				err = m.RecordExecutionReceipt(task.ID, task.Actor, request, execution.Response{Version: 1, ID: "save", Receipt: &execution.Receipt{State: "complete", Result: result}})
				if (err == nil) != (receiptState == "valid") {
					t.Fatal("unexpected receipt acceptance", err)
				}
			}
			restored, ok := NewManagerWithPersistence(nil, nil, nil, dir).GetTask(task.ID)
			if !ok {
				t.Fatal("task lost")
			}
			if receiptState == "valid" {
				if restored.Status != TaskInterrupted || len(restored.Steps) != 2 || restored.Steps[1].Provenance != "execution_receipt" || recoverExecutionReceipt(restored) {
					t.Fatal("verified save not recovered once", restored.Status, restored.Error)
				}
			} else if restored.Status != TaskUncertain || len(restored.Steps) != 1 {
				t.Fatal("missing evidence must retain uncertain save", restored.Status)
			}
		})
	}
}
