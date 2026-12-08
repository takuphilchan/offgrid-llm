package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
	"github.com/takuphilchan/offgrid-llm/internal/execution"
	"github.com/takuphilchan/offgrid-llm/internal/inference"
	"github.com/takuphilchan/offgrid-llm/internal/models"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

const (
	dictationCreate      = "Open Notepad and start a packing list for tomorrow's workshop. Add a projector, markers, and twelve notebooks."
	dictationCorrect     = "Make that twenty notebooks and add an extension cord."
	dictationSave        = "Save it as Workshop packing list."
	dictationHowTo       = "How would I save a list in Notepad?"
	originalPackingList  = "Projector\nMarkers\n12 notebooks"
	correctedPackingList = "Projector\nMarkers\n20 notebooks\nExtension cord"
	packingListFilename  = "Workshop packing list.txt"
)

// The scripted caller can choose only tools the service actually offered. It
// uses saved observations for all document addresses and reads the previous
// document reference from the newly admitted work, never from the fixture host.
func dictationPackingListDecision(_ context.Context, task *agents.Task, _ []api.ChatMessage, tools []api.Tool) (*api.ChatCompletionResponse, error) {
	var name string
	var args any = map[string]string{}
	if task.ConversationTurn != nil {
		if task.Prompt == dictationHowTo {
			return &api.ChatCompletionResponse{Choices: []api.ChatCompletionChoice{{FinishReason: "stop", Message: api.ChatMessage{Role: "assistant", Content: "In Notepad, open File, choose Save As, enter the filename, and select Save."}}}}, nil
		}
		if len(task.Steps) == 0 {
			decision := map[string]any{"kind": "new_work", "instruction_version": 0, "expected_result": "Verify the requested editor action."}
			// Exercise both remembered-app handoff and generic discovery in
			// the existing three-turn scenarios. The host checks the target
			// and prior revision independently of the application name.
			if task.Config.ContextWindow == 32768 {
				decision["application"] = "Notepad"
			}
			name, args = "conversation_decide", decision
		}
	} else {
		catalog, windows, selected := desktopPlanningState(task)
		state, _ := documentState(task)
		_, lookupErr := resolvedApplicationLookup(task)
		switch {
		case task.Prompt == dictationCorrect && task.Config.CompactComputerAccessPlanning() && len(task.Steps) == 0:
			// Replay the measured starter-model miss before editor consent.
			// The service must still fit the following access decision.
			name, args = "task_find_tools", map[string]string{"query": execution.SaveDocumentTool}
		case task.Config.ComputerSession == "":
			name, args = computerAccessToolName, map[string]string{"mode": "app", "target": "Notepad", "url": ""}
		case task.Prompt == dictationCreate && !catalog:
			name = "computer_applications"
		case task.Prompt == dictationCreate && lookupErr != nil:
			name, args = applicationSearchTool, json.RawMessage(latestApplicationQuery(task, "Notepad"))
		case len(agents.PendingApplicationLaunches(task)) > 0:
			name, args = "computer_verify_application", map[string]string{"application_id": "fixture-editor"}
		case task.Prompt == dictationCreate && !selected:
			name, args = "computer_open_application", map[string]string{"application_id": "fixture-editor"}
		case !selected && !windows:
			name = "computer_windows"
		case !selected:
			var result struct {
				Previous string `json:"previous_document_window_id"`
			}
			for _, step := range task.Steps {
				if step.ToolName == "computer_windows" {
					_ = json.Unmarshal([]byte(step.ToolResult), &result)
				}
			}
			if result.Previous == "" {
				return nil, fmt.Errorf("current window inventory did not resolve previous document")
			}
			name, args = "computer_focus_window", map[string]string{"target_id": result.Previous}
		case state.step == 0:
			name = "computer_documents"
		case task.Prompt == dictationCreate && state.inventory.Active.Document == "old":
			name, args = "computer_create_document", documentEditArguments{Observation: state.inventory.Observation.ID, Command: state.inventory.Commands[0].ID}
		case state.readStep == 0:
			name, args = "computer_read_text", map[string]string{"observation_id": state.inventory.Observation.ID, "document": state.inventory.Active.Document}
		case task.Prompt == dictationCreate && state.read.TextSHA256 == computer.DocumentTextDigest(""):
			value := originalPackingList
			name, args = "computer_insert_text", documentEditArguments{Observation: state.read.Binding.Observation, Document: state.read.Binding.Document, Snapshot: state.read.Snapshot, Text: &value}
		case task.Prompt == dictationCorrect && state.read.TextSHA256 == computer.DocumentTextDigest(originalPackingList):
			value := correctedPackingList
			name, args = "computer_replace_text", documentEditArguments{Observation: state.read.Binding.Observation, Document: state.read.Binding.Document, Snapshot: state.read.Snapshot, Text: &value}
		case task.Prompt == dictationSave:
			name, args = execution.SaveDocumentTool, execution.DocumentSaveArguments{Name: packingListFilename, ReadStep: state.readStep}
			for _, step := range task.Steps {
				if step.ToolName == execution.SaveDocumentTool && step.Type == "action" {
					name = ""
					break
				}
			}
			if name != "" && !availableNames(tools)[name] {
				name, args = "task_find_tools", map[string]string{"query": execution.SaveDocumentTool}
			}
		}
	}
	message := api.ChatMessage{Role: "assistant", Content: "Done."}
	finish := "stop"
	if name != "" {
		if !availableNames(tools)[name] {
			return nil, fmt.Errorf("decision %q unavailable in %q, tools %v", name, task.Prompt, availableNames(tools))
		}
		finish, message.Content = "tool_calls", ""
		message.ToolCalls = []api.ToolCall{{Type: "function", Function: api.FunctionCall{Name: name, Arguments: documentJSON(args)}}}
	}
	return &api.ChatCompletionResponse{Choices: []api.ChatCompletionChoice{{FinishReason: finish, Message: message}}}, nil
}

