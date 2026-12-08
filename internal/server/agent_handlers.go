package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/inference"
	"github.com/takuphilchan/offgrid-llm/internal/users"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func (s *Server) agentActor(r *http.Request) string {
	if s.config != nil && s.config.RequireAuth {
		return users.GetUserID(r)
	}
	return "local-admin"
}

func (s *Server) callAgentModel(ctx context.Context, task *agents.Task, messages []api.ChatMessage, tools []api.Tool) (*api.ChatCompletionResponse, error) {
	if err := s.scheduledTaskAccess(ctx, task, ""); err != nil {
		return nil, err
	}
	if task.Config.TextOnlyInference {
		return s.callNativeTextAgent(ctx, task, messages, tools, nil)
	}
	lease, err := s.acquireInferenceLease(ctx, task.Model, s.taskContextWindow(task), nil)
	if err != nil {
		return nil, err
	}
	defer lease.Release()
	messages, err = s.attachTransientComputerCapture(task, messages)
	if err != nil {
		return nil, err
	}
	temperature := float32(task.Config.Temperature)
	maxTokens := task.Config.MaxTokens
	request := &api.ChatCompletionRequest{Model: task.Model, Messages: messages, Tools: tools, ToolChoice: "auto", Temperature: &temperature, MaxTokens: &maxTokens}
	if err := s.configureAgentRequest(ctx, request, task); err != nil {
		return nil, err
	}
	var response *api.ChatCompletionResponse
	err = lease.Run(ctx, func(ctx context.Context) error {
		var callErr error
		response, callErr = s.engine.ChatCompletion(ctx, request)
		return callErr
	})
	if err == nil {
		err = validateAgentDecision(task, request, response)
	}
	return response, err
}

// Native text jobs use the same qualified package selector and provider
// scheduler as ordinary Chat. A persisted text-only job must never fall back
// to llama.cpp or gain tool authority if its native runtime disappears.
func (s *Server) callNativeTextAgent(ctx context.Context, task *agents.Task, messages []api.ChatMessage, tools []api.Tool, onDelta func(string) error) (*api.ChatCompletionResponse, error) {
	if len(tools) != 0 || task.ParentID != "" || task.Config.ComputerSession != "" || task.Config.RequestedComputerScope != "" || len(task.Config.NativeExpectations) != 0 || len(task.Config.AllowedTools) != 0 || len(task.Config.AllowedCapabilities) != 0 || len(task.Config.DelegateProfiles) != 0 {
		return nil, errors.New("native text job cannot use tools, delegates, or computer access")
	}
	if isEndpointModel(task.Model) {
		ctx = withEndpointActor(ctx, task.Actor)
	}
	descriptor, selected, err := s.selectNativeChat(ctx, task.Model)
	if err != nil {
		return nil, err
	}
	if !selected {
		return nil, errors.New("pinned native text runtime is unavailable")
	}
	maxTokens := task.Config.MaxTokens
	request := &api.ChatCompletionRequest{Model: task.Model, Messages: messages, MaxTokens: &maxTokens}
	result, err := inference.GenerateNativeTextChat(ctx, s.providerScheduler, descriptor, task.Config.ContextWindow, request, onDelta)
	if err != nil {
		return nil, err
	}
	if err := inference.ValidateToolDecision(request, result.Response); err != nil {
		return nil, err
	}
	return result.Response, nil
}

func writeAgentError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, agents.ErrTaskNotFound):
		writeError(w, "Agent run not found", http.StatusNotFound)
	case errors.Is(err, agents.ErrRunConflict):
		writeError(w, "Run state changed or approval expired. Refresh the run before continuing.", http.StatusConflict)
	default:
		log.Printf("Agent execution: %v", err)
		writeError(w, "Agent execution or storage is unavailable. Inspect the run status and service logs before retrying.", http.StatusServiceUnavailable)
	}
}

