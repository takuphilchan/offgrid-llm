package agents

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func validConversationDecision(d *api.ConversationDecision) bool {
	if d != nil && d.Application != "" && (d.Kind != "new_work" || !validProfileText(d.Application, 256, true) || strings.ContainsAny(d.Application, "\r\n")) {
		return false
	}
	return d != nil && (d.Kind == "new_work" && d.InstructionVersion == 0 && validProfileText(d.ExpectedResult, 4096, true) || d.ExpectedResult == "" && (d.Kind == "answered" && d.InstructionVersion == 0 || d.Kind == "correction" && d.InstructionVersion > 0))
}

func validateConversationDecision(entry *api.ConversationInboxEntry, d *api.ConversationDecision) error {
	if sourceOnlyConversationInput(entry.Input) && (d == nil || d.Kind != "answered") {
		return ErrControlCommand
	}
	if !validConversationDecision(d) || d.Kind == "correction" && entry.WorkID == "" ||
		d.Kind == "answered" && (entry.Input.Intent == "correction" || entry.Input.Intent == "new_work" || entry.Input.Intent == "answer") ||
		d.Kind == "new_work" && (entry.Input.Intent == "correction" || entry.Input.Intent == "answer") {
		return ErrControlCommand
	}
	return nil
}

func offersConversationApplication(task *Task) bool {
	pinned := task.Config.ConversationConfiguration
	return pinned != nil && pinned.Restrictions.ComputerScope != "" && pinned.Restrictions.ComputerApprovalMode != "" &&
		(pinned.Restrictions.Computer == nil || *pinned.Restrictions.Computer) && (pinned.Profile == nil || pinned.Profile.Settings.Computer)
}

func conversationDecisionTool(task *Task) api.Tool {
	tool := api.Tool{Type: "function", Function: api.FunctionDef{
		Name:        "conversation_decide",
		Description: "Hand a requested device action or other distinct work to OffGrid: kind new_work, instruction_version 0, expected_result describing what to verify. The work receives the exact user request and authorized context. For a change to focused work use correction and its recorded instruction_version. Answer ordinary chat and how-to questions directly. A decision queues work for the service; it grants no host access. Finish the reply without polling or claiming the action happened. Never start new work to renew a budget or resume stopped work.",
		Parameters: map[string]interface{}{"type": "object", "additionalProperties": false, "required": []string{"kind", "instruction_version"}, "properties": map[string]interface{}{
			"kind":                map[string]interface{}{"type": "string", "enum": []string{"answered", "correction", "new_work"}},
			"instruction_version": map[string]interface{}{"type": "integer", "minimum": 0, "description": "Current focused work instruction version for correction; zero for new_work or answered."},
			"expected_result":     map[string]interface{}{"type": "string", "maxLength": 4096, "description": "Required only for new_work: the expected outcome and evidence. This is a proposed acceptance condition, not an authority grant."},
		}},
	}}
	if offersConversationApplication(task) {
		properties := tool.Function.Parameters["properties"].(map[string]any)
		properties["application"] = map[string]any{"type": "string", "minLength": 1, "maxLength": 256, "description": "For new_work starting in an installed app, name the app whose access the task needs first. Omit for how-to questions, files alone, live lookups and managed browsing."}
	}
	return tool
}

// Queue the same request a worker could have proposed on its first decision.
// Its normal authorization path pauses for the host. Selection, launch and
// editing remain later, independently checked operations.
func queueProposedApplication(task *Task, tools []api.Tool) bool {
	cp := task.Checkpoint
	application := cp.ProposedApplication
	cp.ProposedApplication = ""
	if application == "" || task.InstructionVersion != 1 || len(task.PendingInstructions) != 0 || len(task.Steps) != 0 ||
		task.WorkID == "" || task.ParentID != "" || task.Config.RestrictComputer || !task.Config.ComputerAccessOnDemand ||
		task.Config.ComputerSession != "" || task.Config.RequestedComputerScope == "" || task.Config.RequestedComputerApprovalMode == "" {
		return false
	}
	const request = "request_computer_access"
	if !slices.ContainsFunc(tools, func(tool api.Tool) bool { return tool.Function.Name == request }) {
		return false
	}
	args, _ := json.Marshal(map[string]string{"mode": "app", "target": application, "url": ""})
	call := api.ToolCall{ID: "call-" + runID(), Type: "function", Function: api.FunctionCall{Name: request, Arguments: string(args)}}
	cp.Calls = []api.ToolCall{call}
	cp.Messages = append(cp.Messages, api.ChatMessage{Role: "assistant", ToolCalls: []api.ToolCall{call}})
	return true
}

