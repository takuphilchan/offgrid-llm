package server

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
	"github.com/takuphilchan/offgrid-llm/internal/execution"
)

// A verified create and an editor reopen are distinct effects. The create
// receipt is already durable here. Recovery of that receipt never launches an
// editor, even if the second effect lost its acknowledgement.
func (b *browserRunTools) presentSavedDocument(ctx context.Context, task *agents.Task, args json.RawMessage, e agents.ToolExecution, intent execution.Request, receipt execution.Receipt) (string, error) {
	ref := *task.Config.Execution
	original, err := execution.PresentReceipt(ref, intent.Operation, receipt)
	if err != nil {
		return "", err
	}
	outcome := "unavailable"
	var opened *computer.DocumentReference
	var file execution.WriteResult
	source, allowed := b.documentSaveSource(task)
	features, featureErr := b.server.browserHub.NativeFeatures(task.Actor, task.Config.ComputerSession)
	if allowed && featureErr == nil && features.SavedDocument == 1 && execution.DocumentSaveReceiptMatches(args, intent, receipt) &&
		json.Unmarshal(receipt.Result, &file) == nil && file.FileIdentity != "" && file.RootIdentity != "" && file.Backend == "local" &&
		b.executionAccess(ctx, task, execution.SaveDocumentTool, e) == nil {
		a, _ := execution.ParseDocumentSave(args)
		doc := map[string]any{"name": a.Name, "file_identity": file.FileIdentity, "root_identity": file.RootIdentity, "revision": file.Revision, "bytes": file.Bytes, "snapshot": source.read.Snapshot, "operation_id": intent.OperationID}
		request, _ := json.Marshal(map[string]any{"reference": ref, "document": doc})
		reply, callErr := b.server.browserHub.ExecuteAuthorized(ctx, task.Actor, task.Config.ComputerSession, task.ID, e.CallID+":saved-editor", "computer_reopen_saved_document", request, "exact")
		var evidence struct {
			Outcome string                      `json:"outcome"`
			Opened  *computer.DocumentReference `json:"opened_document,omitempty"`
		}
		outcome = "uncertain"
		if callErr == nil && decodeNativeModelResult(reply, &evidence) {
			switch evidence.Outcome {
			case "verified":
				if evidence.Opened != nil && evidence.Opened.MatchesWindow(source.read.Binding.Target) && evidence.Opened.SHA256 == file.Revision {
					opened = evidence.Opened
					outcome = "verified"
				}
			case "dispatched", "unavailable":
				outcome = evidence.Outcome
			}
		}
	}
	var result map[string]any
	if err = json.Unmarshal([]byte(original), &result); err != nil {
		return "", err
	}
	result["editor_reopen"] = outcome
	if opened != nil {
		result["opened_document"] = opened
	}
	result["text"] = map[string]string{
		"verified":    "Saved the new file. The selected editor's active file association and corrected text were checked.",
		"dispatched":  "Saved and checked the file on disk. The editor received the open request. Its active file and contents could not be confirmed. Do not launch again.",
		"unavailable": "Saved and checked the new file on disk. Editor reopen was unavailable. The original editor tab may still be unsaved.",
		"uncertain":   "Saved and checked the new file on disk. The editor reopen outcome is uncertain. Do not launch or save again.",
	}[outcome]
	encoded, err := json.Marshal(result)
	return string(encoded), err
}

func (b *browserRunTools) documentSaveSource(task *agents.Task) (savedDocumentState, bool) {
	if task == nil || task.ParentID != "" || task.Config.RestrictComputer || !b.documentToolsAvailable(task) {
		return savedDocumentState{}, false
	}
	d, ok := browserDescriptor("computer_read_text")
	if !ok || !agents.ProfileAllowsCapability(task.Config, d.Name, d) || !b.server.profileActorCapabilityAllowed(task.Actor, d) ||
		b.server.browserHub.Check(task.Actor, task.Config.ComputerSession, task.ID) != nil {
		return savedDocumentState{}, false
	}
	state, err := documentState(task)
	if ref := continuedDocument(task); ref != nil && !ref.MatchesRead(state.read) {
		return savedDocumentState{}, false
	}
	return state, err == nil && state.readStep > 0 && state.read.Page != nil
}

// Every page is rechecked against the same active native document by the
// companion. A changed tab, lost lease, incomplete snapshot or changed digest
// stops the operation before the executor is given any bytes.
func (b *browserRunTools) prepareDocumentSave(ctx context.Context, task *agents.Task, raw json.RawMessage, invocation agents.ToolExecution) (execution.FileWritePayload, error) {
	source, ok := b.documentSaveSource(task)
	a, err := execution.ParseDocumentSave(raw)
	if err != nil || !ok || a.ReadStep != source.readStep {
		return execution.FileWritePayload{}, computer.ErrDocumentChanged
	}
	observed := source.read
	data := make([]byte, 0, observed.Bytes)
	for start, calls := 0, 0; calls < 64; calls++ {
		args, _ := json.Marshal(map[string]any{
			"observation_id": source.inventory.Observation.ID, "document": observed.Binding.Document,
			"page": computer.DocumentPageRequest{Snapshot: observed.Snapshot, Revision: observed.Binding.Revision, Start: start},
		})
		result, err := b.server.browserHub.ExecuteAuthorized(ctx, task.Actor, task.Config.ComputerSession, task.ID,
			fmt.Sprintf("%s:document-page:%d", invocation.CallID, start), "computer_read_text", args, "auto")
		if err != nil {
			return execution.FileWritePayload{}, err
		}
		var read computer.DocumentReadback
		if !decodeNativeModelResult(result, &read) || read.Validate() != nil || read.Snapshot != observed.Snapshot ||
			read.Binding != observed.Binding || read.TextSHA256 != observed.TextSHA256 || read.Bytes != observed.Bytes ||
			read.Page == nil || read.Page.Start != start || read.Page.TotalScalars != observed.Page.TotalScalars ||
			len(data)+len(read.Page.Text) > observed.Bytes {
			return execution.FileWritePayload{}, computer.ErrDocumentChanged
		}
		data = append(data, read.Page.Text...)
		if read.Page.Next == nil {
			if len(data) != observed.Bytes || computer.DocumentTextDigest(string(data)) != observed.TextSHA256 {
				return execution.FileWritePayload{}, computer.ErrDocumentIncomplete
			}
			return execution.FileWritePayload{Path: a.Name, Data: data}, nil
		}
		start = *read.Page.Next
	}
	return execution.FileWritePayload{}, computer.ErrDocumentIncomplete
}