// A persisted run may exist even when admission or execution failed. Include
// its identity so callers inspect it rather than creating duplicate work.
func (s *Server) writeAgentRunError(w http.ResponseWriter, r *http.Request, task *agents.Task, err error) {
	if task == nil {
		writeAgentError(w, err)
		return
	}
	if s.rejectUnavailableTask(w, r, task) {
		return
	}
	status := http.StatusServiceUnavailable
	if errors.Is(err, agents.ErrRunConflict) {
		status = http.StatusConflict
	}
	log.Printf("Agent run %s: %v", task.ID, err)
	response := taskResponse(task)
	if task.Error == "" {
		response["error"] = "Run could not continue. Inspect its saved state before retrying."
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(response)
}

func taskResponse(task *agents.Task) map[string]any {
	steps := task.Steps
	if steps == nil {
		steps = []agents.Step{}
	}
	response := map[string]any{"task_id": task.ID, "run_id": task.ID, "status": task.Status, "output": task.Result, "steps": steps, "pending_approval": task.PendingApproval}
	if task.WorkID != "" {
		response["work_id"] = task.WorkID
	}
	response["can_recover_execution"] = agents.CanRecoverExecution(task)
	response["archived_at"] = task.ArchivedAt
	response["progress"] = task.Progress
	response["response_preview_allowed"] = responsePreviewAllowed(task)
	if task.Config.Automation != nil {
		response["schedule"] = task.Config.Automation
	}
	if task.Origin != nil {
		response["origin"], response["admission_held"] = task.Origin, task.AdmissionHeld
	}
	if task.Workflow != nil {
		response["verification"] = task.Workflow
	}
	response["model"], response["pending_input"] = task.Model, task.PendingInput
	if task.Config.Execution != nil {
		response["execution"] = task.Config.Execution
		response["execution_workspace"] = task.Config.ExecutionWorkspace
	}
	if task.Config.Profile != nil {
		response["profile"] = map[string]any{"id": task.Config.Profile.ID, "revision": task.Config.Profile.Revision, "digest": task.Config.Profile.Digest, "name": task.Config.Profile.Settings.Name}
	}
	if task.Origin != nil && task.Config.ConversationConfiguration != nil {
		response["conversation_configuration"] = task.Config.ConversationConfiguration
	}
	response["instructions"] = task.Instructions
	response["instruction_version"], response["control_epoch"] = task.InstructionVersion, task.ControlEpoch
	response["pending_instructions"] = task.PendingInstructions
	response["last_access"] = task.LastAccess
	response["plan"], response["context"] = task.Plan, task.Context
	if usage := taskResourceUsage(task); usage != nil {
		response["resource_usage"] = usage
	}
	response["artifacts"] = taskArtifacts(task)
	response["parent_id"], response["children"] = task.ParentID, task.ChildHistory
	response["can_steer"] = agents.CanSteerTask(task)
	if outcome := agents.TaskOutcome(task); outcome != "" {
		response["outcome"] = outcome
	}
	if task.Config.RequestedComputerApprovalMode != "" {
		response["requested_computer_approval_mode"] = task.Config.RequestedComputerApprovalMode
	}
	if task.Config.RequestedComputerScope != "" {
		response["requested_computer_scope"] = task.Config.RequestedComputerScope
	}
	if task.Config.ComputerScope != "" {
		response["computer_scope"] = task.Config.ComputerScope
	}
	if task.Config.ComputerSession != "" {
		response["computer_session"] = task.Config.ComputerSession
		response["computer_approval_mode"] = task.Config.ComputerApprovalMode
		response["computer_expected_text"] = task.Config.ComputerExpectedText
		response["computer_session_expired"] = task.ComputerSessionExpired
	}
	response["started_at"] = task.StartedAt
	response["resumable"] = !task.AdmissionHeld && !task.ComputerSessionExpired && task.Checkpoint != nil && task.Checkpoint.ExecutingCall == "" && (task.Status == agents.TaskInterrupted || task.Status == agents.TaskPending || task.Status == agents.TaskWaiting)
	if task.Error != "" {
		response["error"] = task.Error
	}
	if task.ErrorCode != "" {
		response["error_code"] = task.ErrorCode
	}
	if task.Checkpoint != nil && task.Checkpoint.ExecutingCall != "" {
		response["uncertain_call_id"] = task.Checkpoint.ExecutingCall
		if len(task.Checkpoint.Calls) > 0 {
			call := task.Checkpoint.Calls[0]
			response["uncertain_call"] = map[string]any{"tool": call.Function.Name, "arguments": json.RawMessage(call.Function.Arguments)}
		}
	}
	return response
}

func (s *Server) agentContext(r *http.Request, async bool) context.Context {
	if !async {
		return r.Context()
	}
	if s.runtimeCtx != nil {
		return s.runtimeCtx
	}
	return context.Background()
}

func (s *Server) handleAgentRun(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, "Method not allowed", 405)
		return
	}
	var req struct {
		Prompt               string          `json:"prompt"`
		ComputerSession      string          `json:"computer_session"`
		ComputerExpectedText string          `json:"computer_expected_text"`
		Task                 string          `json:"task"`
		Model                string          `json:"model"`
		Style                string          `json:"style"`
		Stream               bool            `json:"stream"`
		Async                bool            `json:"async"`
		MaxIterations        int             `json:"max_iterations"`
		MaxSteps             int             `json:"max_steps"`
		SystemPrompt         string          `json:"system_prompt"`
		ApprovedTools        json.RawMessage `json:"approved_tools"`
		ApprovedToolCalls    json.RawMessage `json:"approved_tool_calls"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, "Invalid request", 400)
		return
	}
	if len(req.ApprovedTools) > 0 || len(req.ApprovedToolCalls) > 0 {
		writeError(w, "Preapproved tools are not accepted. Approve a pending call on its existing run ID.", 400)
		return
	}
	if req.Prompt == "" {
		req.Prompt = req.Task
	}
	if strings.TrimSpace(req.Prompt) == "" || req.Model == "" {
		writeError(w, "Prompt and model are required", 400)
		return
	}
	if s.agentRunner == nil {
		writeError(w, "Agent runtime unavailable", 503)
		return
	}
	if _, err := s.localChatMetadata(req.Model); err != nil {
		writeError(w, "Model not found", 404)
		return
	}
	config := agents.DefaultAgentConfig()
	if req.ComputerSession != "" {
		if len(req.ComputerExpectedText) > 1000 || (req.ComputerExpectedText != "" && strings.TrimSpace(req.ComputerExpectedText) == "") {
			writeError(w, "Optional expected page text must contain 1–1000 UTF-8 bytes, or be omitted for automatic page verification.", 400)
			return
		}
		if s.browserHub == nil || s.browserHub.Check(s.agentActor(r), req.ComputerSession, "") != nil {
			writeError(w, "Select an active, unused local application or browser session", 409)
			return
		}
		config.ComputerSession = req.ComputerSession
		mode, modeErr := s.browserHub.ApprovalMode(s.agentActor(r), req.ComputerSession)
		if modeErr != nil {
			writeError(w, "Selected computer session expired", 409)
			return
		}
		config.ComputerApprovalMode = string(mode)
		var driverErr error
		config.ComputerDriver, driverErr = s.browserHub.Driver(s.agentActor(r), req.ComputerSession)
		if driverErr != nil {
			writeError(w, "Selected computer session expired", 409)
			return
		}
		config.ComputerExpectedText = req.ComputerExpectedText
		config.ComputerVerification = "page-evidence-v1"
		if nativeComputerDriver(config.ComputerDriver) {
			if req.ComputerExpectedText != "" {
				writeError(w, "Page-text checks do not apply to native applications", 400)
				return
			}
			config.ComputerVerification = "native-evidence-v2"
		}
	}
	config.SystemPrompt, config.ReasoningStyle = req.SystemPrompt, req.Style
	if config.ComputerSession != "" {
		configureComputerTask(&config)
	}
	if req.Style != "" && req.Style != "react" && req.Style != "plan-execute" && req.Style != "cot" {
		writeError(w, "Unsupported agent style", http.StatusBadRequest)
		return
	}
	if req.MaxIterations == 0 {
		req.MaxIterations = req.MaxSteps
	}
	if req.MaxIterations != 0 {
		config.MaxIterations = req.MaxIterations
	}
	if config.MaxIterations < 1 || config.MaxIterations > 50 {
		writeError(w, "max_iterations must be between 1 and 50", 400)
		return
	}
	if config.ComputerSession != "" {
		if !s.reuseComputerToolCheck(r.Context(), req.Model, config.ComputerDriver, s.modelContextWindow(req.Model)) {
			check := s.checkComputerModelDriver(r.Context(), req.Model, config.ComputerDriver)
			if !check.Passed {
				status := http.StatusUnprocessableEntity
				if check.Retryable {
					status = http.StatusServiceUnavailable
				}
				writeJSON(w, status, computerCheckError(check))
				return
			}
		}
		// Vision is optional. Check an installed projector automatically once per
		// exact runtime/file set; failure disables capture without blocking the
		// structured browser workflow.
		if config.ComputerDriver == "browser" && !s.computerVisionReady(req.Model) {
			_ = s.checkComputerVision(r.Context(), req.Model)
		}
		if s.browserHub.Check(s.agentActor(r), config.ComputerSession, "") != nil {
			writeError(w, "Browser session expired during the model check; pair again", 409)
			return
		}
	}
	task, err := s.agentRunner.Create(strings.TrimSpace(req.Prompt), req.Model, s.agentActor(r), config)
	if err != nil {
		writeAgentError(w, err)
		return
	}
	if config.ComputerSession != "" {
		if err := s.browserHub.Reserve(s.agentActor(r), config.ComputerSession, task.ID); err != nil {
			stopped, stopErr := s.agentRunner.Stop(task.ID, s.agentActor(r), "cancel", "")
			if stopErr != nil {
				s.writeAgentRunError(w, r, task, stopErr)
				return
			}
			s.writeAgentRunError(w, r, stopped, agents.ErrRunConflict)
			return
		}
	}
	async := req.Async || req.Stream
	createdID := task.ID
	task, err = s.agentRunner.Continue(s.agentContext(r, async), createdID, s.agentActor(r), "start", "", async)
	if err != nil {
		if task == nil {
			task, _ = s.agentManager.GetTask(createdID)
		}
		s.writeAgentRunError(w, r, task, err)
		return
	}
	if req.Stream {
		s.streamAgentTask(w, r, task.ID)
		return
	}
	if s.rejectUnavailableTask(w, r, task) {
		return
	}
	w.Header().Set("Content-Type", "application/json")
	if async {
		w.WriteHeader(http.StatusAccepted)
	} else if task.Status == agents.TaskWaiting {
		w.WriteHeader(http.StatusConflict)
	}
	json.NewEncoder(w).Encode(taskResponse(task))
}

// All state changes refer to an existing run; no action accepts a new prompt or
// replacement tool arguments. Reloads and double clicks cannot replay old work.
func (s *Server) handleAgentTaskAction(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if s.agentRunner == nil {
		writeError(w, "Agent runtime unavailable", 503)
		return
	}
	if err := s.agentManager.StorageError(); err != nil {
		writeAgentError(w, err)
		return
	}
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/v1/agents/tasks/"), "/")
	if len(parts) < 1 || len(parts) > 2 || parts[0] == "" {
		writeError(w, "Not found", 404)
		return
	}
	id, actor := parts[0], s.agentActor(r)
	if len(parts) == 1 && r.Method == http.MethodDelete {
		if err := s.agentRunner.Delete(id, actor); err != nil {
			writeAgentError(w, err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]bool{"success": true})
		return
	}
	if len(parts) == 2 && parts[1] == "events" && r.Method == http.MethodGet {
		task, ok := s.agentManager.GetTask(id)
		if !ok || task.Actor != actor {
			writeAgentError(w, agents.ErrTaskNotFound)
			return
		}
		s.streamAgentTask(w, r, id)
		return
	}
	if len(parts) == 1 && r.Method == http.MethodGet {
		task, ok := s.agentManager.GetTask(id)
		if !ok || (task.Actor != actor && task.Actor != "") {
			writeAgentError(w, agents.ErrTaskNotFound)
			return
		}
		if s.rejectUnavailableTask(w, r, task) {
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(taskResponse(task))
		return
	}
	if r.Method != http.MethodPost || len(parts) != 2 {
		writeError(w, "Method not allowed", 405)
		return
	}
	var req struct {
		ApprovalID string `json:"approval_id"`
		CallID     string `json:"call_id"`
		Result     string `json:"result"`
		Async      bool   `json:"async"`
	}
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&req); err != nil {
		writeError(w, "Invalid run action", 400)
		return
	}
	var task *agents.Task
	var err error
	if parts[1] != "cancel" && parts[1] != "deny" {
		candidate, ok := s.agentManager.GetTask(id)
		if !ok || candidate.Actor != actor {
			writeAgentError(w, agents.ErrTaskNotFound)
			return
		}
		if s.rejectUnavailableTask(w, r, candidate) {
			return
		}
	}
	switch parts[1] {
	case "approve", "resume":
		task, err = s.agentRunner.Continue(s.agentContext(r, req.Async), id, actor, parts[1], req.ApprovalID, req.Async)
	case "deny", "cancel":
		task, err = s.agentRunner.Stop(id, actor, parts[1], req.ApprovalID)
	case "reconcile":
		task, err = s.agentRunner.Reconcile(id, actor, req.CallID, req.Result)
	default:
		writeError(w, "Unknown run action", 404)
		return
	}
	if err != nil {
		s.writeAgentRunError(w, r, task, err)
		return
	}
	if !s.taskKnowledgeAllowed(actor, task) {
		writeJSON(w, 202, map[string]any{"id": task.ID, "status": task.Status})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	if task.Status == agents.TaskRunning {
		w.WriteHeader(http.StatusAccepted)
	}
	json.NewEncoder(w).Encode(taskResponse(task))
}

func (s *Server) streamAgentTask(w http.ResponseWriter, r *http.Request, id string) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, "Streaming unavailable", 500)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Accel-Buffering", "no")
	ticker := time.NewTicker(250 * time.Millisecond)
	defer ticker.Stop()
	steps := 0
	lastPayload := ""
	lastSent := time.Now()
	controller := http.NewResponseController(w)
	defer controller.SetWriteDeadline(time.Time{})
	for {
		// Slow/disconnected viewers must not retain a blocked handler indefinitely.
		_ = controller.SetWriteDeadline(time.Now().Add(10 * time.Second))
		if err := s.agentManager.StorageError(); err != nil {
			fmt.Fprint(w, "data: {\"type\":\"error\",\"error\":\"Agent task storage unavailable; inspect service logs.\"}\n\n")
			flusher.Flush()
			return
		}
		task, ok := s.agentManager.GetTask(id)
		if !ok || task.Actor != s.agentActor(r) {
			return
		}
		if !s.taskKnowledgeAllowed(s.agentActor(r), task) {
			return
		}
		data := taskResponse(task)
		data["type"] = "status"
		for ; steps < len(task.Steps); steps++ {
			if !s.taskKnowledgeAllowed(s.agentActor(r), task) {
				return
			}
			step := task.Steps[steps]
			payload, _ := json.Marshal(map[string]any{"type": "step", "step_type": step.Type, "content": step.Content, "tool_name": step.ToolName, "tool_result": step.ToolResult})
			if _, err := fmt.Fprintf(w, "data: %s\n\n", payload); err != nil {
				return
			}
		}
		switch task.Status {
		case agents.TaskCompleted:
			data["type"] = "done"
		case agents.TaskWaiting:
			data["type"] = "approval_required"
		case agents.TaskInput:
			data["type"] = "input_required"
		case agents.TaskInterrupted, agents.TaskUncertain, agents.TaskFailed, agents.TaskCancelled:
			data["type"] = "error"
		}
		payload, _ := json.Marshal(data)
		if string(payload) != lastPayload {
			if !s.taskKnowledgeAllowed(s.agentActor(r), task) {
				return
			}
			if _, err := fmt.Fprintf(w, "data: %s\n\n", payload); err != nil {
				return
			}
			lastPayload, lastSent = string(payload), time.Now()
			flusher.Flush()
		} else if time.Since(lastSent) >= 5*time.Second {
			if _, err := fmt.Fprint(w, ": heartbeat\n\n"); err != nil {
				return
			}
			lastSent = time.Now()
			flusher.Flush()
		}
		if task.Status != agents.TaskRunning && task.Status != agents.TaskPending {
			return
		}
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
		}
	}
}
