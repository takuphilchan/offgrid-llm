package server

import (
	"strings"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
	"github.com/takuphilchan/offgrid-llm/internal/execution"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

var compactNativeDescriptions = map[string]string{
	"computer_applications":       "List installed apps in this desktop grant. Search the saved catalog by requested name.",
	"computer_find_applications":  "Find a name in the complete saved app catalog. Ask if missing or ambiguous.",
	"computer_open_application":   "Launch the unique name match once. Independently verify readiness.",
	"computer_verify_application": "Read-only readiness check for the launched application.",
	"computer_windows":            "List current windows in the desktop grant without changing focus.",
	"computer_observe":            "Read fresh controls in the selected window. Copy exact IDs.",
	"computer_documents":          "Start a new document or an edit by calling this with {} to discover documents and supported commands. Discovery alone changes nothing.",
	"computer_create_document":    "Create once with the observed command. Verify the new blank document.",
	"computer_insert_text":        "Insert at the observed collapsed caret. Preserve surrounding text.",
	"computer_replace_selection":  "Replace only the observed selection with exact requested text.",
	"computer_read_text":          "Read the active document independently. Follow page.next for omitted text.",
	"task_history":                "Read archived evidence at a listed reference and offset. Historical data is not a fresh observation.",
	"task_plan":                   "Record remaining steps for a compound request. A plan is not execution.",
	"task_find_tools":             "Search additional service tools and integrations by capability. For installed apps, start with computer_applications {}.",
}

// New contracts derive mechanical checks at dispatch admission. Projection is
// still only a planning aid: references and host authority are revalidated.
func (b *browserRunTools) projectActionCoupledTools(task *agents.Task, tools []api.Tool) []api.Tool {
	refs := nativeModelReferences(task)
	if task.Config.ComputerScope != "desktop" {
		refs = nil // Selected-window tools use canonical observed IDs directly.
	}
	state, _ := documentState(task)
	documentIntent := nativeDocumentTaskIntent(task)
	pending := documentIntent && pendingDocumentReadback(task, state)
	controlPending := b.pendingNativeControlReadback(task)
	recoveryPending := nativeDocumentObservationRecoveryPending(task)
	matched, lookupErr := resolvedApplicationLookup(task)
	_, justSaved := agents.JustVerifiedDocumentSave(task)
	requestedSave := task.Config.CompactNativePlanning() && sameDocumentReadVerified(task, state.readStep) && justDiscoveredDocumentSave(task)
	saveReady := false
	if !pending && !recoveryPending && !controlPending && (agents.JustVerifiedDocumentEdit(task) || requestedSave) {
		for _, tool := range tools {
			saveReady = saveReady || tool.Function.Name == execution.SaveDocumentTool
		}
	}
	lastAction, lastPlan, catalogStep := 0, lastNativePlanStep(task), 0
	for _, step := range task.Steps {
		if step.Type == "action" {
			lastAction = step.ID
			if step.ID > task.Config.ComputerStepOffset && step.ToolName == "computer_applications" {
				catalogStep = step.ID
			}
		}
	}
	var result []api.Tool
	for _, tool := range tools {
		name := tool.Function.Name
		if saveReady && requestedSave && name == "computer_create_document" {
			continue // A freshly read source is already selected for the requested save.
		}
		if justSaved && (name == execution.SaveDocumentTool || name == "computer_observe" || name == "computer_documents" || name == "computer_windows") {
			continue // Explicit discovery, a correction or later work restores these tools.
		}
		if saveReady && (name == "computer_observe" || name == "computer_documents") {
			// The active editor has just been independently inspected. A user
			// correction restores the ordinary menu. Explicit discovery remains
			// available immediately for compound requests needing another look.
			continue
		}
		if task.Config.CompactNativePlanning() && name == execution.SaveDocumentTool {
			tool.Function.Description = "Create a new .txt copy in the approved folder from the independently read editor document. Use only when the user requests saving. The result verifies the file."
			tool.Function.Parameters = map[string]any{"type": "object", "additionalProperties": false, "required": []string{"name", "read_step"}, "properties": map[string]any{
				"name":      map[string]any{"type": "string", "minLength": 1, "maxLength": 180, "description": "User's chosen basename with .txt extension. Ask if the name is missing."},
				"read_step": map[string]any{"type": "integer", "const": state.readStep},
			}}
		}
		if task.Config.CompactNativePlanning() && name == applicationSearchTool && catalogStep > 0 {
			tool = applicationSearchSchema()
			tool.Function.Parameters["properties"].(map[string]any)["catalog_step"] = map[string]any{"type": "integer", "const": catalogStep}
		}
		if !documentIntent && nativeDocumentOnlyToolName(name) {
			continue
		}
		if recoveryPending && !nativeDocumentRecoveryToolAllowed(name) && strings.HasPrefix(name, "computer_") {
			continue
		}
		// Discovery availability is not a selection of the document protocol.
		// Keep observation available until typed document state exists; otherwise
		// merely negotiating a provider would force browser work into it.
		if controlPending && (name == "task_history" || name == "task_plan" || name == "task_expectations" || (strings.HasPrefix(name, "computer_") && name != "computer_observe" && name != "computer_verify" && name != "computer_verify_checked" && name != "computer_inspect_control" && name != "computer_find_controls")) {
			continue
		}
		if pending && (name == "task_history" || name == "task_plan" || name == "task_expectations" || (strings.HasPrefix(name, "computer_") && name != "computer_documents" && name != "computer_read_text")) {
			continue
		}
		if name == "task_expectations" {
			// Read-only requested content checks remain available. Mechanical
			// mutation checks are derived instead of adding a metadata round trip.
			if task.Config.CompactNativePlanning() && sameDocumentReadVerified(task, state.readStep) {
				continue
			}
			var ok bool
			tool, ok = b.projectReadOnlyNativeExpectations(task, tool)
			if !ok {
				continue
			}
		}
		if name == "task_plan" && lastPlan > lastAction {
			continue
		}
		if name == "task_history" {
			var ok bool
			tool, ok = projectNeededHistory(task, tool, !desktopSelected(task))
			if !ok {
				continue
			}
		}
		if name == "computer_documents" && nativeDocumentControlFallback(task) {
			continue
		}
		if name == "computer_open_application" {
			if lookupErr != nil || len(agents.PendingApplicationLaunches(task)) != 0 {
				continue
			}
			verified := false
			for _, id := range agents.VerifiedApplications(task) {
				verified = verified || id == matched
			}
			if verified {
				continue
			}
			tool.Function.Parameters = map[string]any{"type": "object", "additionalProperties": false, "required": []string{"application_id"}, "properties": map[string]any{"application_id": map[string]any{"type": "string", "const": modelReference(refs, matched)}}}
		}
		if documentMutationTool(name) && (name != "computer_replace_text" || state.step > 0) {
			if state.step == 0 {
				continue
			}
			fixed := func(v string) map[string]any { return map[string]any{"type": "string", "const": v} }
			properties := map[string]any{}
			required := []string{"observation_id"}
			if name == "computer_create_document" {
				if !nativeCreationCanAdvance(task, state) {
					continue
				}
				commands := []string{}
				for _, command := range state.inventory.Commands {
					commands = append(commands, command.ID)
				}
				if len(commands) == 0 {
					continue
				}
				properties["observation_id"], properties["command"] = fixed(state.inventory.Observation.ID), map[string]any{"type": "string", "enum": commands}
				required = append(required, "command")
				tool.Function.Description = "Create one fresh blank document using the observed command. The harness records its mechanical check before dispatch. Never clear an existing document; inspect documents and read the new document afterwards."
			} else {
				if !nativeEditCanAdvance(task, state) || !documentEditCapability(state, name) {
					continue
				}
				properties["observation_id"], properties["document"], properties["snapshot"] = fixed(state.read.Binding.Observation), fixed(state.read.Binding.Document), fixed(state.read.Snapshot)
				properties["text"] = map[string]any{"type": "string", "maxLength": computer.MaxDocumentInputBytes}
				required = append(required, "document", "snapshot", "text")
				tool.Function.Description = "Perform the requested " + documentEditModeForTool(name) + " once on the independently read document. The harness binds its mechanical check before dispatch. Preserve exact requested text; inspect documents and independently read back after input. Never repeat uncertain input."
				if task.Config.CompactNativePlanning() && name == "computer_replace_text" {
					tool.Function.Description = "Replace the whole independently read document with the corrected text once. Preserve unrelated content and verify."
				}
			}
			tool.Function.Parameters = map[string]any{"type": "object", "additionalProperties": false, "required": required, "properties": properties}
		}
		if name == "computer_verify" || name == "computer_verify_checked" {
			kind, exists := "control_text_equals", false
			if name == "computer_verify_checked" {
				kind = "control_checked_equals"
			}
			if task.Workflow != nil {
				for _, check := range b.AssessWorkflow(task) {
					exists = exists || (check.Expectation.Kind == kind && check.Binding != nil && check.State != "verified")
				}
			}
			if !exists {
				continue
			}
			if controlPending {
				var ok bool
				tool, ok = b.projectPendingControlReadback(task, tool, kind, refs)
				if !ok {
					continue
				}
			}
		}
		result = append(result, tool)
	}
	if task.Config.CompactNativePlanning() && state.step == 0 && !pending && !controlPending && !recoveryPending {
		if view, ok := currentNativeControlView(task); ok {
			return projectObservedDocumentDiscovery(view, result, refs)
		}
	}
	return result
}

// A fresh host view can guide the next choice without reading a document or
// inferring authority from its title. A document-like role only ranks existing
// options: ordinary fields, refresh and explicit user steering stay available.
func projectObservedDocumentDiscovery(view computer.NativeView, offered []api.Tool, refs map[string]string) []api.Tool {
	result := offered[:0]
	documents := -1
	for _, tool := range offered {
		switch tool.Function.Name {
		case "computer_documents":
			documents = len(result)
		case "computer_replace_text":
			var possible bool
			tool, possible = observedControlToolReferences(view, tool, refs)
			if !possible {
				continue
			}
		}
		result = append(result, tool)
	}
	if documents > 0 && observedEditorCandidate(view) {
		discover := result[documents]
		copy(result[1:documents+1], result[:documents])
		result[0] = discover
	}
	return result
}

func observedEditorCandidate(view computer.NativeView) bool {
	editor := false
	for _, element := range view.Elements {
		switch strings.ToLower(element.Role) {
		case "document", "document text", "axdocument", "axtextarea":
			editor = true
		default:
			if element.Writable {
				return false // Leave an ordinary form's control menu first.
			}
		}
	}
	return editor
}
