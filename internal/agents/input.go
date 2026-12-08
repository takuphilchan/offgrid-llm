package agents

// This module owns durable interruptions. Transport adapters may request input,
// but neither a model proposal nor a UI callback grants execution authority.
import (
	"encoding/json"
	"fmt"
	"time"

	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

type InputRequest struct {
	PreviousSession string `json:"previous_session,omitempty"`
	ID              string `json:"id"`
	CallID          string `json:"call_id"`
	Kind            string `json:"kind"`
	Mode            string `json:"mode"`
	Target          string `json:"target"`
	URL             string `json:"url,omitempty"`
}

// InputRequired is a pre-dispatch interruption, never an execution result.
type InputRequired struct{ Request InputRequest }

func (e *InputRequired) Error() string { return "Task needs local computer access" }

// A scoped browser grant can only satisfy a browser interruption. Desktop
// preferences govern native sessions and never confer browser authority.
func ComputerGrantMatches(requested, mode, driver string, desktop bool) bool {
	if mode == "browser" || driver == "browser" {
		return mode == "browser" && driver == "browser" && !desktop
	}
	if mode != "app" && mode != "desktop" {
		return false
	}
	switch requested {
	case "desktop":
		return desktop
	case "selected_window":
		return !desktop && mode == "app"
	default:
		return requested == "" && (mode == "app" || desktop)
	}
}

// ResolveComputerInput attaches a host-consented session to the existing task.
// The caller must validate ownership, driver, policy and reserve that session.
// A repeated resolution returns the saved snapshot without appending messages.
func (r *Runner) ResolveComputerInput(id, actor, inputID string, config AgentConfig) (*Task, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closing {
		return nil, ErrRunConflict
	}
	if _, active := r.active[id]; active {
		return nil, ErrRunConflict
	}
	task, err := r.manager.updateTask(id, func(task *Task) error {
		if task.Actor != actor {
			return ErrTaskNotFound
		}
		if task.AdmissionHeld {
			return ErrRunConflict
		}
		if inputID != "" && task.ResolvedInputID == inputID && task.Config.ComputerSession == config.ComputerSession {
			return nil
		}
		cp := task.Checkpoint
		input := task.PendingInput
		if inputID == "" || task.Status != TaskInput || input == nil || input.ID != inputID || input.Kind != "computer" || cp == nil || cp.ExecutingCall != "" || config.ComputerSession == "" || config.ComputerDriver == "" || config.ComputerApprovalMode == "" {
			return ErrRunConflict
		}
		initial := task.Config.RequestedComputerScope == "desktop" && input.Mode == "desktop" && input.CallID == "" && len(cp.Calls) == 0 && cp.Iteration == 0
		if !initial && (len(cp.Calls) != 1 || cp.Calls[0].ID != input.CallID) {
			return ErrRunConflict
		}
		if task.Config.RequestedComputerScope != config.RequestedComputerScope || !ComputerGrantMatches(task.Config.RequestedComputerScope, input.Mode, config.ComputerDriver, config.ComputerScope == "desktop") {
			return ErrRunConflict
		}
		if len(cp.Messages) == 0 || cp.Messages[0].Role != "system" {
			return fmt.Errorf("invalid task checkpoint")
		}
		if task.Config.RequestedComputerApprovalMode != config.RequestedComputerApprovalMode || (task.Config.RequestedComputerApprovalMode != "" && task.Config.RequestedComputerApprovalMode != config.ComputerApprovalMode) {
			return ErrRunConflict
		}
		toolName := ""
		result, _ := json.Marshal(map[string]string{"status": "access_granted", "driver": config.ComputerDriver, "next": "This confirms access only: the original operation has NOT executed and no file contents or directory listing were returned. Inspect the selected target using the observation tool before any action. Use only the tools now provided."})
		config.SystemPrompt = config.WithProfileIdentity(config.SystemPrompt)
		cp.Messages[0].Content = config.SystemPrompt
		if !initial {
			call := cp.Calls[0]
			toolName = call.Function.Name
			cp.Messages = append(cp.Messages, api.ChatMessage{Role: "tool", ToolCallID: call.ID, Name: call.Function.Name, Content: string(result)})
		}
		cp.Calls = nil
		// Attaching access resolves its own rejected request, not an unrelated
		// write, read or workflow obligation retained from earlier work.
		if !initial && toolName == "request_computer_access" && cp.ProposalTool == toolName && cp.NativeReadRepair == nil && !cp.WorkflowEditPending && !cp.PreEffectRepair {
			cp.ProposalRepairs = 0
			cp.ProposalUnresolved = false
			cp.ProposalTool = ""
		}
		task.Steps = append(task.Steps, Step{ID: len(task.Steps) + 1, Type: "input_resolved", ToolName: toolName, ToolResult: string(result), Timestamp: time.Now().UTC()})
		config.ComputerStepOffset = len(task.Steps)
		task.LastAccess = input
		task.ComputerSessionExpired = false
		task.Config, task.PendingInput, task.ResolvedInputID = config, nil, inputID
		if err := initializeWorkflow(task); err != nil {
			return err
		}
		task.Status, task.Error, task.ErrorCode = TaskPending, "", ""
		if !initial && toolName == "request_computer_access" && task.ParentID == "" {
			return r.manager.acceptRootModelProgress(r.manager.tasks[id], task)
		}
		return nil
	})
	if err == nil {
		r.observe(task)
	}
	return task, err
}
