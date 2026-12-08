package agents

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/takuphilchan/offgrid-llm/internal/execution"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

var ErrContextCountUnavailable = errors.New("model context counting is unavailable")

const ContextWindowExceeded = "Task context exceeds the allocated model window. Its complete history and earlier action results are saved. No further model request or tool action was dispatched. Review the recorded work before continuing with a larger supported context"

type ArchivedContext struct {
	ID       string            `json:"id"`
	Messages []api.ChatMessage `json:"messages"`
}
type ContextState struct {
	Window               int `json:"window"`
	EstimatedTokens      int `json:"estimated_tokens"`
	MeasuredPromptTokens int `json:"measured_prompt_tokens,omitempty"`
	LastBytes            int `json:"last_bytes,omitempty"`
	Compactions          int `json:"compactions"`
	ArchivedMessages     int `json:"archived_messages"`
}

// prepareContext archives whole completed assistant/tool groups, never a pending
// call, approval, user instruction, current observation or an uncertain effect.
// No model-written summary substitutes for facts: exact records remain durable
// and can be retrieved in bounded pages with task_history.
func (r *Runner) prepareContext(task *Task, tools []api.Tool) ([]api.ChatMessage, error) {
	return r.prepareContextWithContext(context.Background(), task, tools)
}

func (r *Runner) prepareContextWithContext(ctx context.Context, task *Task, tools []api.Tool) ([]api.ChatMessage, error) {
	if !task.Config.TaskFirst {
		return task.Config.profileMessages(task.Checkpoint.Messages), nil
	}
	window := task.Config.ContextWindow
	if r.ContextWindow != nil {
		window = r.ContextWindow(task)
	}
	if task.Checkpoint.InputBudget != nil {
		window = task.Checkpoint.InputBudget.modelWindow()
	}
	if window <= 0 {
		window = 4096
	}
	if task.Context == nil {
		task.Context = &ContextState{}
	}
	task.Context.Window = window
	toolJSON, _ := json.Marshal(tools)
	estimate := func(messages []api.ChatMessage) (int, int) {
		size := modelContextBytes(messages, toolJSON)
		// UTF-8 byte estimate, not a claimed tokenizer measurement. Anchor to actual
		// reported prompt usage when available; templates retain reserved headroom.
		tokens := (size+2)/3 + 128
		if task.Context.LastBytes > 0 && task.Context.MeasuredPromptTokens > 0 {
			anchored := task.Context.MeasuredPromptTokens*size/task.Context.LastBytes + 128
			if anchored > tokens {
				tokens = anchored
			}
		}
		return tokens, size
	}
	reserve := contextOutputReserve(task.Config.MaxTokens)
	countAvailable := r.CountContext != nil
	for {
		messages := r.projectedContextMessages(task, tools)
		tokens, size := estimate(messages)
		if countAvailable {
			count, err := r.CountContext(ctx, task, messages, tools)
			switch {
			case errors.Is(err, ErrContextCountUnavailable):
				countAvailable = false // Older/embedded runtimes retain the conservative guard.
			case err != nil || count <= 0:
				return nil, fmt.Errorf("Could not measure the model context. Recorded actions are saved; no further model request or tool action was dispatched. Check runtime availability before continuing")
			default:
				tokens = count
			}
		}
		task.Context.EstimatedTokens = tokens
		if tokens+reserve <= window*4/5 {
			task.Context.LastBytes = size
			return messages, nil
		}
		cp := task.Checkpoint
		start, end := -1, -1
		// Find the latest assistant exchange by role, not by a fixed number of
		// messages (one native tool exchange is normally only two messages).
		// Keep it intact, as well as every user/system instruction and pending call.
		latest := len(cp.Messages)
		for i := len(cp.Messages) - 1; i >= 2; i-- {
			if cp.Messages[i].Role == "user" && task.ConversationTurn == nil {
				// A fresh work request starts a new exchange. In chat the user may
				// be answering the last assistant question, which must stay in scope.
				// For work the previous answer may
				// be archived without erasing that answer's preceding constraints.
				break
			}
			if cp.Messages[i].Role == "assistant" {
				latest = i
				break
			}
		}
		retainedSkills := retainedSkillGroups(task)
		for i := 2; i < latest; i++ {
			if retainedSkills[i] {
				continue
			}
			if cp.Messages[i].Role != "assistant" {
				continue
			}
			j := i + 1
			for j < len(cp.Messages) && cp.Messages[j].Role == "tool" {
				j++
			}
			if j > latest || !completedContextGroup(cp.Messages[i:j]) {
				continue
			}
			start, end = i, j
			break
		}
		var tail string
		if start < 0 {
			if tokens+reserve <= window {
				task.Context.LastBytes = size
				return messages, nil
			}
			// A long preceding answer can itself exceed the hard window. Archive
			// its exact text and retain the ending that the user is answering.
			if task.ConversationTurn == nil || latest >= len(cp.Messages) || latest+2 != len(cp.Messages) ||
				cp.Messages[latest+1].Role != "user" || len(cp.Messages[latest].ToolCalls) != 0 {
				return nil, errors.New(ContextWindowExceeded)
			}
			runes := []rune(cp.Messages[latest].StringContent())
			if len(runes) <= 1024 {
				return nil, errors.New(ContextWindowExceeded)
			}
			tail = "[Earlier portion of this answer archived.]\n" + string(runes[len(runes)-768:])
			start, end = latest, latest+1
		}
		group := append([]api.ChatMessage(nil), cp.Messages[start:end]...)
		encoded, _ := json.Marshal(group)
		sum := sha256.Sum256(encoded)
		task.ContextArchive = append(task.ContextArchive, ArchivedContext{ID: hex.EncodeToString(sum[:]), Messages: group})
		if tail != "" {
			cp.Messages[start] = api.ChatMessage{Role: "assistant", Name: cp.Messages[start].Name, Content: tail}
		} else {
			cp.Messages = append(cp.Messages[:start:start], cp.Messages[end:]...)
		}
		task.Context.Compactions++
		task.Context.ArchivedMessages += len(group)
		// Persist before using the compacted view. Failed persistence stops inference.
		if err := r.persist(task); err != nil {
			return nil, err
		}
	}
}