func (r *Runner) prepareConversationDecision(task *Task, arguments string) (string, error) {
	if task.ConversationTurn == nil || task.Origin == nil || task.Status != TaskRunning {
		return "", ErrControlCommand
	}
	var decision api.ConversationDecision
	if err := decodeRuntimeArguments(arguments, &decision); err != nil {
		return "", err
	}
	scope := ControlScope{task.Origin.Workspace, task.Actor}
	entry, err := r.manager.ConversationInput(scope, task.Origin.Conversation, task.ConversationTurn.InputID)
	if err != nil {
		return "", err
	}
	if entry.RunID != task.ID || entry.State != "processing" || entry.AppliedAt != nil {
		return "", ErrRunConflict
	}
	if err = validateConversationDecision(entry, &decision); err != nil {
		return "", &runtimeArgumentError{cause: err}
	}
	if decision.Application != "" && !offersConversationApplication(task) {
		return "", &runtimeArgumentError{cause: ErrControlCommand}
	}
	if previous := task.ConversationTurn.Decision; previous != nil && *previous != decision {
		return "", fmt.Errorf("this input already has a recorded decision")
	}
	if decision.Kind == "correction" {
		work, err := r.manager.WorkItem(scope, entry.WorkID)
		if err != nil {
			return "", err
		}
		if work.InstructionVersion != decision.InstructionVersion {
			return "", fmt.Errorf("focused work instruction version changed; this correction has not been recorded")
		}
		root, found := r.manager.GetTask(work.RunID)
		if !found || root.Actor != scope.Actor {
			return "", ErrControlNotFound
		}
		if err = r.checkSourceAccess(root); err != nil {
			return "", err
		}
	}
	// The runtime's normal persist commits this proposal and its tool receipt
	// together. No work mutation occurs before that transaction succeeds.
	task.ConversationTurn.Decision = &decision
	data, _ := json.Marshal(map[string]any{"recorded": true, "applied": false, "state": "pending", "decision": decision})
	return string(data), nil
}

// ApplyConversationDecision consumes only completed foreground decisions. It
// never generates, dispatches a tool, or resumes interrupted execution. The
// incorporation transaction rechecks identity, ordering and graph quiescence.
func (r *Runner) ApplyConversationDecision(scope ControlScope, conversation, input string) (*api.ConversationInboxEntry, error) {
	entry, err := r.manager.ConversationInput(scope, conversation, input)
	if err != nil {
		return nil, err
	}
	if entry.State != "responded" || entry.RunStatus != TaskCompleted || entry.Decision == nil {
		return nil, ErrRunConflict
	}
	task, ok := r.manager.GetTask(entry.RunID)
	if !ok || task.Actor != scope.Actor || task.ConversationTurn == nil || task.ConversationTurn.InputID != input || task.Origin == nil || task.Origin.Workspace != scope.Workspace || task.Origin.Conversation != conversation {
		return nil, ErrControlNotFound
	}
	if err = r.checkSourceAccess(task); err != nil {
		return nil, err
	}
	return r.IncorporateConversationInput(scope, conversation, input, entry.RunID, entry.Decision.Kind, conversationDecisionVersion(entry))
}

func conversationDecisionVersion(entry *api.ConversationInboxEntry) uint64 {
	if entry.RevalidatedAt != nil {
		return entry.RevalidatedInstructionVersion
	}
	return entry.Decision.InstructionVersion
}