func TestOfflineDictationCreateCorrectAndSave(t *testing.T) {
	for _, window := range []int{4096, 32768} {
		t.Run(fmt.Sprintf("context-%d", window), func(t *testing.T) {
			runOfflineDictationPackingList(t, window, "model", nil, []string{dictationCreate, dictationCorrect, dictationSave}, false, false)
		})
	}
	t.Run("how-to", func(t *testing.T) {
		runOfflineDictationPackingList(t, 4096, "model", nil, []string{dictationHowTo}, false, false)
	})
}

// The optional real caller shares the transcript admission, consent, executor,
// filesystem receipt and replay assertions with the deterministic regression.
// Each wording can be run independently via go test -run.
func TestOfflineDictationInstalledModel(t *testing.T) {
	model := os.Getenv("OFFGRID_TEST_DICTATION_MODEL")
	engine := installedDocumentFixtureEngine(t, model, false)
	runtime, err := engine.ToolRuntimeInfo(context.Background())
	if err != nil || runtime == nil || runtime.Context <= 0 || runtime.TemplateSHA256 == "" {
		t.Fatal("dictation qualification requires the current loopback slot and an identifiable template", err)
	}
	t.Logf("configured model=%s runtime_build=%s actual_context=%d template_sha256=%s", model, runtime.Build, runtime.Context, runtime.TemplateSHA256)
	paraphrase := []string{
		"Bring up Notepad and jot down what we should pack for tomorrow’s workshop: a projector, markers and a dozen notebooks.",
		"Change the notebook count to 20, and put an extension cord on the list too.",
		"Keep a copy of that in my folder. Call it Workshop packing list.",
	}
	for _, style := range []struct {
		name          string
		prompts       []string
		scriptedFirst bool
	}{
		{"how-to", []string{dictationHowTo}, false},
		{"original", []string{dictationCreate, dictationCorrect, dictationSave}, false},
		{"access-only", []string{dictationCreate}, false},
		{"paraphrase", paraphrase, false},
		{"correction-after-fixture", []string{dictationCreate, paraphrase[1], paraphrase[2]}, true},
	} {
		t.Run(style.name, func(t *testing.T) {
			runOfflineDictationPackingList(t, runtime.Context, model, engine, style.prompts, style.scriptedFirst, style.name == "access-only")
		})
	}
}