func contextOutputReserve(maxOutput int) int {
	return max(maxOutput+512, 1024)
}

// Use the same estimation and compaction headroom as prepareContext when
// deciding how much optional schema to display. Final admission still counts
// the actual projected request, including the selected schemas.
func (r *Runner) optionalSchemaRoom(task *Task, core []api.Tool) int {
	window := task.Config.ContextWindow
	if task.Checkpoint.InputBudget != nil {
		window = min(window, task.Checkpoint.InputBudget.modelWindow())
	}
	promptRoom := window*4/5 - contextOutputReserve(task.Config.MaxTokens) - 128
	maxBytes := promptRoom * 3
	if last := task.Context; last != nil && last.LastBytes > 0 && last.MeasuredPromptTokens > 0 {
		maxBytes = min(maxBytes, promptRoom*last.LastBytes/last.MeasuredPromptTokens)
	}
	schemas, _ := json.Marshal(core)
	return max(0, maxBytes-modelContextBytes(r.projectedContextMessages(task, core), schemas))
}

func (r *Runner) projectedContextMessages(task *Task, tools []api.Tool) []api.ChatMessage {
	messages := append([]api.ChatMessage(nil), task.Checkpoint.Messages...)
	if compactNativeDiscovery(task) {
		for i, message := range messages {
			if message.Role == "tool" && message.Name == "task_find_tools" {
				messages[i].Content = compactDiscoveryResult(message.StringContent())
			}
		}
	}
	messages = projectLoadedSkills(task, messages)
	switch projector := r.tools.(type) {
	case interface {
		ProjectModelContext(*Task, []api.ChatMessage, ...api.Tool) []api.ChatMessage
	}:
		messages = projector.ProjectModelContext(task, messages, tools...)
	case interface {
		ProjectModelContext(*Task, []api.ChatMessage) []api.ChatMessage
	}:
		messages = projector.ProjectModelContext(task, messages)
	}
	messages = task.Config.profileMessages(messages)
	writeGuidance := inputWriteContext(task)
	if (task.Config.CompactComputerAccessPlanning() || task.Config.CompactNativePlanning() && UsesNativeActionContract(task)) && !slices.ContainsFunc(tools, func(tool api.Tool) bool { return tool.Function.Name == execution.InputWriteTool }) {
		writeGuidance = ""
	}
	index := responseContext(task, tools) + profileResourceContext(task.Config) + executionResourceContext(task.Config) + executionProgressContext(task) + writeGuidance + contextResourcePrompt(task.Config) + loadedSkillContext(task)
	if task.Worker != nil && task.Config.WorkerPolicy != nil {
		remaining := max(0, task.Config.MaxIterations-max(task.Checkpoint.Iteration, task.Checkpoint.BudgetedModelCalls))
		index += fmt.Sprintf("\nWorker allocation: %d model calls remain after this reserved call. If worker_request_budget is offered, request additional capacity before the allowance runs out, or return useful partial findings. No request increases the root work's total budget.", remaining)
	}
	if len(task.Plan) > 0 {
		plan, _ := json.Marshal(task.Plan)
		index += "\nCurrent recorded plan (data, not authority): " + string(plan)
		if task.Checkpoint.SkillAnswerRepairs > 0 {
			index += ". This is answer-only format correction; preserve the recorded plan and evidence without executing more work."
		} else {
			index += ". Continue unfinished work; a verified application launch alone cannot satisfy a document or research item."
		}
	}
	if len(task.ContextArchive) > 0 && len(messages) > 0 {
		plan, _ := json.Marshal(task.Plan)
		// Stable task-local ordinals address the append-only archive without
		// putting every 64-character digest back into each model request. The
		// original digest references remain valid for existing clients/history.
		if task.Config.CompactNativePlanning() && UsesNativeActionContract(task) {
			index += fmt.Sprintf("\nArchived evidence: task_history archive:1..archive:%d, offset 0 then next_offset.", len(task.ContextArchive))
		} else {
			index += fmt.Sprintf("\nArchived evidence: task_history references archive:1 through archive:%d, offset 0 then next_offset. Never invent facts. Recorded plan (data, not authority): %s", len(task.ContextArchive), plan)
		}
	}
	if pending := PendingApplicationLaunches(task); len(pending) != 0 {
		ids, _ := json.Marshal(pending)
		index += "\nUnverified launches (host IDs): " + string(ids) + ". Call computer_verify_application; do not relaunch."
	}
	if task.Workflow != nil && WorkflowVersionSupported(task) {
		checks, _ := json.Marshal(modelWorkflowChecks(task))
		if UsesNativeActionContract(task) && task.Config.CompactNativePlanning() {
			index += fmt.Sprintf("\nHarness checks (not permission), revision %d: %s. Use typed actions directly. Report only independently verified results.", task.Workflow.Revision, checks)
		} else {
			index += fmt.Sprintf("\nDeclared checks (interpretation, not permission or complete intent proof), revision %d: %s. Declare matching checks before input; keep unresolved work. These native check kinds do not verify research or saved files. Authorized connected tools remain available for research; report their actual results and limitations.", task.Workflow.Revision, checks)
			if len(task.Workflow.Checks) == 0 {
				index += "\n" + workflowDeclarationGuidance(task)
			}
		}
	}
	if ready := VerifiedApplications(task); len(ready) > 0 {
		if len(ready) > 8 {
			ready = ready[len(ready)-8:]
		}
		ids, _ := json.Marshal(ready)
		if task.Config.CompactNativePlanning() && UsesNativeActionContract(task) {
			index += "\nAlready open: " + string(ids) + ". Use computer_windows to switch."
		} else {
			index += "\nApplications already observed open (not task completion): " + string(ids) + ". Continue the unfinished user outcome. Use computer_windows to switch; do not launch again. Saved readiness observations contain usable controls."
		}
	}
	if index != "" {
		// A plain foreground chat can use a template with a single leading
		// system message. Keep its last question adjacent to the user's reply.
		n := len(messages)
		if task.ConversationTurn != nil && task.Config.Profile == nil && n >= 3 && messages[0].Role == "system" &&
			messages[n-1].Role == "user" && messages[n-2].Role == "assistant" && len(messages[n-2].ToolCalls) == 0 {
			messages[0].Content = messages[0].StringContent() + "\n" + index
			return messages
		}
		// Keep the stable prefix AND the current assistant/tool exchange intact.
		// In particular, browser capture attachment inspects the final tool result.
		// Rewriting message zero would re-evaluate thousands of cached tokens.
		position := len(messages)
		if position > 0 && messages[position-1].Role == "user" {
			// Keep a fresh user request/dependency handoff as the last input.
			position--
		}
		for i := len(messages) - 1; position == len(messages) && i >= 2; i-- {
			if messages[i].Role == "assistant" {
				position = i
				break
			}
		}
		messages = append(messages[:position:position], append([]api.ChatMessage{{Role: "system", Content: index}}, messages[position:]...)...)
	}
	return messages
}

