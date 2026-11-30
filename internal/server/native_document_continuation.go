package server

import (
	"encoding/json"
	"fmt"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
	"github.com/takuphilchan/offgrid-llm/internal/execution"
)

// Only independently assessed, host-backed checks establish a reference. The
// conversation collector already checks actor, workspace, turn and source access.
func verifiedDocumentReference(t *agents.Task) (*computer.DocumentReference, time.Time) {
	var reference *computer.DocumentReference
	var last time.Time
	visitVerifiedDocuments(t, func(document verifiedNativeDocument) {
		if document.at.After(last) {
			reference, last = document.ref, document.at
		}
	})
	return reference, last
}

type verifiedFileIdentity struct {
	host, root, file string
}

type verifiedNativeDocument struct {
	ref  *computer.DocumentReference
	at   time.Time
	name string
	file verifiedFileIdentity
}

func visitVerifiedDocuments(t *agents.Task, visit func(verifiedNativeDocument)) {
	if t == nil || t.ParentID != "" || !agents.WorkflowVersionSupported(t) || t.Workflow == nil || t.Workflow.Version != agents.DocumentWorkflowEvidenceVersion {
		return
	}
	for _, check := range t.Workflow.Checks {
		if !documentOutcomeKind(check.Expectation.Kind) || check.State != "verified" || check.Binding == nil || check.Binding.Session != t.Config.ComputerSession {
			continue
		}
		i := lastNativeEvidence(check)
		if i <= t.Config.ComputerStepOffset || i < 1 || i > len(t.Steps) {
			continue
		}
		step := t.Steps[i-1]
		var read computer.DocumentReadback
		if step.ID != i || step.Type != "action" || step.ToolName != "computer_read_text" || step.Timestamp.IsZero() || !decodeNativeModelResult(step.ToolResult, &read) || read.Validate() != nil || !matchesDocumentOutcome(check.Binding, read.Binding) {
			continue
		}
		visit(verifiedNativeDocument{ref: &computer.DocumentReference{Binding: read.Binding, SHA256: read.TextSHA256}, at: step.Timestamp})
	}
	for i, step := range t.Steps {
		if saved, ok := agents.DocumentSaveAtStep(t, i); ok && saved.Opened != nil {
			visit(verifiedNativeDocument{ref: saved.Opened, at: step.Timestamp, name: saved.Name, file: verifiedFileIdentity{saved.File.Host, saved.File.RootIdentity, saved.File.FileIdentity}})
		}
	}
}

func (h *conversationHistory) rememberVerifiedDocument(task *agents.Task) {
	visitVerifiedDocuments(task, func(doc verifiedNativeDocument) {
		if doc.at.After(h.documentAt) {
			h.document, h.documentAt = doc.ref, doc.at
		}
		if doc.name != "" {
			if h.savedDocuments == nil {
				h.savedDocuments = make(map[verifiedFileIdentity]verifiedNativeDocument)
			}
			if doc.at.After(h.savedDocuments[doc.file].at) {
				h.savedDocuments[doc.file] = doc
			}
		}
		h.documentReads = append(h.documentReads, doc)
	})
}

// A freshly authorized creation can establish a different target. Successful
// in-task edits advance the expected revision for their independent read-back;
// the host-matched snapshot remains mandatory for each subsequent write.
func continuedDocument(t *agents.Task) *computer.DocumentReference {
	if t == nil {
		return nil
	}
	ref := t.Config.PreviousDocument
	if ref == nil || t.Config.ComputerStepOffset < 0 || t.Config.ComputerStepOffset > len(t.Steps) {
		return ref
	}
	for _, s := range t.Steps[t.Config.ComputerStepOffset:] {
		if s.Type != "action" || !documentMutationTool(s.ToolName) {
			continue
		}
		var action computer.DocumentActionEvidence
		if !decodeNativeModelResult(s.ToolResult, &action) || action.Validate() != nil || documentOperationTool(action.Operation) != s.ToolName || action.After.Target.Driver != t.Config.ComputerDriver {
			continue
		}
		if s.ToolName != "computer_create_document" && (action.Before == nil || !ref.MatchesBinding(*action.Before) || ref.SHA256 != action.PreimageSHA256) {
			continue
		}
		ref = &computer.DocumentReference{Binding: action.After, SHA256: action.ExpectedSHA256}
	}
	return ref
}

