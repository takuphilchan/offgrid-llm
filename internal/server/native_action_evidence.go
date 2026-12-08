package server

import (
	"encoding/json"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
)

// Stored state flags do not establish historical verification. Rebuild it from
// the successful source call and the later independent observation on each
// assessment. Source IDs come from the runner, never model-supplied evidence.
func derivedActionStep(task *agents.Task, check *agents.OutcomeCheck) int {
	if !agents.UsesNativeActionContract(task) || check.ActionDerivedCallID == "" || task.Config.ComputerStepOffset < 0 || task.Config.ComputerStepOffset > len(task.Steps) {
		return 0
	}
	for index := task.Config.ComputerStepOffset; index < len(task.Steps); index++ {
		s := task.Steps[index]
		if s.CallID != check.ActionDerivedCallID {
			continue
		}
		if s.ID != index+1 || s.Type != "action" {
			return 0
		}
		e := check.Expectation
		switch e.Kind {
		case "submitted_view_read":
			var a struct {
				Observation string `json:"observation_id"`
				Element     string `json:"element"`
				Shortcut    string `json:"shortcut"`
			}
			if s.ToolName == "computer_shortcut" && closedActionArguments([]byte(s.ToolArgs), &a, "observation_id", "element", "shortcut") && a.Element == e.Element && a.Shortcut == "enter" {
				return s.ID
			}
		case "document_window_returned", "window_selected":
			var a struct {
				Target string `json:"target_id"`
			}
			if s.ToolName == "computer_focus_window" && closedActionArguments([]byte(s.ToolArgs), &a, "target_id") && a.Target == e.TargetID {
				return s.ID
			}
		case "application_open":
			var a struct {
				Application string `json:"application_id"`
			}
			if s.ToolName == "computer_open_application" && json.Unmarshal([]byte(s.ToolArgs), &a) == nil && a.Application == e.ApplicationID {
				return s.ID
			}
		case "document_blank", "document_edit_matches":
			a, valid := decodeDocumentEditArguments(s.ToolName, []byte(s.ToolArgs))
			if valid && e.Kind == "document_blank" && s.ToolName == "computer_create_document" && a.Command == e.Command {
				return s.ID
			}
			if valid && e.Kind == "document_edit_matches" && documentEditModeForTool(s.ToolName) == e.EditMode && a.Document == e.Document && a.Snapshot == e.Snapshot && a.Text != nil && e.Text != nil && *a.Text == *e.Text {
				return s.ID
			}
		case "control_text_equals", "control_checked_equals":
			var a struct {
				Observation string  `json:"observation_id"`
				Element     string  `json:"element"`
				Text        *string `json:"text"`
				Checked     *bool   `json:"checked"`
			}
			if json.Unmarshal([]byte(s.ToolArgs), &a) != nil || check.Binding == nil || a.Observation != check.Binding.Observation || a.Element != e.Element {
				return 0
			}
			if s.ToolName == "computer_replace_text" && e.Kind == "control_text_equals" && a.Text != nil && e.Text != nil && *a.Text == *e.Text {
				return s.ID
			}
			if s.ToolName == "computer_set_checked" && e.Kind == "control_checked_equals" && a.Checked != nil && e.Checked != nil && *a.Checked == *e.Checked {
				return s.ID
			}
		}
		return 0
	}
	return 0
}

// Enter only establishes dispatch. An independent view of the same surface
// after Enter is needed to report what appeared, including an empty results page.
func assessSubmittedView(t *agents.Task, check *agents.OutcomeCheck, submitStep int) {
	var args struct {
		Observation string `json:"observation_id"`
	}
	_ = json.Unmarshal([]byte(t.Steps[submitStep-1].ToolArgs), &args)
	before := *t
	before.Steps = t.Steps[:submitStep-1]
	source, err := savedDiscoveryView(&before, args.Observation)
	if err != nil || source.Observation.Target.ID != check.Expectation.TargetID {
		return
	}
	for i := submitStep; i < len(t.Steps); i++ {
		step := t.Steps[i]
		if step.ID != i+1 {
			return
		}
		if step.Type == "task_metadata" || step.Type == "rejected" || step.Type == "completion_rejected" {
			continue
		}
		if step.Type != "action" || step.ToolName != "computer_observe" {
			return
		}
		var view computer.NativeView
		if decodeNativeModelResult(step.ToolResult, &view) && view.Observation.ID != source.Observation.ID && view.Observation.Sequence > source.Observation.Sequence && view.Observation.Validate(source.Observation.Target, step.Timestamp) == nil {
			verifyOutcome(check, []int{submitStep, step.ID}, step.Timestamp)
		}
		return
	}
}

// Bind focus to the full OS identity from the inventory that supplied its ID.
// Indexes and window captions may be reused when applications restart.
func listedWindow(t *agents.Task, end int, id string) (computer.DesktopSurface, bool) {
	if end <= len(t.Steps) && t.Config.ComputerStepOffset >= 0 {
		for i := end - 1; i >= t.Config.ComputerStepOffset; i-- {
			step := t.Steps[i]
			if step.Type == "task_metadata" || step.Type == "rejected" {
				continue
			}
			if step.ID == i+1 && step.Type == "action" && step.ToolName == "computer_windows" {
				if surfaces, ok := computer.ReadDesktopSurfaces(step.ToolResult); ok {
					for _, surface := range surfaces {
						if surface.Identity.ID == id && surface.Identity.Driver == t.Config.ComputerDriver {
							return surface, true
						}
					}
				}
			}
			break
		}
	}
	return computer.DesktopSurface{}, false
}

func assessSelectedWindow(t *agents.Task, check *agents.OutcomeCheck, focusStep int) {
	expected, ok := listedWindow(t, focusStep-1, check.Expectation.TargetID)
	if !ok {
		return
	}
	for i := focusStep; i < len(t.Steps); i++ {
		step := t.Steps[i]
		if step.Type == "task_metadata" || step.Type == "rejected" {
			continue
		}
		if step.ID != i+1 || step.Type != "action" {
			return
		}
		var observation computer.ControlObservation
		switch step.ToolName {
		case "computer_observe":
			var view computer.NativeView
			if !decodeNativeModelResult(step.ToolResult, &view) {
				return
			}
			observation = view.Observation
		case "computer_verify_application":
			var evidence computer.ApplicationEvidence
			if !decodeNativeModelResult(step.ToolResult, &evidence) || !evidence.Verified || evidence.Target == nil || *evidence.Target != expected.Identity || evidence.Application != expected.Application || evidence.View == nil {
				return
			}
			observation = evidence.View.Observation
		case "computer_documents":
			var docs computer.DocumentInventory
			if !decodeNativeModelResult(step.ToolResult, &docs) || !docs.Complete {
				if isUnavailableDocumentCapability(step) {
					continue
				}
				return
			}
			observation = docs.Observation
		default:
			return
		}
		if observation.Validate(expected.Identity, step.Timestamp) == nil {
			verifyOutcome(check, []int{focusStep, step.ID}, step.Timestamp)
		}
		return
	}
}
