package agents

import (
	"encoding/json"
	"strings"

	"github.com/takuphilchan/offgrid-llm/internal/computer"
	"github.com/takuphilchan/offgrid-llm/internal/execution"
	"github.com/takuphilchan/offgrid-llm/internal/jsonwire"
)

// Keep the journaled bytes bound to the originating task's trusted native read
// even during recovery, when a fresh computer session must never be opened.
func documentSaveIntentMatches(t *Task, raw json.RawMessage, request execution.Request) bool {
	a, err := execution.ParseDocumentSave(raw)
	if err != nil || t.ParentID != "" || a.ReadStep <= t.Config.ComputerStepOffset || a.ReadStep > len(t.Steps) {
		return false
	}
	step := t.Steps[a.ReadStep-1]
	var read computer.DocumentReadback
	var payload execution.FileWritePayload
	return step.Type == "action" && step.ID == a.ReadStep && step.ToolName == "computer_read_text" &&
		json.Unmarshal([]byte(step.ToolResult), &read) == nil && read.Validate() == nil &&
		json.Unmarshal(request.Arguments, &payload) == nil && payload.Revision == "" && payload.Path == a.Name &&
		payload.Data != nil && read.Bytes == len(payload.Data) && read.TextSHA256 == computer.DocumentTextDigest(string(payload.Data))
}

// VerifiedDocumentSave links the independent disk read-back to the originating
// editor read. An editor reopen has its own evidence and can remain unknown.
type VerifiedDocumentSave struct {
	Name, Editor string
	ReadStep     int
	File         execution.WriteResult
	Opened       *computer.DocumentReference
}

func DocumentSaveAtStep(t *Task, index int) (VerifiedDocumentSave, bool) {
	var out VerifiedDocumentSave
	if t == nil || t.ParentID != "" || index < 0 || index >= len(t.Steps) || t.Config.ComputerStepOffset < 0 || index < t.Config.ComputerStepOffset {
		return out, false
	}
	step := t.Steps[index]
	if step.Type != "action" || step.ToolName != execution.SaveDocumentTool || step.ID != index+1 || step.Timestamp.IsZero() {
		return out, false
	}
	a, err := execution.ParseDocumentSave(json.RawMessage(step.ToolArgs))
	ref, valid := executionReferenceAtStep(t, index)
	if err != nil || !valid || ref.Host == "" || ref.Session == "" || a.ReadStep <= t.Config.ComputerStepOffset || a.ReadStep >= step.ID {
		return out, false
	}
	source := t.Steps[a.ReadStep-1]
	var read computer.DocumentReadback
	if source.ID != a.ReadStep || source.Type != "action" || source.ToolName != "computer_read_text" || computer.DecodeControlMessage([]byte(source.ToolResult), &read) != nil || read.Validate() != nil || read.Binding.Target.Driver != t.Config.ComputerDriver {
		return out, false
	}
	for _, newer := range t.Steps[a.ReadStep:index] {
		if newer.Type == "action" && (newer.ToolName == "computer_read_text" || newer.ToolName == "computer_documents") {
			return out, false
		}
	}
	var envelope struct {
		Host, Session, Operation string
		Editor                   string                      `json:"editor_reopen"`
		Opened                   *computer.DocumentReference `json:"opened_document"`
		Receipt                  struct {
			State  string
			Result execution.WriteResult
		}
	}
	if jsonwire.Validate([]byte(step.ToolResult)) != nil || json.Unmarshal([]byte(step.ToolResult), &envelope) != nil || envelope.Operation != "file_write" || envelope.Host != ref.Host || envelope.Session != ref.Session || envelope.Receipt.State != "complete" {
		return out, false
	}
	file := envelope.Receipt.Result
	filename := file.Path[strings.LastIndexAny(file.Path, "/\\")+1:]
	if filename != a.Name || file.Host != ref.Host || (file.Backend != "local" && file.Backend != "isolated_linux") || !file.Verified || !file.Created || file.Bytes != read.Bytes || file.Revision != read.TextSHA256 {
		return out, false
	}
	out = VerifiedDocumentSave{Name: a.Name, ReadStep: a.ReadStep, File: file, Editor: "unverified"}
	switch envelope.Editor {
	case "verified":
		if file.Backend == "local" && file.RootIdentity != "" && file.FileIdentity != "" && envelope.Opened != nil && envelope.Opened.SHA256 == file.Revision && envelope.Opened.MatchesWindow(read.Binding.Target) {
			out.Editor, out.Opened = "verified", envelope.Opened
		}
	case "dispatched", "unavailable", "uncertain":
		out.Editor = envelope.Editor
	}
	return out, true
}

func JustVerifiedDocumentSave(t *Task) (VerifiedDocumentSave, bool) {
	if t == nil || !UsesNativeActionContract(t) || !t.Config.CompactNativePlanning() || len(t.Steps) == 0 {
		return VerifiedDocumentSave{}, false
	}
	index := len(t.Steps) - 1
	saved, ok := DocumentSaveAtStep(t, index)
	if !ok {
		return VerifiedDocumentSave{}, false
	}
	if n := len(t.Instructions); n > 0 && !t.Instructions[n-1].At.Before(t.Steps[saved.ReadStep-1].Timestamp) {
		return VerifiedDocumentSave{}, false
	}
	return saved, true
}