func nativeContinuationGuidance(config agents.AgentConfig) string {
	ref := config.PreviousDocument
	if ref == nil {
		return ""
	}
	b := ref.Binding
	if config.CompactNativePlanning() {
		where := "Inspect the selected window."
		if config.ComputerScope == "desktop" {
			where = "From computer_windows focus previous_document_window_id once."
		}
		return fmt.Sprintf(" %s Inspect computer_documents. Match %s (%s), read it, and ask if it changed.", where, b.Document, b.Generation)
	}
	location := "inspect the locally selected window with computer_documents."
	if config.ComputerScope == "desktop" {
		location = "call computer_windows. If it returns previous_document_window_id, focus that current target_id once, then inspect computer_documents. If the window cannot be identified, ask the user."
	}
	return fmt.Sprintf(" To return to the last verified document, %s Select document %s (generation %s) only if it is still present. Read it before editing or reading aloud. Ask the user if the document or its contents changed.", location, b.Document, b.Generation)
}

// Supply a small model with the new action address only after current window
// discovery has independently matched a single surface. This hint neither
// proves the tab exists nor bypasses focus approval and fresh document reads.
func annotateDocumentWindow(ref *computer.DocumentReference, result string) string {
	id := uniqueDocumentWindowID(ref, result)
	if id == "" {
		return result
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal([]byte(result), &fields) != nil {
		return result
	}
	fields["previous_document_window_id"], _ = json.Marshal(id)
	data, err := json.Marshal(fields)
	if err != nil {
		return result
	}
	return string(data)
}

func uniqueDocumentWindowID(ref *computer.DocumentReference, result string) string {
	if ref == nil {
		return ""
	}
	surfaces, ok := computer.ReadDesktopSurfaces(result)
	if !ok {
		return ""
	}
	id := ""
	for _, surface := range surfaces {
		if ref.MatchesWindow(surface.Identity) {
			if id != "" {
				return ""
			}
			id = surface.Identity.ID
		}
	}
	return id
}

// Other windows retain ordinary desktop workflow requirements. The service
// can derive this check only from the latest matching host inventory.
func deriveDocumentReturn(task *agents.Task, raw json.RawMessage) (*agents.OutcomeExpectation, error) {
	var args struct {
		Target string `json:"target_id"`
	}
	if !closedActionArguments(raw, &args, "target_id") || args.Target == "" {
		return nil, computer.ErrInvalidControl
	}
	for i := len(task.Steps) - 1; i >= 0 && i >= task.Config.ComputerStepOffset; i-- {
		step := task.Steps[i]
		if step.Type == "task_metadata" || step.Type == "rejected" {
			continue
		}
		if step.ID == i+1 && step.Type == "action" && step.ToolName == "computer_windows" && uniqueDocumentWindowID(task.Config.PreviousDocument, step.ToolResult) == args.Target {
			return &agents.OutcomeExpectation{Kind: "document_window_returned", TargetID: args.Target, Title: "Read back the previous document"}, nil
		}
		break
	}
	return nil, nil
}

// A focus acknowledgement alone cannot establish that the same editor/tab
// and revision survived. Match its first independent read after returning.
func assessReturnedDocument(t *agents.Task, check *agents.OutcomeCheck, focusStep int) {
	ref := t.Config.PreviousDocument
	if ref == nil {
		return
	}
	for i := focusStep; i < len(t.Steps); i++ {
		step := t.Steps[i]
		if step.ID != i+1 {
			return
		}
		if step.Type == "task_metadata" || step.Type == "rejected" {
			continue
		}
		if step.Type != "action" {
			return
		}
		switch step.ToolName {
		case "computer_observe", "computer_documents", "computer_select_document":
			continue
		case "computer_read_text":
			atRead := *t
			atRead.Steps = t.Steps[:i+1]
			state, err := documentState(&atRead)
			if err == nil && state.step > focusStep && state.readStep == step.ID && state.read.Binding.Target.ID == check.Expectation.TargetID && ref.MatchesRead(state.read) {
				verifyOutcome(check, []int{focusStep, step.ID}, step.Timestamp)
			}
		}
		return
	}
}

// A verified return already checked the complete contents at this read step.
// Offering another declaration for the exact same observed contents duplicates
// that predicate. A later read, changed file or fresh plan can be checked again.
func sameDocumentReadVerified(task *agents.Task, readStep int) bool {
	if readStep == 0 || task.Workflow == nil || lastNativePlanStep(task) > readStep {
		return false
	}
	for _, check := range task.Workflow.Checks {
		if check.Expectation.Kind == "document_window_returned" && check.State == "verified" && lastNativeEvidence(check) == readStep {
			return true
		}
	}
	return false
}

// An exact, authorized capability search is a request for its next schema.
// A correction or any intervening action restores normal stage selection.
func justDiscoveredDocumentSave(task *agents.Task) bool {
	if task.Checkpoint == nil || len(task.Steps) == 0 {
		return false
	}
	step := task.Steps[len(task.Steps)-1]
	if step.Type != "task_metadata" || step.ToolName != "task_find_tools" {
		return false
	}
	var search struct {
		Query string `json:"query"`
	}
	if json.Unmarshal([]byte(step.ToolArgs), &search) != nil || search.Query != execution.SaveDocumentTool {
		return false
	}
	if n := len(task.Instructions); n > 0 && !task.Instructions[n-1].At.Before(step.Timestamp) {
		return false
	}
	d, ok := execution.Descriptor(execution.SaveDocumentTool)
	return ok && len(task.Checkpoint.DiscoveredTools) == 1 && task.Checkpoint.DiscoveredTools[execution.SaveDocumentTool] == d
}

func guardDocumentContinuation(t *agents.Task, name string, raw json.RawMessage) error {
	ref := continuedDocument(t)
	if ref == nil {
		return nil
	}
	// A control-level write on this editor process could address a different
	// tab. Controls in other explicitly observed applications retain their
	// existing validation and workflow checks.
	if name == "computer_replace_text" && !computer.DocumentTool(name, raw) {
		var a struct {
			Observation string `json:"observation_id"`
		}
		if json.Unmarshal(raw, &a) != nil {
			return computer.ErrInvalidControl
		}
		view, err := savedDiscoveryView(t, a.Observation)
		if err != nil {
			return err
		}
		target, original := view.Observation.Target, ref.Binding.Target
		if target.Driver == original.Driver && target.OSSession == original.OSSession && target.ProcessGeneration == original.ProcessGeneration {
			return computer.ErrDocumentChanged
		}
		return nil
	}
	switch name {
	case "computer_read_text", "computer_select_document", "computer_select_text", "computer_insert_text", "computer_replace_selection", "computer_replace_text":
	default:
		return nil
	}
	state, err := documentState(t)
	if err != nil {
		return err
	}
	if name == "computer_select_document" {
		var a struct {
			Document string `json:"document"`
		}
		if json.Unmarshal(raw, &a) != nil {
			return computer.ErrInvalidControl
		}
		for _, doc := range state.inventory.Documents {
			if doc.ID == a.Document && ref.MatchesInventoryEntry(state.inventory.Observation.Target, doc) {
				return nil
			}
		}
		return computer.ErrDocumentChanged
	}
	if state.inventory.Active == nil || !ref.IdentifiesEditor(*state.inventory.Active) {
		return computer.ErrDocumentChanged
	}
	if name != "computer_read_text" && (!ref.MatchesBinding(*state.inventory.Active) || !ref.MatchesRead(state.read)) {
		return computer.ErrDocumentChanged
	}
	return nil
}
