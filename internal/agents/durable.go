package agents

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/capabilities"
	"github.com/takuphilchan/offgrid-llm/internal/inference"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

// Approval identifies one pending invocation, never a reusable tool grant.
type Approval struct {
	ID            string                  `json:"id"`
	RunID         string                  `json:"run_id"`
	CallID        string                  `json:"call_id"`
	Actor         string                  `json:"actor"`
	Tool          string                  `json:"tool"`
	Arguments     json.RawMessage         `json:"arguments"`
	ArgumentsJSON string                  `json:"canonical_arguments"`
	Capability    capabilities.Descriptor `json:"capability"`
	ExpiresAt     time.Time               `json:"expires_at"`
}

type RunCaller func(context.Context, *Task, []api.ChatMessage, []api.Tool) (*api.ChatCompletionResponse, error)
type RunTools interface {
	GetTools() []api.Tool
	Capability(string) (capabilities.Descriptor, bool)
	Authorize(context.Context, string, json.RawMessage, ToolExecution) error
	ExecuteWithPolicy(context.Context, string, json.RawMessage, ToolExecution) (string, error)
}

// ToolAuthorizationError carries deliberately safe, service-authored recovery
// text. Ordinary provider errors remain redacted; never put tool/model output
// in Message. The machine code survives in the durable task snapshot.
type ToolAuthorizationError struct {
	Code    string
	Message string
	Cause   error
}

func (e *ToolAuthorizationError) Error() string { return e.Message }
func (e *ToolAuthorizationError) Unwrap() error { return e.Cause }

// Runner owns execution independently of HTTP/UI lifetimes. Checkpoints are
// authoritative; event logs and browser state are projections only.
type Runner struct {
	manager *Manager
	tools   RunTools
	caller  RunCaller
	// Configure before accepting runs. Only public response text is emitted.
	StreamCaller    RunStreamCaller
	SourceAccess    func(*Task) bool
	ContextWindow   func(*Task) int
	CountContext    func(context.Context, *Task, []api.ChatMessage, []api.Tool) (int, error)
	mu              sync.Mutex
	active          map[string]context.CancelFunc
	approvalTTL     time.Duration
	Observer        func(*Task)
	closing         bool
	workers         sync.WaitGroup
	coordinatorOnce sync.Once
	// Configure before StartCoordinator. Preparation shares cancellation and
	// ownership with this runner but never blocks ready child coordination.
	Coordinate              func(context.Context, time.Time) error
	coordinateCancel        context.CancelFunc
	workerPreparationCancel context.CancelFunc
}

func NewRunner(manager *Manager, tools RunTools, caller RunCaller) *Runner {
	return &Runner{manager: manager, tools: tools, caller: caller, active: make(map[string]context.CancelFunc), approvalTTL: 15 * time.Minute}
}

// Delete serializes with admission and worker teardown, not just terminal state:
// a cancelled task can still have a worker settling its last write.
func (r *Runner) Delete(id, actor string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.manager.mu.Lock()
	defer r.manager.mu.Unlock()
	task := r.manager.tasks[id]
	if task == nil || task.DeletedAt != nil || (task.Actor != actor && !(task.Actor == "" && actor == "local-admin")) {
		return ErrTaskNotFound
	}
	if _, active := r.active[id]; active || r.closing {
		return ErrRunConflict
	}
	if task.ParentID != "" {
		if parent := r.manager.tasks[task.ParentID]; parent != nil && parent.DeletedAt == nil {
			return ErrRunConflict
		}
	}
	return r.manager.deleteTaskLocked(id)
}

func runID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic("OS random source unavailable")
	}
	return hex.EncodeToString(b[:])
}

func (r *Runner) Create(prompt, model, actor string, config AgentConfig) (*Task, error) {
	task, _, err := r.CreateRequest(prompt, model, actor, config, "", "")
	return task, err
}

// CreateRequest persists actor-scoped submission identity in the task snapshot.
// The manager lock covers lookup and storage so concurrent retries create once.
func (r *Runner) CreateRequest(prompt, model, actor string, config AgentConfig, requestID, digest string) (*Task, bool, error) {
	return r.createRequest(prompt, model, actor, config, requestID, digest, nil)
}

func (r *Runner) createRequest(prompt, model, actor string, config AgentConfig, requestID, digest string, origin *ConversationOrigin) (*Task, bool, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closing {
		return nil, false, ErrRunConflict
	}
	if (requestID == "") != (digest == "") || len(requestID) > 128 || strings.ContainsAny(requestID, "\x00\r\n") {
		return nil, false, fmt.Errorf("invalid request identity")
	}
	task, err := prepareConversationRun(prompt, model, actor, config, origin)
	if err != nil {
		return nil, false, err
	}
	r.manager.mu.Lock()
	defer r.manager.mu.Unlock()
	if requestID != "" {
		for _, previous := range r.manager.tasks {
			if previous.Actor == actor && previous.RequestID == requestID {
				if previous.RequestDigest != digest || previous.DeletedAt != nil || !sameConversationOrigin(previous.Origin, origin) {
					return nil, false, ErrRunConflict
				}
				copy, err := copyTask(previous)
				return copy, false, err
			}
		}
	}
	task.RequestID, task.RequestDigest = requestID, digest
	if err := r.manager.saveTask(task); err != nil {
		return nil, false, err
	}
	r.manager.tasks[task.ID] = task
	copy, err := copyTask(task)
	return copy, true, err
}