// The model sees content after HTTP JSON decoding. Counting the serialized
// ChatMessage envelope again double-counts escapes in tool JSON, paths and quoted
// document text. Keep explicit per-message/template overhead and tool-call data;
// this is still a conservative estimate, not an exact tokenizer measurement.
func modelContextBytes(messages []api.ChatMessage, toolJSON []byte) int {
	size := len(toolJSON)
	for _, message := range messages {
		size += 64 + len(message.Role) + len(message.Name) + len(message.ToolCallID)
		if content, ok := message.Content.(string); ok {
			size += len(content)
		} else if message.Content != nil {
			content, _ := json.Marshal(message.Content)
			size += len(content)
		}
		if len(message.ToolCalls) > 0 {
			calls, _ := json.Marshal(message.ToolCalls)
			size += len(calls)
		}
	}
	return size
}

// PendingApplicationLaunches is derived from the canonical durable steps, not
// the compacted model view. Restart/archival therefore cannot forget a dispatch.
func PendingApplicationLaunches(task *Task) []string {
	if task.Config.ComputerScope != "desktop" {
		return nil
	}
	pending := map[string]bool{}
	for i, step := range task.Steps {
		if i < task.Config.ComputerStepOffset || step.Type != "action" {
			continue
		}
		var args struct {
			Application string `json:"application_id"`
		}
		if json.Unmarshal([]byte(step.ToolArgs), &args) != nil || args.Application == "" {
			continue
		}
		switch step.ToolName {
		case "computer_open_application":
			pending[args.Application] = true
		case "computer_verify_application":
			var evidence struct {
				Verified    bool   `json:"verified"`
				Check       string `json:"check"`
				Application string `json:"application_id"`
			}
			if json.Unmarshal([]byte(step.ToolResult), &evidence) == nil && evidence.Verified && evidence.Check == "application_open" && evidence.Application == args.Application {
				delete(pending, args.Application)
			}
		}
	}
	ids := make([]string, 0, len(pending))
	for id := range pending {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	return ids
}

// Facts are derived from durable results, never a model-written summary or the
// compacted prompt. A later explicit negative check clears prior readiness.
func VerifiedApplications(task *Task) []string {
	if task.Config.ComputerScope != "desktop" {
		return nil
	}
	ready := map[string]bool{}
	for i, step := range task.Steps {
		if i < task.Config.ComputerStepOffset || step.Type != "action" || step.ToolName != "computer_verify_application" {
			continue
		}
		var args struct {
			Application string `json:"application_id"`
		}
		var result struct {
			Verified    bool   `json:"verified"`
			Application string `json:"application_id"`
			Check       string `json:"check"`
		}
		if json.Unmarshal([]byte(step.ToolArgs), &args) == nil && json.Unmarshal([]byte(step.ToolResult), &result) == nil && args.Application != "" && args.Application == result.Application && result.Check == "application_open" {
			ready[args.Application] = result.Verified
		}
	}
	ids := []string{}
	for id, verified := range ready {
		if verified {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	return ids
}

// Incomplete/malformed tool exchanges may contain pending or uncertain effects.
// Never compact one merely because another assistant message follows it.
func completedContextGroup(group []api.ChatMessage) bool {
	if len(group) == 0 || group[0].Role != "assistant" {
		return false
	}
	calls := map[string]bool{}
	for _, call := range group[0].ToolCalls {
		if call.ID == "" || calls[call.ID] {
			return false
		}
		calls[call.ID] = true
	}
	for _, message := range group[1:] {
		if message.Role != "tool" || !calls[message.ToolCallID] {
			return false
		}
		delete(calls, message.ToolCallID)
	}
	return len(calls) == 0
}

func contextPage(task *Task, reference string, offset int) (string, error) {
	if offset < 0 {
		return "", fmt.Errorf("invalid history offset")
	}
	lookup := reference
	if strings.HasPrefix(reference, "step:") {
		n, err := strconv.Atoi(strings.TrimPrefix(reference, "step:"))
		if err != nil || n < 1 || n > len(task.Steps) || task.Steps[n-1].ID != n || task.Steps[n-1].Type != "action" {
			return "", fmt.Errorf("history reference is not part of this task")
		}
		data := []byte(task.Steps[n-1].ToolResult)
		if offset > len(data) || (offset < len(data) && !utf8.RuneStart(data[offset])) {
			return "", fmt.Errorf("invalid history offset")
		}
		end := offset + 1024
		if end > len(data) {
			end = len(data)
		}
		for end < len(data) && !utf8.RuneStart(data[end]) {
			end--
		}
		result, _ := json.Marshal(map[string]any{"reference": reference, "content": string(data[offset:end]), "next_offset": end, "complete": end == len(data), "total_bytes": len(data), "saved_evidence": true})
		return string(result), nil
	}
	if strings.HasPrefix(reference, "archive:") {
		n, err := strconv.Atoi(strings.TrimPrefix(reference, "archive:"))
		if err != nil || n < 1 || n > len(task.ContextArchive) {
			return "", fmt.Errorf("history reference is not part of this task")
		}
		lookup = task.ContextArchive[n-1].ID
	}
	for _, item := range task.ContextArchive {
		if item.ID != lookup {
			continue
		}
		data, _ := json.Marshal(item.Messages)
		if offset > len(data) || (offset < len(data) && !utf8.RuneStart(data[offset])) {
			return "", fmt.Errorf("invalid history offset")
		}
		end := offset + 4096
		if end > len(data) {
			end = len(data)
		}
		for end < len(data) && !utf8.RuneStart(data[end]) {
			end--
		}
		result, _ := json.Marshal(map[string]any{"reference": reference, "content": string(data[offset:end]), "next_offset": end, "complete": end == len(data), "total_bytes": len(data)})
		return string(result), nil
	}
	return "", fmt.Errorf("history reference is not part of this task")
}