// Exercise the same actual HTTP transport as the opt-in runtime. Returning the
// raw private answer envelope also proves it is decoded before the inbox settles.
func TestDictationForegroundSendsRoutedSchemaOnTheWire(t *testing.T) {
	counted, generated := false, false
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Format json.RawMessage `json:"response_format"`
			Stream bool            `json:"stream"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || !strings.Contains(string(body.Format), `"required":["new_work"]`) || !strings.Contains(string(body.Format), `"required":["answer_in_chat"]`) || strings.Contains(string(body.Format), `"required":["message"]`) {
			t.Errorf("foreground HTTP request %s has wrong routing grammar: %s (%v)", r.URL.Path, body.Format, err)
		}
		switch r.URL.Path {
		case "/v1/chat/completions/input_tokens":
			counted = true
			fmt.Fprint(w, `{"input_tokens":581}`)
		case "/v1/chat/completions":
			generated = true
			if !body.Stream {
				t.Error("foreground bypassed streaming")
			}
			w.Header().Set("Content-Type", "text/event-stream")
			chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"index": 0, "delta": map[string]string{"content": `{"answer_in_chat":"In Notepad, use File and Save As."}`}, "finish_reason": "stop"}}, "usage": api.Usage{PromptTokens: 581, CompletionTokens: 20, TotalTokens: 601}})
			fmt.Fprintf(w, "data: %s\n\ndata: [DONE]\n\n", chunk)
		default:
			t.Errorf("unexpected inference endpoint %q", r.URL.Path)
			http.NotFound(w, r)
		}
	}))
	defer service.Close()
	runOfflineDictationPackingList(t, 4096, "Qwen3.5-fixture", inference.NewLlamaHTTPEngine(service.URL), []string{dictationHowTo}, false, false)
	if !counted || !generated {
		t.Fatal("missing counting or generation request", counted, generated)
	}
}

func runOfflineDictationPackingList(t *testing.T, window int, model string, engine *inference.LlamaHTTPEngine, prompts []string, scriptedFirst, stopAtAccess bool) {
	t.Helper()
	s, scope, conversation := contextInboxFixture(t)
	s.config.DefaultModel, s.config.MaxContextSize, s.config.ChatContextSize = model, window, window
	s.config.EnableConversationPreview, s.config.EnableExecutionPreview = true, true
	caller := agents.RunCaller(dictationPackingListDecision)
	seedTurn := func(task *agents.Task) bool { return scriptedFirst && task.Prompt == prompts[0] }
	if engine != nil {
		caller = func(ctx context.Context, task *agents.Task, messages []api.ChatMessage, tools []api.Tool) (*api.ChatCompletionResponse, error) {
			if seedTurn(task) {
				return dictationPackingListDecision(ctx, task, messages, tools)
			}
			return s.callAgentModel(ctx, task, messages, tools)
		}
	}
	s.agentRunner = agents.NewRunner(s.agentManager, &browserRunTools{RunTools: documentFixtureRegistry{s.toolRegistry}, server: s}, caller)
	if engine != nil {
		if !filepath.IsLocal(model) || filepath.Base(model) != model || strings.ContainsAny(model, ":/\\") {
			t.Fatal("use a local model ID, not a file path")
		}
		// Only a placeholder name is required for normal admission. The
		// pre-warmed lease below uses the already running loopback endpoint.
		catalog := t.TempDir()
		if err := os.WriteFile(filepath.Join(catalog, model+".gguf"), []byte("synthetic model catalog entry"), 0600); err != nil {
			t.Fatal(err)
		}
		s.registry = models.NewRegistry(catalog)
		if err := s.registry.ScanModels(); err != nil {
			t.Fatal(err)
		}
		s.engine = engine
		s.agentRunner.CountContext = func(ctx context.Context, task *agents.Task, messages []api.ChatMessage, tools []api.Tool) (int, error) {
			if task.Model != model || s.taskContextWindow(task) != window {
				return 0, fmt.Errorf("fixture requested a different model or context from the running slot")
			}
			started := time.Now()
			count, err := s.countAgentContext(ctx, task, messages, tools)
			if err != nil || count <= 0 {
				// A qualification run must not silently fall back to an estimate.
				return 0, fmt.Errorf("loopback prompt count unavailable: %v", err)
			}
			t.Logf("foreground=%t counted_prompt_tokens=%d count_ms=%d", task.ConversationTurn != nil, count, time.Since(started).Milliseconds())
			return count, nil
		}
		s.agentRunner.StreamCaller = func(ctx context.Context, task *agents.Task, messages []api.ChatMessage, tools []api.Tool, emit func(string, string) error) (*api.ChatCompletionResponse, error) {
			if seedTurn(task) {
				return dictationPackingListDecision(ctx, task, messages, tools)
			}
			start := time.Now()
			result, err := s.streamAgentModel(ctx, task, messages, tools, emit)
			var names []string
			for _, tool := range tools {
				names = append(names, tool.Function.Name)
			}
			t.Logf("model=%s foreground=%t decision_ms=%d offered=%v err=%v", task.Model, task.ConversationTurn != nil, time.Since(start).Milliseconds(), names, err)
			if err == nil && result != nil && len(result.Choices) == 1 {
				t.Logf("prompt=%d output=%d proposed=%s reply=%.320s", result.Usage.PromptTokens, result.Usage.CompletionTokens, documentJSON(result.Choices[0].Message.ToolCalls), result.Choices[0].Message.StringContent())
				if result.Usage.PromptTokens <= 0 {
					return nil, fmt.Errorf("loopback runtime did not report actual prompt usage")
				}
			}
			return result, err
		}
	}
	s.agentRunner.SourceAccess = s.taskSourceAllowed
	s.browserHub.RecordReply = s.recordComputerReply
	s.inferenceLifecycle = inference.NewLifecycleGate(1)
	release, err := s.inferenceLifecycle.AcquireWithContext(context.Background(), model, window, func(context.Context, string) error { return nil })
	if err != nil {
		t.Fatal(err)
	}
	release()
	ref, root := approvedActorExecutionFixture(t, s, scope.Actor, execution.Permissions{Read: true, Write: true}, execution.WorkingCopyPolicy{}, strings.Repeat("b", 64))
	path := "/api/v2/conversations/" + conversation.ID + "/commands"
	configure := func(kind string, payload agents.ConversationCommandPayload) {
		t.Helper()
		current, err := s.agentManager.Conversation(scope, conversation.ID)
		if err != nil {
			t.Fatal(err)
		}
		reply := controlHTTP(s, "POST", path, agents.ConversationCommand{RequestID: kind, Kind: kind, TargetID: conversation.ID, ExpectedRevision: current.Revision, Payload: payload})
		if reply.Code != 202 {
			t.Fatalf("configure %s: %d %s", kind, reply.Code, reply.Body.String())
		}
	}
	configure("configure_conversation", agents.ConversationCommandPayload{Preferences: &agents.ConversationPreferences{Model: model, Restrictions: agents.ResourceRestrictions{ComputerScope: "desktop", ComputerApprovalMode: "full_task"}}})
	configure("use_project_folder", agents.ConversationCommandPayload{Folder: &api.ExecutionReference{Host: ref.Host, Session: ref.Session, Grant: ref.Grant, Revision: ref.Revision}})
	backend := &workflowDocumentBackend{replaceValue: true, target: computer.TargetIdentity{ID: "fixture-window", OSSession: "fixture-os", ProcessGeneration: "fixture-process", Surface: "fixture-surface", Driver: "windows-uia"}}
	seenWork := map[string]bool{}
	launches := 0
	correctedText := ""
	for i, prompt := range prompts {
		started := time.Now()
		inputsBefore := backend.inputs.Load()
		t.Logf("submitted transcript %d: %q", i+1, prompt)
		if scriptedFirst && i == 0 {
			t.Log("Setup only: scripted first-turn decisions with the normal isolated executor and native preflight. Later transcripts use the real model for all decisions.")
		}
		current, err := s.agentManager.Conversation(scope, conversation.ID)
		if err != nil {
			t.Fatal(err)
		}
		command := api.ConversationInputCommand{RequestID: fmt.Sprintf("dictation-%d", i), TargetID: current.ID, ExpectedRevision: current.Revision, Kind: "submit_input", Payload: api.ConversationInboxInput{Content: prompt, Origin: "dictation"}}
		accepted, err := s.agentRunner.AcceptConversationInput(scope, command)
		if err != nil {
			t.Fatal(err)
		}
		foreground, err := s.prepareConversationTurn(context.Background(), scope, current.ID, accepted.Input.ID)
		if err != nil {
			t.Fatal(err)
		}
		if foreground, err = s.agentRunner.Continue(context.Background(), foreground.ID, scope.Actor, "start", "", false); err != nil {
			t.Fatal(err)
		}
		if engine != nil {
			t.Logf("turn=%d foreground_status=%s input_to_foreground=%s", i+1, foreground.Status, time.Since(started).Round(time.Millisecond))
		}
		if prompt == dictationHowTo {
			entry, err := s.agentManager.ConversationInput(scope, current.ID, accepted.Input.ID)
			files, fileErr := os.ReadDir(root)
			if err != nil || fileErr != nil || entry == nil || entry.CreatedWorkID != "" || entry.Decision == nil || entry.Decision.Kind != "answered" || foreground.Status != agents.TaskCompleted || strings.TrimSpace(foreground.Result) == "" || !strings.Contains(strings.ToLower(foreground.Result), "save") || launches != 0 || backend.creates.Load() != 0 || backend.inputs.Load() != 0 || len(files) != 0 {
				t.Fatalf("how-to failed: entry=%+v error=%v files=%v file_error=%v reply=%q", entry, err, files, fileErr, foreground.Result)
			}
			t.Logf("direct how-to answer=%q work=0 launches=0 elapsed=%s", foreground.Result, time.Since(started).Round(time.Millisecond))
			return
		}
		admitted, err := s.prepareConversationInputWork(context.Background(), scope, current.ID, accepted.Input.ID)
		if err != nil {
			entry, readErr := s.agentManager.ConversationInput(scope, current.ID, accepted.Input.ID)
			var decision *api.ConversationDecision
			if entry != nil {
				decision = entry.Decision
			}
			t.Fatalf("turn %d work admission: %v; foreground=%s result=%q error=%q recorded_decision=%+v read_error=%v", i+1, err, foreground.Status, foreground.Result, foreground.Error, decision, readErr)
		}
		if admitted.CreatedWorkID == "" || seenWork[admitted.CreatedWorkID] {
			t.Fatalf("turn %d did not create distinct work: %+v", i, admitted)
		}
		seenWork[admitted.CreatedWorkID] = true
		work, err := s.agentManager.WorkItem(scope, admitted.CreatedWorkID)
		if err != nil {
			t.Fatal(err)
		}
		run, ok := s.agentManager.GetTask(work.RunID)
		if !ok || run.Config.ContextWindow != window || run.Prompt != prompt || run.Config.Execution == nil || *run.Config.Execution != ref || run.Config.ComputerSession != "" {
			t.Fatalf("turn %d lost its input, folder, or inherited computer access", i)
		}
		if i > 0 {
			previous := run.Config.PreviousDocument
			if previous == nil || !previous.MatchesWindow(backend.target) || previous.Binding.Document != "new" || previous.SHA256 != computer.DocumentTextDigest(backend.text) {
				t.Fatalf("turn %d lost verified prior revision: %+v", i, previous)
			}
		}
		if run.Status == agents.TaskPending {
			run, err = s.agentRunner.Continue(context.Background(), run.ID, scope.Actor, "start", "", false)
			if err != nil {
				t.Fatal(err)
			}
		}
		if run.PendingInput == nil || (run.PendingInput.Mode != "app" && run.PendingInput.Mode != "desktop") {
			t.Fatalf("turn %d needs a fresh desktop consent: status=%s error=%q result=%q context=%+v", i+1, run.Status, run.Error, run.Result, run.Context)
		}
		if engine == nil && window == 32768 && (run.Checkpoint.BudgetedModelCalls != 0 || run.PendingInput.Target != "Notepad") {
			t.Fatal("structured access handoff took an extra worker decision or switched the requested application")
		}
		if engine == nil && prompt == dictationCorrect && window == 4096 {
			if len(run.Steps) == 0 || run.Steps[0].ToolName != "task_find_tools" || !strings.Contains(run.Steps[0].ToolResult, `"total_matches":0`) || len(run.Checkpoint.DiscoveredTools) != 0 {
				t.Fatal("unavailable exact name did not return a pageable list before editor consent", run.Steps)
			}
			t.Logf("after unavailable %s lookup: next request %d prompt tokens (fixture estimate), window %d, output %d", execution.SaveDocumentTool, run.Context.EstimatedTokens, window, run.Config.MaxTokens)
		}
		if engine != nil {
			t.Logf("turn=%d work_limits context=%d decisions=%d output=%d temperature=%.2f transcript_to_consent=%s", i+1, run.Config.ContextWindow, run.Config.MaxIterations, run.Config.MaxTokens, run.Config.Temperature, time.Since(started).Round(time.Millisecond))
		}
		if stopAtAccess {
			t.Logf("application_hint=%q actionable_target=%q foreground_calls=%d worker_calls=%d grants=%d launches=%d edits=%d", foreground.ConversationTurn.Decision.Application, run.PendingInput.Target, foreground.Checkpoint.BudgetedModelCalls, run.Checkpoint.BudgetedModelCalls, len(s.browserHub.List(scope.Actor)), launches, backend.inputs.Load())
			return
		}
		completed, n := runDictationDesktopFixture(t, s, scope, run, backend, started, i, engine != nil)
		if completed.Workflow == nil || completed.Workflow.State != "checks_passed" {
			t.Fatalf("turn %d completed without its independent outcome checks", i)
		}
		launches += n
		if backend.creates.Load() != 1 || launches != 1 || (backend.inputs.Load() == inputsBefore) != (i == 2) {
			t.Fatalf("turn %d unexpected launch, creation or input count: launches=%d creates=%d inputs=%d (was %d)", i+1, launches, backend.creates.Load(), backend.inputs.Load(), inputsBefore)
		}
		expected := originalPackingList
		if i > 0 {
			expected = correctedPackingList
		}
		if engine != nil {
			expected = backend.text
			if !matchesFixturePackingList(expected, i > 0) || (i == 2 && expected != correctedText) {
				t.Fatalf("turn %d did not preserve the requested items and quantity: %q", i+1, expected)
			}
		}
		if backend.text != expected {
			t.Fatalf("turn %d editor content: %q", i, backend.text)
		}
		if i == 1 {
			correctedText = backend.text
		}
		if i == 2 {
			var verified bool
			for _, step := range completed.Steps {
				if step.ToolName == execution.SaveDocumentTool && step.Type == "action" {
					if verified {
						t.Fatal("save executed twice")
					}
					var result struct {
						Receipt struct {
							State  string
							Result execution.WriteResult
						}
					}
					if err = json.Unmarshal([]byte(step.ToolResult), &result); err != nil {
						t.Fatal(err)
					}
					verified = result.Receipt.State == "complete" && result.Receipt.Result.Verified && result.Receipt.Result.Created && result.Receipt.Result.Revision == computer.DocumentTextDigest(expected)
				}
			}
			if !verified {
				t.Fatal("saved work lacks matching verified file receipt")
			}
		}
		replayed, err := s.agentRunner.AcceptConversationInput(scope, command)
		if err != nil || replayed.Input.ID != admitted.ID {
			t.Fatalf("retried dictation lost input identity: %v", err)
		}
		retry, err := s.prepareConversationInputWork(context.Background(), scope, current.ID, admitted.ID)
		if err != nil || retry.CreatedWorkID != work.ID {
			t.Fatalf("retried dictation duplicated work: %v", err)
		}
	}
	data, err := os.ReadFile(filepath.Join(root, packingListFilename))
	if err != nil || string(data) != correctedText {
		t.Fatalf("reopened file: %q %v", data, err)
	}
	entries, err := os.ReadDir(root)
	if err != nil || len(entries) != 1 || launches != 1 || backend.creates.Load() != 1 || (engine == nil && backend.inputs.Load() != 2) {
		t.Fatalf("unexpected effects: entries=%v err=%v launches=%d creates=%d edits=%d", entries, err, launches, backend.creates.Load(), backend.inputs.Load())
	}
}

// Free-form dictation permits headings, bullets, quantity after the noun and
// spelled numbers. The independent read and the saved bytes must still agree.
var packingListNotebookCount = regexp.MustCompile(`\b(12|twelve|(?:a )?dozen|20|twenty)\s*(?:x\s*)?notebooks?\b|\bnotebooks?\s*(?:x\s*|qty\s*)?(12|twelve|(?:a )?dozen|20|twenty)\b`)
var packingListSeparators = regexp.MustCompile(`[^a-z0-9]+`)
var numberedListPrefix = regexp.MustCompile(`(?m)^[ \t]*[0-9]+[.)][ \t]+`)

func matchesFixturePackingList(text string, corrected bool) bool {
	text = numberedListPrefix.ReplaceAllString(text, "")
	// Separate an optional heading from the actual list. Only a heading
	// made entirely of contextual words is discarded. An item, extra
	// equipment, a number or a negation must still reach the checks below.
	if end := strings.IndexAny(text, ":\n"); end >= 0 {
		heading := strings.Fields(packingListSeparators.ReplaceAllString(strings.ToLower(text[:end]), " "))
		allowed, describesList := true, false
		for _, word := range heading {
			switch word {
			case "things", "items", "materials", "supplies", "equipment", "checklist", "list", "pack", "packing", "bring", "workshop":
				describesList = true
			case "what", "we", "should", "need", "to", "for", "the", "our", "tomorrow", "s":
			default:
				allowed = false
			}
		}
		if allowed && describesList {
			text = text[end+1:]
		}
	}
	words := " " + strings.Join(strings.Fields(packingListSeparators.ReplaceAllString(strings.ToLower(text), " ")), " ") + " "
	cords := 0
	if corrected {
		cords = 1
	}
	if strings.Count(words, " projector ") != 1 || strings.Count(words, " markers ") != 1 || strings.Count(words, " extension cord ") != cords || strings.Count(words, " notebook") != 1 {
		return false
	}
	matches := packingListNotebookCount.FindAllStringSubmatch(words, -1)
	if len(matches) != 1 {
		return false
	}
	qty := matches[0][1] + matches[0][2]
	if (qty == "20" || qty == "twenty") != corrected {
		return false
	}
	remaining := packingListNotebookCount.ReplaceAllString(words, " ")
	for _, item := range []string{" projector ", " markers ", " extension cord "} {
		remaining = strings.Replace(remaining, item, " ", 1)
	}
	// Allow ordinary headings, separators and articles, but not an unrelated
	// extra item, negation, or a second quantity hidden in the document.
	for _, word := range strings.Fields(remaining) {
		switch word {
		case "a", "an", "and", "some", "one", "1", "x", "for", "the", "s", "to", "bring", "pack", "tomorrow", "workshop", "packing", "list", "checklist", "supplies", "equipment", "materials", "item", "items", "quantity":
		default:
			return false
		}
	}
	return true
}

func TestDictationPackingListContentCheck(t *testing.T) {
	for _, c := range []struct {
		text            string
		corrected, want bool
	}{
		{originalPackingList, false, true},
		{"Things to pack for tomorrow's workshop:\n- Projector\n- Markers\n- A dozen notebooks", false, true},
		{"## What we should bring for tomorrow’s workshop\nProjector, markers, notebooks: 20, extension cord", true, true},
		{"Things to pack, including a spare battery:\nProjector, markers, twelve notebooks", false, false},
		{"Things to pack, no projector:\nProjector, markers, twelve notebooks", false, false},
		{"Things to pack for tomorrow:\nProjector, markers, twelve notebooks, markers", false, false},
		{"Things to pack for tomorrow:\nProjector, markers, eleven notebooks", false, false},
		{"Workshop: a projector, markers, and a dozen notebooks.", false, true},
		{"Packing list\n- Projector\n- Markers\n- Notebooks: 20\n- Extension cord", true, true},
		{"A projector, markers, twelve notebooks and twenty notebooks plus an extension cord", true, false},
		{"Projector, markers, 12 notebooks, extension cord", true, false},
		{"Projector, markers and 20 notebooks", true, false},
		{"Projector, markers, 20 notebooks, extension cord and a spare battery", true, false},
		{"1. Projector\n2. Markers\n3. Twenty notebooks\n4. An extension cord", true, true},
	} {
		if got := matchesFixturePackingList(c.text, c.corrected); got != c.want {
			t.Fatalf("corrected=%t got %t for %q", c.corrected, got, c.text)
		}
	}
}

// Fresh task-bound desktop consent and local supervisor on every utterance.
// Only the owned editor state is shared across tasks.
func runDictationDesktopFixture(t *testing.T, s *Server, scope agents.ControlScope, run *agents.Task, backend *workflowDocumentBackend, started time.Time, turn int, live bool) (*agents.Task, int) {
	t.Helper()
	code, err := s.browserHub.PairTaskCode(scope.Actor, run.ID, run.PendingInput.ID, scope.Workspace, computer.ApprovalFullTask)
	if err != nil {
		t.Fatal(err)
	}
	desktop := computer.TargetIdentity{ID: "fixture-desktop", OSSession: backend.target.OSSession, ProcessGeneration: "fixture-desktop", Surface: "desktop", Driver: backend.target.Driver}
	session, token, err := s.browserHub.PairDesktopFeatures(code, desktop, computer.ApprovalFullTask, computer.NativeFeatures{Documents: 1})
	if err != nil {
		t.Fatal(err)
	}
	defer s.browserHub.StopSession(scope.Actor, session.ID)
	if err = s.browserHub.ActivateDesktop(token); err != nil {
		t.Fatal(err)
	}
	binding := computer.ControlBinding{Actor: scope.Actor, Task: run.ID, Companion: session.ID, Session: session.ID, Target: backend.target}
	executor := computer.NewNativeDocumentExecutor(backend)
	journal, err := computer.OpenNativeJournal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer journal.Close()
	now := time.Now()
	supervisor := computer.NewNativeSupervisor(journal, computer.LocalConsent{ID: "fixture-consent", Binding: binding, ApprovalMode: computer.ApprovalFullTask, IssuedAt: now, ExpiresAt: now.Add(time.Hour), Active: true}, executor.Dispatch)
	defer supervisor.Stop()
	host := &workflowDocumentHost{backend: backend, executor: executor, supervisor: supervisor, binding: binding, desktop: true}
	response := httptest.NewRecorder()
	timeout := 20 * time.Second
	if live {
		timeout = 30 * time.Minute
		defer func() {
			got, ok := s.agentManager.GetTask(run.ID)
			if !ok {
				return
			}
			var first, verified time.Time
			for i, step := range got.Steps {
				if step.Type != "action" {
					continue
				}
				switch step.ToolName {
				case "computer_open_application", "computer_focus_window", "computer_create_document", "computer_insert_text", "computer_replace_text", "workspace_save_document":
					if first.IsZero() {
						first = step.Timestamp
					}
				}
				if turn == 2 {
					if _, ok := agents.DocumentSaveAtStep(got, i); ok {
						verified = step.Timestamp
					}
				} else if step.ToolName == "computer_read_text" && got.Workflow != nil {
					for _, check := range got.Workflow.Checks {
						if check.Expectation.Kind == "document_edit_matches" && check.State == "verified" {
							for _, id := range check.EvidenceSteps {
								if id == step.ID {
									verified = step.Timestamp
								}
							}
						}
					}
				}
			}
			elapsed := func(stamp time.Time) string {
				if stamp.IsZero() {
					return "unobserved"
				}
				return stamp.Sub(started).Round(time.Millisecond).String()
			}
			t.Logf("turn=%d from_submitted_transcript first_fixture_action=%s verified_result=%s elapsed=%s first_audio=unmeasured status=%s fixture_editor=%q", turn+1, elapsed(first), elapsed(verified), time.Since(started).Round(time.Millisecond), got.Status, backend.text)
		}()
	} else {
		s.engine = &nativeProbeEngine{}
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	ctx, stopHeartbeat := dictationCompanionHeartbeat(ctx, s.browserHub, token)
	defer stopHeartbeat()
	request := httptest.NewRequest("POST", "/api/v2/jobs/"+run.ID+"/input", strings.NewReader(documentJSON(map[string]string{"input_id": run.PendingInput.ID, "computer_session": session.ID})))
	s.handleJobInput(response, request.WithContext(ctx), run.ID)
	if response.Code != 202 {
		t.Fatalf("attach desktop: %d %s (companion: %v)", response.Code, response.Body.String(), context.Cause(ctx))
	}
	for s.agentRunner.WorkerActive(run.ID) && ctx.Err() == nil {
		if action, e := s.browserHub.Poll(token); e == nil && action != nil {
			result, e := host.execute(ctx, action)
			reply := computer.BrowserReply{ID: action.ID, Result: result}
			if e != nil {
				reply.Error = e.Error()
			}
			if e = s.browserHub.Reply(token, reply); e != nil {
				t.Fatal(e)
			}
		}
		time.Sleep(time.Millisecond)
	}
	if err := context.Cause(ctx); err != nil {
		t.Fatal("dictation companion ended", err)
	}
	got, ok := s.agentManager.GetTask(run.ID)
	if !ok || got.Status != agents.TaskCompleted {
		if got != nil {
			for _, step := range got.Steps {
				t.Logf("%d %s %s: %.160s", step.ID, step.Type, step.ToolName, step.ToolResult)
			}
			t.Fatalf("work %q: %s, %s, context %+v", got.Prompt, got.Status, got.Error, got.Context)
		}
		t.Fatal("lost work")
	}
	return got, int(host.launches.Load())
}

// The native companion authenticates a heartbeat every five seconds while
// consent, model preflight and work are in progress, independently of polling.
func dictationCompanionHeartbeat(parent context.Context, hub *computer.BrowserHub, token string) (context.Context, func()) {
	ctx, cancel := context.WithCancelCause(parent)
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(5 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if err := hub.Heartbeat(token); err != nil {
					cancel(err)
					return
				}
			}
		}
	}()
	return ctx, func() { cancel(nil); <-done }
}

func TestDictationCompanionRemainsLiveDuringPreflightAndStopsOnRevocation(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		hub := computer.NewBrowserHub()
		code, err := hub.PairTaskCode("actor", "run", "input", "workspace", computer.ApprovalFullTask)
		if err != nil {
			t.Fatal(err)
		}
		target := computer.TargetIdentity{ID: "desktop", OSSession: "fixture", ProcessGeneration: "desktop", Surface: "desktop", Driver: "windows-uia"}
		session, token, err := hub.PairDesktop(code, target, computer.ApprovalFullTask)
		if err != nil {
			t.Fatal(err)
		}
		if err = hub.ActivateDesktop(token); err != nil {
			t.Fatal(err)
		}
		ctx, stop := dictationCompanionHeartbeat(context.Background(), hub, token)
		defer stop()
		// Simulate a slow two-call preflight without polling or dispatching.
		time.Sleep(45 * time.Second)
		if err := hub.ReserveTask("actor", session.ID, "run"); err != nil || ctx.Err() != nil {
			t.Fatal("slow preflight lost its live companion", err, context.Cause(ctx))
		}
		hub.StopSession("actor", session.ID)
		time.Sleep(6 * time.Second)
		if context.Cause(ctx) != computer.ErrSession || hub.ReserveTask("actor", session.ID, "run") == nil {
			t.Fatal("revoked companion remained available", context.Cause(ctx))
		}
	})
}