// Continue claims the run before launching any work. An approval ID is checked
// against actor, run, call, exact canonical arguments, descriptor, and expiry.
// Async mode returns a durable running snapshot and runs under the supplied
// service context; sync mode waits under the caller's context.
func (r *Runner) Continue(ctx context.Context, id, actor, action, approvalID string, async bool) (*Task, error) {
	r.mu.Lock()
	if r.closing || ctx.Err() != nil {
		r.mu.Unlock()
		return nil, ErrRunConflict
	}
	if _, exists := r.active[id]; exists {
		r.mu.Unlock()
		return nil, ErrRunConflict
	}
	r.manager.mu.RLock()
	limit := r.manager.maxParallel
	r.manager.mu.RUnlock()
	if len(r.active) >= limit {
		r.mu.Unlock()
		return nil, ErrRunConflict
	}
	runCtx, cancel := context.WithCancel(ctx)
	var grant *Approval
	task, err := r.manager.updateTask(id, func(task *Task) error {
		if task.Actor != actor {
			return ErrTaskNotFound
		}
		if task.AdmissionHeld || task.ArchivedAt != nil || hasConversationHold(task) {
			return ErrRunConflict
		}
		if !WorkflowVersionSupported(task) {
			return ErrWorkflowVersion
		}
		if task.ComputerSessionExpired || task.ControlPending || task.ControlAction == "stop" {
			return ErrRunConflict
		}
		if task.ParentID != "" {
			if executionWorkerMode(task.Config.ExecutionWorkerMode) && !HasWorkerEnvironment(task) {
				return ErrRunConflict
			}
			parent := r.manager.tasks[task.ParentID]
			if parent == nil || parent.Actor != actor || parent.Status != TaskChildren || parent.Delegation == nil {
				return ErrRunConflict
			}
			found := false
			for _, link := range parent.Delegation.Children {
				if link.ID != id {
					continue
				}
				found = true
				for _, key := range link.Spec.DependsOn {
					complete := false
					for _, dependency := range parent.Delegation.Children {
						if dependency.Spec.Key == key {
							child := r.manager.tasks[dependency.ID]
							complete = child != nil && child.Actor == actor && workerDependencyComplete(parent, child)
						}
					}
					if !complete || !task.DependenciesAttached {
						return ErrRunConflict
					}
				}
			}
			if !found {
				return ErrRunConflict
			}
		}
		if task.Checkpoint == nil || task.Checkpoint.ExecutingCall != "" {
			return ErrRunConflict
		}
		switch action {
		case "start":
			if task.Status != TaskPending {
				return ErrRunConflict
			}
		case "resume":
			if task.Status != TaskPending && task.Status != TaskInterrupted && !(task.Status == TaskWaiting && task.PendingApproval != nil && time.Now().After(task.PendingApproval.ExpiresAt)) {
				return ErrRunConflict
			}
			if task.ErrorCode == proposalRepairLimitCode {
				task.Checkpoint.PreEffectRepairs = 0
				task.Checkpoint.ProposalUnresolved = true
				task.Checkpoint.ProposalRepairs = 0
			}
		case "approve":
			if task.Status != TaskWaiting || task.PendingApproval == nil || task.PendingApproval.ID != approvalID || time.Now().After(task.PendingApproval.ExpiresAt) {
				return ErrRunConflict
			}
			copy := *task.PendingApproval
			grant = &copy
		default:
			return ErrRunConflict
		}
		now := time.Now().UTC()
		if task.StartedAt == nil {
			task.StartedAt = &now
		}
		task.Status, task.Error, task.CompletedAt = TaskRunning, "", nil
		task.ErrorCode = ""
		task.SchedulerReady = false
		return nil
	})
	if err != nil {
		r.mu.Unlock()
		cancel()
		return nil, err
	}
	r.active[id] = cancel
	r.workers.Add(1)
	r.mu.Unlock()
	r.observe(task)
	work := func() (*Task, error) {
		defer r.workers.Done()
		defer func() {
			cancel()
			r.mu.Lock()
			delete(r.active, id)
			r.mu.Unlock()
			if task.WorkID != "" || task.Config.ProjectID != "" {
				r.settleWorkControls()
			}
		}()
		result, err := r.execute(runCtx, task, grant)
		if err != nil {
			log.Printf("Agent run %s interrupted: %v", id, err)
			if _, stopErr := r.stopOwnedExecution(task); stopErr != nil {
				return nil, stopErr
			}
			// Last durable checkpoint decides whether a retry is safe. Never
			// assume a failed/cancelled tool has rolled back external effects.
			recovered, saveErr := r.manager.updateTask(id, func(current *Task) error {
				retainToolSettlement(current.Checkpoint, task.Checkpoint)
				if current.Checkpoint != nil && task.Checkpoint != nil && current.Checkpoint.BudgetedModelCalls == task.Checkpoint.BudgetedModelCalls {
					current.Checkpoint.ContextPreparations = max(current.Checkpoint.ContextPreparations, task.Checkpoint.ContextPreparations)
					current.Checkpoint.MeasuredContextPreparationNS = max(current.Checkpoint.MeasuredContextPreparationNS, task.Checkpoint.MeasuredContextPreparationNS)
				}
				if current.Status != TaskRunning {
					recoverProviderReceipts(current)
					return nil
				}
				current.Status, current.Error = TaskInterrupted, "Execution interrupted. Review and resume explicitly."
				if uncertainEffect(current.Checkpoint) {
					current.Status, current.Error = TaskUncertain, "Tool outcome is unknown. Inspect the target and reconcile before continuing."
				} else if failure := inference.AsEngineError(err); failure != nil && failure.Code == inference.ErrCodeInvalidToolGrammar {
					// Only project our fixed diagnostic, never arbitrary backend text.
					current.ErrorCode, current.Error = failure.Code, inference.InvalidToolGrammarMessage
				}
				releaseInterruptedRead(current.Checkpoint)
				recoverProviderReceipts(current)
				return nil
			})
			if saveErr != nil {
				return nil, saveErr
			}
			r.observe(recovered)
			return recovered, err
		}
		return result, nil
	}
	if async {
		initial, err := copyTask(task)
		if err != nil {
			cancel()
			r.workers.Done()
			r.mu.Lock()
			delete(r.active, id)
			r.mu.Unlock()
			return nil, err
		}
		go func() { _, _ = work() }() // Durable status or StorageError is observable through the API.
		return initial, nil
	}
	return work()
}

