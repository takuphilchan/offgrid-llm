package agents

// JustVerifiedDocumentEdit identifies one planning decision immediately after
// an independent read verified the current action-bound edit. Earlier checks
// and reads in the transcript cannot label a new request or a changed target.
// Any intervening inspection, discovery or plan gets its normal next menu.
func JustVerifiedDocumentEdit(task *Task) bool {
	return task != nil && task.Config.CompactNativePlanning() && VerifiedDocumentEditAt(task, len(task.Steps)-1)
}

// VerifiedDocumentEditAt checks the read-back and the user's latest correction
// at a particular point, including when a later discovery invalidates selection.
func VerifiedDocumentEditAt(task *Task, index int) bool {
	if task == nil || task.Workflow == nil || !UsesNativeActionContract(task) || task.Config.ComputerStepOffset < 0 ||
		index < task.Config.ComputerStepOffset || index >= len(task.Steps) {
		return false
	}
	step := task.Steps[index]
	if step.Type != "action" || step.ToolName != "computer_read_text" || step.ID != index+1 {
		return false
	}
	for _, check := range task.Workflow.Checks {
		evidence := check.EvidenceSteps
		if check.State != "verified" || check.Expectation.Kind != "document_edit_matches" || check.ActionDerivedCallID == "" || len(evidence) < 3 || evidence[len(evidence)-1] != step.ID {
			continue
		}
		actionID := evidence[len(evidence)-2]
		if actionID <= task.Config.ComputerStepOffset || actionID >= step.ID || task.Steps[actionID-1].CallID != check.ActionDerivedCallID {
			continue
		}
		// A correction can arrive between input and mechanical read-back.
		// The old input remains verified but no longer sets the user's next goal.
		n := len(task.Instructions)
		return n == 0 || task.Instructions[n-1].At.Before(task.Steps[actionID-1].Timestamp)
	}
	return false
}

// Host bindings and digests are execution/evidence state, not model arguments.
// Preserve full durable checks; project only intent, progress and saved step
// references into each model call. This avoids repeating opaque hashes every turn.
func modelWorkflowChecks(task *Task) any {
	if task.Workflow.Version != DocumentWorkflowEvidenceVersion {
		return task.Workflow.Checks
	}
	type checkView struct {
		Expectation OutcomeExpectation `json:"expectation"`
		State       string             `json:"state"`
		Reason      string             `json:"reason,omitempty"`
		Evidence    []int              `json:"evidence_steps,omitempty"`
	}
	checks := make([]checkView, 0, len(task.Workflow.Checks))
	for _, check := range task.Workflow.Checks {
		expectation := check.Expectation
		if task.Config.CompactNativePlanning() && check.ActionDerivedCallID != "" {
			// The model already has user intent and the current observed stage.
			// Avoid duplicating a potentially 16 KB text argument or snapshot ID.
			expectation = OutcomeExpectation{ID: expectation.ID, Kind: expectation.Kind, ApplicationID: expectation.ApplicationID, Document: expectation.Document}
		}
		checks = append(checks, checkView{Expectation: expectation, State: check.State, Reason: check.Reason, Evidence: check.EvidenceSteps})
	}
	return checks
}