// Shutdown stops admission before waiting. Keep workspace ownership until
// workers have persisted their interrupted or uncertain checkpoints.
func (r *Runner) Shutdown(ctx context.Context) error {
	r.mu.Lock()
	r.closing = true
	if r.coordinateCancel != nil {
		r.coordinateCancel()
	}
	if r.workerPreparationCancel != nil {
		r.workerPreparationCancel()
	}
	for _, cancel := range r.active {
		cancel()
	}
	r.mu.Unlock()
	done := make(chan struct{})
	go func() { r.workers.Wait(); close(done) }()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (r *Runner) observe(task *Task) {
	if r.Observer != nil {
		r.Observer(task)
	}
}

func (r *Runner) execute(ctx context.Context, task *Task, grant *Approval) (*Task, error) {
	for {
		result, err := r.executeUntilBoundary(ctx, task, grant)
		if errors.Is(err, errConversationInputPending) {
			return r.yieldConversationInput(task.ID)
		}
		if !errors.Is(err, errSteeringPending) {
			return result, err
		}
		// The rejected write published neither a dispatch nor a final answer.
		// Continue from the canonical checkpoint with its durable correction.
		current, exists := r.manager.GetTask(task.ID)
		if !exists {
			return nil, ErrTaskNotFound
		}
		if current.Status != TaskRunning {
			return nil, context.Canceled
		}
		*task = *current
		grant = nil
	}
}

func (r *Runner) executeUntilBoundary(ctx context.Context, task *Task, grant *Approval) (*Task, error) {
	cp := task.Checkpoint
	if err := ValidateAgentToolScope(task.Config.ToolAdapter); err != nil {
		return r.fail(task, err.Error())
	}
	// Older checkpoints persisted the repair budget without a separate marker.
	if cp.ProposalRepairs > 0 {
		cp.ProposalUnresolved = true
		if cp.ProposalTool == "" && task.Config.ComputerSession == "" {
			cp.ProposalTool = "request_computer_access"
		}
	}
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if err := r.conversationInputBoundary(task); err != nil {
			return nil, err
		}
		if err := r.checkSourceAccess(task); err != nil {
			return r.fail(task, err.Error())
		}
		if applied, err := r.applyPendingInstructions(task); err != nil {
			return nil, err
		} else if applied {
			cp, grant = task.Checkpoint, nil
		}
		if turn := task.ConversationTurn; turn != nil && cp.ExecutingCall == "" && validConversationDecision(turn.Decision) && (turn.Decision.Kind == "new_work" || turn.Decision.Kind == "correction") {
			// conversation_decide already committed its receipt together with
			// the inbox decision. Only the coordinator may now admit work or
			// apply a correction. A resumed older turn can still have a queued,
			// undispatched follow-up; pair it without executing it a second time.
			abandonProposals(task, `{"skipped":true,"effects":"none","reason":"foreground_decision_recorded"}`)
			answer := "Your work request is recorded."
			if turn.Decision.Kind == "correction" {
				answer = "Your update is recorded."
			}
			return r.finishRecordedAnswer(task, answer)
		}
		if task.Config.DocumentReturnNeedsClarification && len(task.Steps) == 0 && len(cp.Calls) == 0 {
			// A named return did not identify a unique verified document. No
			// model decision, native effect or delegation is needed to clarify.
			const question = "Which saved document do you mean? Say its full name. If the names match, say newer or older followed by the name."
			return r.finishRecordedAnswer(task, question)
		}
		// After the control/steering boundary, settle a proven launch before
		// asking the model to invent a next action in the newly opened window.
		verifiedLaunch := ""
		if len(cp.Calls) == 0 && cp.ExecutingCall == "" && len(task.Steps) > 0 && task.Steps[len(task.Steps)-1].ToolName == "computer_verify_application" {
			if provider, ok := r.tools.(interface{ VerifiedLaunchAnswer(*Task) string }); ok {
				verifiedLaunch = provider.VerifiedLaunchAnswer(task)
			}
		}
		// A personalized reply gets one text-only decision. The verified
		// receipt is already sufficient if no wording preference or budget exists.
		if verifiedLaunch != "" {
			personalize := strings.TrimSpace(task.Config.ChatInstructions) != ""
			if profile := task.Config.Profile; profile != nil {
				personalize = strings.TrimSpace(profile.Settings.Instructions) != ""
			}
			if !personalize || max(cp.Iteration, cp.BudgetedModelCalls)+cp.ReservedChildIterations >= task.Config.MaxIterations || r.caller == nil && r.StreamCaller == nil {
				return r.finishRecordedAnswer(task, verifiedLaunch)
			}
		}
		if len(cp.Calls) > 0 {
			if cp.SkillAnswerRepairs > 0 || cp.DelegationAnswerRepairs > 0 {
				task.ErrorCode = "skill_response_contract_tool_rejected"
				if cp.DelegationAnswerRepairs > 0 {
					task.ErrorCode = "delegation_answer_tool_rejected"
				}
				return r.fail(task, "Answer correction cannot execute tools. Earlier work remains saved; no proposed call was dispatched.")
			}
			// Older checkpoints also pass the execution boundary. Never trust a
			// previously persisted batch merely because admission now rejects it.
			if task.Config.ComputerSession != "" && len(cp.Calls) != 1 {
				return r.fail(task, "Computer tasks require one tool call at a time. Review this old checkpoint before starting a new task.")
			}
			call := cp.Calls[0]
			identity, registered := r.tools.Capability(call.Function.Name)
			if !qualifiedTool(task, call.Function.Name, identity, registered) {
				return r.fail(task, "This model/runtime is not qualified for the requested tool. No action was dispatched. Start new work with an appropriately qualified configuration; existing effects were not replayed.")
			}
			if handled, err := r.executeRuntimeTool(ctx, task, call); handled {
				if err != nil {
					return nil, err
				}
				if task.Status != TaskRunning {
					return task, nil
				}
				continue
			}
			args := json.RawMessage(call.Function.Arguments)
			descriptor, ok := r.tools.Capability(call.Function.Name)
			ok = ok && ProfileAllowsCapability(task.Config, call.Function.Name, descriptor)
			if task.ParentID != "" && !containsTool(task.Config.AllowedTools, call.Function.Name) {
				ok = false
			}
			if task.ParentID != "" {
				pinned, exists := task.Config.AllowedCapabilities[call.Function.Name]
				ok = ok && exists && pinned == descriptor && workerCapabilityAllowed(task, call.Function.Name, descriptor)
			}
			if !ok {
				return r.fail(task, "The model requested an unavailable tool.")
			}
			if UsesNativeActionContract(task) && workflowMutation(call.Function.Name, descriptor) {
				if err := r.prepareNativeActionCheck(task, call); err != nil {
					if err := r.rejectProposal(task, &ToolAuthorizationError{Code: "workflow_binding_required", Message: "No action dispatched. The proposed action does not match current target evidence or an outstanding check."}, workflowDeclarationGuidance(task)); err != nil {
						return nil, err
					}
					grant = nil
					if task.Status != TaskRunning {
						return task, nil
					}
					continue
				}
			}
			if usesWorkflow(task) && workflowMutation(call.Function.Name, descriptor) && (task.Workflow == nil || len(task.Workflow.Checks) == 0) {
				if err := r.rejectProposal(task, &ToolAuthorizationError{Code: "workflow_expectations_required", Message: "No action was dispatched. Record outcome expectations before changing applications."}, workflowDeclarationGuidance(task)); err != nil {
					return nil, err
				}
				grant = nil
				if task.Status != TaskRunning {
					return task, nil
				}
				continue
			}
			approved := grant != nil && grant.RunID == task.ID && grant.Actor == task.Actor && grant.CallID == call.ID && grant.Tool == call.Function.Name && bytes.Equal(grant.Arguments, args) && grant.Capability == descriptor && time.Now().Before(grant.ExpiresAt)
			if usesWorkflow(task) && workflowMutation(call.Function.Name, descriptor) {
				if binder, ok := r.tools.(interface{ BindWorkflowExpectations(*Task) error }); ok {
					if err := binder.BindWorkflowExpectations(task); err != nil {
						if err := r.rejectProposal(task, &ToolAuthorizationError{Code: "workflow_binding_required", Message: "No action dispatched. A declared control has no matching current evidence."}, "Observe the declared target and declare its exact control before input. User steering is required to replace an immutable expectation."); err != nil {
							return nil, err
						}
						grant = nil
						if task.Status != TaskRunning {
							return task, nil
						}
						continue
					}
				}
			}
			if UsesNativeActionContract(task) && workflowMutation(call.Function.Name, descriptor) {
				// Include final bindings (also reused explicit checks) in the
				// snapshot read by Authorize, before any external effects.
				if err := r.persist(task); err != nil {
					return nil, err
				}
			}
			execution := ToolExecution{RunID: task.ID, CallID: call.ID, Actor: task.Actor, Approved: approved, ExpectedCapability: &descriptor}
			if err := r.tools.Authorize(ctx, call.Function.Name, args, execution); err != nil {
				var input *InputRequired
				if errors.As(err, &input) {
					if len(cp.Calls) != 1 {
						return r.fail(task, "Request computer access in a separate tool call before other work.")
					}
					request := input.Request
					if request.Kind == "computer" && request.Mode == "app" && task.Config.RequestedComputerScope == "desktop" {
						request.Mode = "desktop"
					}
					request.ID, request.CallID = "input-"+runID(), call.ID
					if request.Kind == "computer" {
						request.PreviousSession = task.Config.ComputerSession
						task.Config.ComputerSession = ""
					}
					task.PendingApproval = nil
					task.PendingInput, task.Status = &request, TaskInput
					setRunPhase(task, "input", call.Function.Name)
					if err := r.persist(task); err != nil {
						return nil, err
					}
					return task, nil
				}
				if !errors.Is(err, capabilities.ErrApprovalRequired) {
					var safe *ToolAuthorizationError
					if errors.As(err, &safe) {
						if recovery := proposalRecovery(task, call.Function.Name, safe, descriptor); recovery != "" {
							if err := r.rejectProposal(task, safe, recovery); err != nil {
								return nil, err
							}
							grant = nil
							if task.Status != TaskRunning {
								return task, nil
							}
							continue
						}
						task.ErrorCode = safe.Code
						return r.fail(task, safe.Message)
					}
					return r.fail(task, "Tool authorization denied. Review available tools and policy.")
				}
				task.Status = TaskWaiting
				setRunPhase(task, "approval", call.Function.Name)
				ttl := r.approvalTTL
				if task.Config.ComputerSession != "" && companionCapability(descriptor) && ttl > 5*time.Minute {
					ttl = 5 * time.Minute
				}
				task.PendingApproval = &Approval{ID: "approval-" + runID(), RunID: task.ID, CallID: call.ID, Actor: task.Actor, Tool: call.Function.Name, Arguments: args, ArgumentsJSON: string(args), Capability: descriptor, ExpiresAt: time.Now().UTC().Add(ttl)}
				if err := r.persist(task); err != nil {
					return nil, err
				}
				return task, nil
			}
			if err := r.checkSourceAccess(task); err != nil {
				return r.fail(task, err.Error())
			}
			// Persist consumption BEFORE invoking the tool. Crash after this
			// point is uncertain, even when the process never reached the tool.
			if err := reserveToolBudget(task, call.ID); err != nil {
				return r.fail(task, err.Error())
			}
			cp.ExecutingCall = call.ID
			pinned := descriptor
			cp.ExecutingCapability, cp.ComputerReceipt = &pinned, nil
			cp.ExecutionIntent, cp.ExecutionReceipt = nil, nil
			cp.ReadOnlyCall = ""
			cp.ReadOnlyCapability = nil
			if readOnlyBuiltin(descriptor) {
				cp.ReadOnlyCall = call.ID
				copy := descriptor
				cp.ReadOnlyCapability = &copy
			}
			setRunPhase(task, "tool", call.Function.Name)
			task.PendingApproval = nil
			grant = nil
			if err := r.persist(task); err != nil {
				return nil, err
			}
			toolCtx, cancel := context.WithTimeout(ctx, time.Duration(cp.ToolBudget.PerCallNS))
			toolStarted := time.Now()
			result, err := r.tools.ExecuteWithPolicy(toolCtx, call.Function.Name, args, execution)
			settleToolBudget(task, call.ID, time.Since(toolStarted), err == nil && toolCtx.Err() == nil)
			cancel()
			if err != nil {
				var failure *ToolFailure
				if readOnlyBuiltin(descriptor) {
					if !(capabilities.TrustedNativeRead(descriptor) || capabilities.TrustedBrowserRead(descriptor)) || !errors.As(err, &failure) {
						failure = readFailure(err)
					}
				} else {
					_ = errors.As(err, &failure)
				}
				if failure != nil {
					if handled, repairErr := r.repairWorkspaceWritePrecondition(task, descriptor, failure); handled {
						if repairErr != nil || task.Status != TaskRunning {
							return task, repairErr
						}
						continue
					}
					if failure.BeforeEffects && failure.Recovery != "" && ((descriptor.Source == "builtin" && descriptor.Namespace == "tools") || trustedBrowserRepair(descriptor, failure)) {
						cp.ExecutingCall, cp.ReadOnlyCall, cp.ReadOnlyCapability = "", "", nil
						cp.PreEffectRepair = true
						cp.PreEffectRepairTool = call.Function.Name
						if err := r.rejectProposal(task, &ToolAuthorizationError{Code: failure.Code, Message: failure.Message}, failure.Recovery); err != nil {
							return nil, err
						}
						if task.Status != TaskRunning {
							return task, nil
						}
						continue
					}
					details := map[string]any{"status": "failed", "code": failure.Code, "message": failure.Message, "recovery": failure.Recovery, "effects": "none", "verified": false}
					if failure.Readiness != "" {
						details["readiness"] = failure.Readiness
					}
					encoded, _ := json.Marshal(details)
					cp.Messages = append(cp.Messages, api.ChatMessage{Role: "tool", ToolCallID: call.ID, Name: call.Function.Name, Content: string(encoded)})
					cp.Calls, cp.ExecutingCall, cp.ReadOnlyCall = cp.Calls[1:], "", ""
					cp.ReadOnlyCapability = nil
					task.Steps = append(task.Steps, Step{ID: len(task.Steps) + 1, Type: "tool_error", ToolName: call.Function.Name, ToolArgs: string(args), ToolResult: string(encoded), Timestamp: time.Now().UTC()})
					if capabilities.TrustedNativeRead(descriptor) && call.Function.Name == "computer_verify_application" && failure.Readiness == "surface_ambiguous" && task.ParentID == "" && task.WorkID != "" && task.Origin != nil && task.Config.TaskFirst {
						abandonNativeReadBatch(task)
						task.PendingInput = &InputRequest{ID: "input-" + runID(), CallID: call.ID, Kind: "worker_clarification", Mode: "clarification", Target: failure.Message}
						task.Status, task.SchedulerReady = TaskInput, false
						return task, r.persistModelProgress(task)
					}
					if repaired, repairErr := r.repairWorkspaceReadFailure(task, descriptor, failure); repaired {
						if repairErr != nil || task.Status != TaskRunning {
							return task, repairErr
						}
						continue
					}
					if capabilities.TrustedNativeRead(descriptor) && failure.Recovery != "" {
						if err := r.repairNativeRead(task, call); err != nil {
							return nil, err
						}
						if task.Status != TaskRunning {
							return task, nil
						}
						continue
					}
					task.ErrorCode = failure.Code
					return r.fail(task, failure.Message)
				}
				return nil, err
			}
			modelResult := result
			if task.Config.TaskFirst {
				var object map[string]json.RawMessage
				if json.Unmarshal([]byte(result), &object) == nil && object != nil {
					object["offgrid_step_id"], _ = json.Marshal(len(task.Steps) + 1)
					encoded, _ := json.Marshal(object)
					modelResult = string(encoded)
				} else {
					modelResult = fmt.Sprintf("Recorded task step %d:\n%s", len(task.Steps)+1, result)
				}
			}
			if task.Config.TaskFirst && descriptor.Namespace == "mcp" {
				modelResult = projectMCPResult(result, descriptor, call.ID, len(task.Steps)+1)
			}
			modelResult = executionModelResult(task, call.Function.Name, descriptor, modelResult, len(task.Steps)+1)
			if cp.PreEffectRepair && call.Function.Name == "workspace_write_from_input" {
				if saved, found := r.manager.GetTask(task.ID); found {
					resolveInputWriteRepair(task, saved, descriptor)
				}
			}
			cp.Messages = append(cp.Messages, api.ChatMessage{Role: "tool", ToolCallID: call.ID, Name: call.Function.Name, Content: modelResult})
			cp.Calls, cp.ExecutingCall, cp.ReadOnlyCall = cp.Calls[1:], "", ""
			cp.ReadOnlyCapability = nil
			resolveNativeReadRepair(cp, call.Function.Name, result)
			resolveComputerToolSequence(cp, call.Function.Name)
			resolvePreEffectRepair(cp, call.Function.Name, descriptor)
			if !cp.PreEffectRepair && cp.NativeReadRepair == nil && !cp.WorkflowEditPending && cp.ProposalTool != computerToolSequenceRepair && cp.ProposalTool != "computer_open_application" && cp.ProposalTool != "task_expectations" {
				cp.ProposalRepairs = 0
			}
			// An unrelated successful read cannot resolve missing computer
			// access. Only attachment resolves the access proposal. Native
			// control repair starts from a fresh observation or corrected call.
			if !cp.PreEffectRepair && cp.NativeReadRepair == nil && !cp.WorkflowEditPending && cp.ProposalTool != computerToolSequenceRepair && cp.ProposalTool != "request_computer_access" && cp.ProposalTool != "computer_open_application" && cp.ProposalTool != "task_expectations" && (cp.ProposalTool == call.Function.Name || call.Function.Name == "computer_observe" || call.Function.Name == "browser_observe" || call.Function.Name == "computer_verify_application") {
				cp.ProposalUnresolved, cp.ProposalTool = false, ""
			}
			authorization := ""
			if execution.Approved {
				authorization = "exact_approval"
			} else if task.Config.ComputerSession != "" && companionCapability(descriptor) && descriptor.Risk == capabilities.RiskHigh {
				authorization = "automatic:" + task.Config.ComputerApprovalMode
			}
			task.Steps = append(task.Steps, Step{ID: len(task.Steps) + 1, CallID: call.ID, Type: "action", ToolName: call.Function.Name, ToolArgs: string(args), ToolResult: result, Timestamp: time.Now().UTC(), Authorization: authorization})
			r.assessWorkflow(task)
			r.resolveAuxiliaryExecutionProgress(task, descriptor)
			if cp.NativeReadRepair == nil && !cp.WorkflowEditPending && cp.ProposalTool == "computer_open_application" && len(PendingApplicationLaunches(task)) == 0 && (call.Function.Name == "computer_verify_application" || advancedVerifiedApplicationRepair(task, call.Function.Name)) {
				cp.ProposalRepairs, cp.ProposalUnresolved, cp.ProposalTool = 0, false, ""
			}
			if cp.NativeReadRepair == nil && cp.WorkflowEditPending && guardedWorkflowMutation(call.Function.Name) {
				// Only actual progress through the guarded edit path clears this
				// repair. Reads and unrelated metadata cannot reset its budget.
				cp.WorkflowEditPending = false
				cp.ProposalRepairs, cp.ProposalUnresolved, cp.ProposalTool = 0, false, ""
			}
			paused := recordNativeReadProgress(task, descriptor, call.Function.Name, result)
			if !paused && UsesNativeActionContract(task) && companionCapability(descriptor) && (task.Config.CompactNativePlanning() || call.Function.Name == "computer_open_application") {
				r.queueNativeVerificationRead(task)
			}
			if err := r.persistModelProgress(task); err != nil {
				return nil, err
			}
			if paused {
				return task, nil
			}
			continue
		}
		if stopped, err := r.modelDecisionBoundary(task); stopped || err != nil {
			return task, err
		}
		stepCtx, cancel := context.WithTimeout(ctx, task.Config.TimeoutPerStep)
		stepCtx = taskSchedulingContext(stepCtx, task)
		var tools []api.Tool
		if verifiedLaunch == "" {
			tools = r.modelStepTools(stepCtx, task)
		}
		if cp.ProposedApplication != "" && queueProposedApplication(task, tools) {
			cancel()
			if err := r.persist(task); err != nil {
				return nil, err
			}
			continue
		}
		if cp.SkillAnswerRepairs > 0 || cp.DelegationAnswerRepairs > 0 {
			tools = nil
		}
		r.pinInputContext(task)
		if err := reserveModelBudget(task); err != nil {
			cancel()
			if verifiedLaunch != "" {
				return r.finishRecordedAnswer(task, verifiedLaunch)
			}
			return r.fail(task, err.Error())
		}
		// Context counting can itself enter inference. Reserve before it and
		// before generation; a crash or Stop cannot reopen either cost.
		if err := r.persist(task); err != nil {
			cancel()
			return nil, err
		}
		started := time.Now()
		messages, prepareErr := r.prepareContextWithContext(stepCtx, task, tools)
		recordContextPreparation(task, time.Since(started))
		if prepareErr != nil {
			cancel()
			return r.fail(task, prepareErr.Error())
		}
		response, err := r.callWithProgress(stepCtx, task, messages, tools)
		elapsed := time.Since(started)
		if err == nil && stepCtx.Err() != nil {
			err = stepCtx.Err()
		}
		cancel()
		if err != nil {
			if errors.Is(err, ErrSourceAccess) {
				return r.fail(task, err.Error())
			}
			// Only the owned pre-dispatch adapter gate can classify this as
			// repairable. Joined persistence failures and provider/network errors
			// remain failures; never infer retry safety from their text.
			if rejection, ok := err.(*inference.DecisionValidationError); ok && ctx.Err() == nil && cp.ExecutingCall == "" && len(cp.Calls) == 0 {
				if verifiedLaunch != "" {
					cp.Iteration++
					return r.finishRecordedAnswer(task, verifiedLaunch)
				}
				if err := r.rejectModelDecision(task, rejection); err != nil {
					return nil, err
				}
				if task.Status != TaskRunning {
					return task, nil
				}
				continue
			}
			return r.partialSynthesisFailure(ctx, task, err)
		}
		if err := r.checkSourceAccess(task); err != nil {
			return r.fail(task, err.Error())
		}
		if response == nil || len(response.Choices) == 0 {
			if verifiedLaunch != "" {
				cp.Iteration++
				return r.finishRecordedAnswer(task, verifiedLaunch)
			}
			return r.fail(task, "Model returned no response.")
		}
		settleModelTime(task, elapsed)
		if err := recordDecisionUsage(task, response.Usage); err != nil {
			return r.fail(task, err.Error())
		}
		if task.Context != nil && response.Usage.PromptTokens > 0 {
			task.Context.MeasuredPromptTokens = response.Usage.PromptTokens
		}
		if verifiedLaunch != "" {
			choice := response.Choices[0]
			answer := verifiedLaunch
			if validateCompletion(choice) == nil && len(choice.Message.ToolCalls) == 0 && strings.TrimSpace(choice.Message.StringContent()) != "" {
				answer = choice.Message.StringContent()
			}
			cp.Iteration++
			return r.finishRecordedAnswer(task, answer)
		}
		if err := validateCompletion(response.Choices[0]); err != nil {
			// Preserve partial text as explicitly incomplete history, never as
			// completed context, an executable tool call, or a successful result.
			if partial := response.Choices[0].Message.StringContent(); partial != "" {
				task.Steps = append(task.Steps, Step{ID: len(task.Steps) + 1, Type: "incomplete", Content: partial, Timestamp: time.Now().UTC()})
			}
			return r.fail(task, err.Error())
		}
		message := response.Choices[0].Message
		message.Role = "assistant"
		if len(message.ToolCalls) > maxToolsPerDecision {
			return r.fail(task, "Model requested too many tools in one turn.")
		}
		if task.Config.ComputerSession != "" && len(message.ToolCalls) > 0 {
			if len(message.ToolCalls) != 1 {
				rejected, err := r.rejectComputerToolBatch(task, message)
				if err != nil || rejected.Status != TaskRunning {
					return rejected, err
				}
				continue
			}
			observe := "browser_observe"
			if task.Config.ComputerDriver != "" && task.Config.ComputerDriver != "browser" {
				observe = "computer_observe"
			}
			observed := false
			for _, step := range task.Steps[task.Config.ComputerStepOffset:] {
				if step.ToolName == observe && step.Type == "action" || observe == "browser_observe" && structuredBrowserObservation(step, r.tools) {
					observed = true
				}
				if !observed && nativeDocumentObservation(task, step, r.tools) {
					observed = true
				}
				if task.Config.ComputerScope == "desktop" && step.Type == "action" && step.ToolName == "computer_verify_application" {
					var evidence struct {
						Verified bool `json:"verified"`
						View     struct {
							Observation struct {
								ID string `json:"id"`
							} `json:"observation"`
						} `json:"view"`
					}
					if json.Unmarshal([]byte(step.ToolResult), &evidence) == nil && evidence.Verified && evidence.View.Observation.ID != "" {
						observed = true
					}
				}
			}
			name := message.ToolCalls[0].Function.Name
			descriptor, known := r.tools.Capability(name)
			registryTool := known && descriptor.Kind != capabilities.Computer && (descriptor.Namespace == "tools" || descriptor.Namespace == "mcp")
			// An independently granted folder and a service artifact have their own
			// authorization. Neither uses the attached desktop to perform the work.
			workspaceTool := known && (workspaceArtifactCapability(name, descriptor) || workspaceBrowseCapability(name, descriptor))
			needsObservation := !task.Config.TaskFirst || !(registryTool || workspaceTool)
			documentRead := task.Config.NativeWorkflowVersion == DocumentWorkflowEvidenceVersion && observe == "computer_observe" && name == "computer_documents" && known && descriptor.Name == name && capabilities.TrustedNativeRead(descriptor)
			if documentRead || observe == "browser_observe" && known && structuredBrowserRead(name, descriptor) {
				needsObservation = false
			}
			if task.Config.ComputerScope == "desktop" {
				switch name {
				case "computer_applications", "computer_find_applications", "computer_windows", "computer_open_application", "computer_focus_window", "computer_verify_application":
					needsObservation = false
				}
			}
			if needsObservation && !observed && name != observe && name != "request_computer_access" && !isRuntimeTool(name) {
				if err := r.rejectComputerObservation(task, name, observe); err != nil {
					return nil, err
				}
				if task.Status != TaskRunning {
					return task, nil
				}
				continue
			}
		}
		// Give every invocation its own durable identity, including repeated
		// calls with identical arguments or reused upstream model call IDs.
		for i := range message.ToolCalls {
			call := &message.ToolCalls[i]
			if resolver, ok := r.tools.(interface {
				ResolveModelArguments(*Task, string, string) string
			}); ok {
				call.Function.Arguments = resolver.ResolveModelArguments(task, call.Function.Name, call.Function.Arguments)
			}
			args, err := CanonicalArguments(json.RawMessage(call.Function.Arguments))
			if err != nil {
				return r.fail(task, "Model returned invalid tool arguments.")
			}
			call.ID, call.Type, call.Function.Arguments = "call-"+runID(), "function", string(args)
		}
		cp.Iteration++
		cp.Messages = append(cp.Messages, message)
		cp.Calls = append([]api.ToolCall(nil), message.ToolCalls...)
		if len(cp.Calls) == 0 {
			if (cp.PreEffectRepair || cp.ProposalUnresolved || cp.ProposalRepairs > 0) && cp.ExecutingCall == "" {
				if err := r.rejectUnrepairedCompletion(task); err != nil {
					return nil, err
				}
				if task.Status != TaskRunning {
					return task, nil
				}
				continue
			}
			if message.StringContent() == "" {
				return r.fail(task, "Model returned an empty answer.")
			}
			if cp.PartialSynthesis {
				return r.finishPartialSynthesis(task, message.StringContent())
			}
			if repair, err := r.repairWorkflowCompletion(task); err != nil {
				return nil, err
			} else if repair {
				if task.Status != TaskRunning {
					return task, nil
				}
				continue
			}
			if validator, ok := r.tools.(interface{ ValidateCompletion(*Task) error }); ok && !usesWorkflow(task) {
				if err := validator.ValidateCompletion(task); err != nil {
					return r.fail(task, err.Error())
				}
			}
			if validator, ok := r.tools.(interface{ ValidateExecutionCompletion(*Task) error }); ok {
				if err := validateAuxiliaryExecutionCompletion(task, validator); err != nil {
					if handled, repairErr := r.repairExecutionCompletion(task, err); handled {
						if repairErr != nil || task.Status != TaskRunning {
							return task, repairErr
						}
						continue
					}
					return r.fail(task, err.Error())
				}
			}
			if repair, err := r.repairSkillAnswer(task, message.StringContent()); err != nil {
				return nil, err
			} else if repair {
				if task.Status != TaskRunning {
					return task, nil
				}
				continue
			}
			if repair, err := r.repairDelegatedAnswer(task, message.StringContent()); err != nil {
				return nil, err
			} else if repair {
				if task.Status != TaskRunning {
					return task, nil
				}
				continue
			}
			settled, err := r.finishTaskAnswer(task, message.StringContent())
			if err != nil || settled.Status == TaskUncertain {
				return settled, err
			}
		}
		var persistErr error
		if task.Status == TaskCompleted {
			persistErr = r.persistModelProgress(task)
		} else {
			persistErr = r.persist(task)
		}
		if persistErr != nil {
			return nil, persistErr
		}
		if task.Status == TaskCompleted {
			return task, nil
		}
	}
}
