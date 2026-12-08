package server

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/capabilities"
	"github.com/takuphilchan/offgrid-llm/internal/execution"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestOnDemandWorkspaceAttachesToCanonicalConversationWithoutReplay(t *testing.T) {
	f := newConversationFixture(t)
	ref, root := approvedExecutionFixture(t, f.s)
	f.s.config.EnableExecutionPreview = true
	if err := os.WriteFile(filepath.Join(root, "fixture.txt"), []byte("untouched"), 0600); err != nil {
		t.Fatal(err)
	}
	tools := &browserRunTools{RunTools: f.s.toolRegistry, server: f.s}
	runner := agents.NewRunner(f.s.agentManager, tools, func(_ context.Context, task *agents.Task, messages []api.ChatMessage, available []api.Tool) (*api.ChatCompletionResponse, error) {
		name, args := execution.AccessRequestTool, `{"access":"read"}`
		if task.Config.Execution != nil {
			name, args = "workspace_list", `{}`
			for _, step := range task.Steps {
				if step.Type == "action" {
					return &api.ChatCompletionResponse{Choices: []api.ChatCompletionChoice{{FinishReason: "stop", Message: api.ChatMessage{Role: "assistant", Content: "Observed fixture.txt."}}}}, nil
				}
			}
		} else {
			for _, tool := range available {
				if serviceFileTool(tool.Function.Name) || strings.HasPrefix(tool.Function.Name, "workspace_") {
					t.Error("ungranted file capability", tool.Function.Name)
				}
			}
		}
		return &api.ChatCompletionResponse{Choices: []api.ChatCompletionChoice{{FinishReason: "tool_calls", Message: api.ChatMessage{Role: "assistant", ToolCalls: []api.ToolCall{{ID: "fixture-call-" + name, Type: "function", Function: api.FunctionCall{Name: name, Arguments: args}}}}}}}, nil
	})
	runner.Observer = f.s.projectConversationTask
	f.s.agentRunner = runner
	t.Cleanup(func() { _ = runner.Shutdown(context.Background()) })
	f.request.Content = "List the selected local folder"
	f.request.ExecutionRequestVersion = 1
	response := f.submit(f.request)
	if response.Code != 202 {
		t.Fatal(response.Code, response.Body.String())
	}
	var waiting *agents.Task
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		tasks := f.s.agentManager.ListTasks()
		if len(tasks) == 1 && tasks[0].Status == agents.TaskInput {
			waiting = tasks[0]
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	if waiting == nil || waiting.PendingInput.Kind != "workspace" || waiting.Config.Execution != nil {
		t.Fatal("did not pause for local authority", waiting)
	}
	attach := func(reference execution.Reference) *httptest.ResponseRecorder {
		body, _ := json.Marshal(map[string]any{"input_id": waiting.PendingInput.ID, "execution": reference})
		w := httptest.NewRecorder()
		f.s.handleJobInput(w, httptest.NewRequest("POST", "/api/v2/jobs/"+waiting.ID+"/input", strings.NewReader(string(body))), waiting.ID)
		return w
	}
	foreign := ref
	foreign.Host = "another-host"
	if w := attach(foreign); w.Code != 409 {
		t.Fatal("foreign reference accepted", w.Code, w.Body.String())
	}
	if w := attach(ref); w.Code != 202 {
		t.Fatal(w.Code, w.Body.String())
	}
	saved := f.waitComplete(t)
	if saved.Turn.JobID != waiting.ID || saved.Turn.Output != "Observed fixture.txt." {
		t.Fatal("canonical identity changed", saved.Turn)
	}
	if w := attach(ref); w.Code != 202 {
		t.Fatal("idempotent attachment failed", w.Code, w.Body.String())
	}
	task, _ := f.s.agentManager.GetTask(waiting.ID)
	actions, attached := 0, 0
	for _, step := range task.Steps {
		if step.Type == "action" {
			actions++
		}
		if step.Type == "input_resolved" {
			attached++
		}
	}
	if actions != 1 || attached != 1 || len(f.s.agentManager.ListTasks()) != 1 {
		t.Fatal("replayed attachment or operation", actions, attached)
	}
	content, _ := os.ReadFile(filepath.Join(root, "fixture.txt"))
	if string(content) != "untouched" {
		t.Fatal("read changed files")
	}
}

func TestWorkspaceRequestNeverGrantsAuthorityAndEnforcesCeilings(t *testing.T) {
	d := execution.AccessRequestDescriptor()
	cfg := agents.DefaultAgentConfig()
	cfg.TaskFirst = true
	cfg.ExecutionRequestVersion = 1
	cfg.ExecutionPolicy = &execution.Permissions{Read: true}
	task := &agents.Task{ID: "run", Actor: "alice", Config: cfg}
	e := agents.ToolExecution{RunID: "run", Actor: "alice", ExpectedCapability: &d}
	for _, raw := range []string{`{"access":"edit"}`, `{"access":"trusted"}`, `{"access":"read","folder":"/user"}`, `{"access":"read","access":"edit"}`, `{"access":"shell"}`, `{}`} {
		if err := workspaceAccessRequest(task, json.RawMessage(raw), e); !errors.Is(err, capabilities.ErrDenied) {
			t.Fatal("invalid request accepted", raw, err)
		}
	}
	var input *agents.InputRequired
	if err := workspaceAccessRequest(task, json.RawMessage(`{"access":"read"}`), e); !errors.As(err, &input) || input.Request.Kind != "workspace" || task.Config.Execution != nil {
		t.Fatal("request created authority", err)
	}
	task.ParentID = "parent"
	if err := workspaceAccessRequest(task, json.RawMessage(`{"access":"read"}`), e); !errors.Is(err, capabilities.ErrDenied) {
		t.Fatal("child requested authority", err)
	}
}

func TestWorkspaceAccessMenuMatchesDispatch(t *testing.T) {
	_, adapter, _, _, _ := compositionFixture(t)
	read, _ := execution.AccessPermissions("read")
	edit, _ := execution.AccessPermissions("edit")
	trusted, _ := execution.AccessPermissions("trusted")
	for _, tc := range []struct {
		name                   string
		grant, policy, profile *execution.Permissions
		want                   []string
	}{
		{"no folder", nil, nil, nil, []string{"read", "edit", "trusted"}},
		{"read only", &read, nil, nil, []string{"edit", "trusted"}},
		{"edit enabled", &edit, nil, nil, []string{"trusted"}},
		{"trusted", &trusted, nil, nil, nil},
		{"read ceiling", nil, &read, nil, []string{"read"}},
		{"profile limits policy", &read, &trusted, &edit, []string{"edit"}},
		{"policy limits profile", &edit, &edit, &trusted, nil},
		{"execution disabled", nil, nil, &execution.Permissions{}, nil},
		{"missing resource metadata", nil, nil, nil, nil},
		{"child task", nil, nil, nil, nil},
		{"text only", nil, nil, nil, nil},
		{"automation", nil, nil, nil, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg := agents.DefaultAgentConfig()
			cfg.TaskFirst, cfg.ExecutionRequestVersion, cfg.ExecutionPolicy = true, execution.AccessRequestVersion, tc.policy
			task := &agents.Task{ID: "run", Actor: "alice", Config: cfg}
			if tc.grant != nil || tc.name == "missing resource metadata" {
				ref := execution.Reference{Host: "host", Session: "session", Grant: "grant", Revision: 1}
				task.Config.Execution = &ref
				if tc.grant != nil {
					task.Config.ExecutionWorkspace = &execution.Resource{Reference: ref, Permissions: *tc.grant}
				}
			}
			if tc.profile != nil {
				task.Config.Profile = &agents.AgentProfile{Settings: agents.ProfileSettings{Execution: tc.profile}}
			}
			switch tc.name {
			case "child task":
				task.ParentID = "parent"
			case "text only":
				task.Config.TextOnlyInference = true
			case "automation":
				task.Config.Automation = &agents.ScheduleOrigin{}
			}
			var got []string
			for _, tool := range adapter.ToolsForTask(task) {
				if tool.Function.Name == execution.AccessRequestTool {
					prop := tool.Function.Parameters["properties"].(map[string]any)["access"].(map[string]any)
					got = prop["enum"].([]string)
					if len(got) == 0 {
						t.Fatal("empty permission tool offered")
					}
				}
			}
			if !slices.Equal(got, tc.want) {
				t.Fatalf("offered %v, want %v", got, tc.want)
			}
			desc, known := adapter.Capability(execution.AccessRequestTool)
			if !known || desc != execution.AccessRequestDescriptor() {
				t.Fatal("changed capability identity")
			}
			for _, mode := range []string{"read", "edit", "trusted"} {
				args, _ := json.Marshal(map[string]string{"access": mode})
				err := workspaceAccessRequest(task, args, agents.ToolExecution{RunID: task.ID, Actor: task.Actor, ExpectedCapability: &desc})
				var input *agents.InputRequired
				if slices.Contains(tc.want, mode) {
					if !errors.As(err, &input) || input.Request.Kind != "workspace" || input.Request.Mode != mode {
						t.Fatalf("offered %s did not request local consent: %v", mode, err)
					}
				} else if !errors.Is(err, capabilities.ErrDenied) {
					t.Fatalf("unoffered %s escaped dispatch policy: %v", mode, err)
				}
			}
		})
	}
}

func TestFolderNavigationWithAttachedDesktop(t *testing.T) {
	s, adapter, _, _, _ := compositionFixture(t)
	s.workspaceID = "fixture-workspace"
	ref, root := approvedActorExecutionFixture(t, s, "alice", execution.Permissions{Read: true}, execution.WorkingCopyPolicy{})
	child := filepath.Join(root, "materials")
	if err := os.Mkdir(child, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(child, "packing.txt"), []byte("Extension cord"), 0600); err != nil {
		t.Fatal(err)
	}
	steps := []api.FunctionCall{
		{Name: execution.AccessRequestTool, Arguments: `{"access":"read"}`},
		{Name: "workspace_change_directory", Arguments: `{"path":"materials"}`},
		{Name: "workspace_list", Arguments: `{}`},
		{Name: "workspace_read", Arguments: `{"path":"packing.txt"}`},
	}
	i, searches, peak := 0, 0, 0
	r := agents.NewRunner(s.agentManager, adapter, func(_ context.Context, task *agents.Task, _ []api.ChatMessage, tools []api.Tool) (*api.ChatCompletionResponse, error) {
		peak = max(peak, task.Context.EstimatedTokens)
		reason := "stop"
		message := api.ChatMessage{Role: "assistant", Content: "The list includes an extension cord."}
		if i < len(steps) {
			reason = "tool_calls"
			call := steps[i]
			names := availableNames(tools)
			if names[call.Name] {
				i++
			} else {
				if !names["task_find_tools"] || searches >= len(steps) {
					t.Fatalf("cannot discover %s in %v", call.Name, names)
				}
				query, _ := json.Marshal(map[string]string{"query": call.Name})
				call = api.FunctionCall{Name: "task_find_tools", Arguments: string(query)}
				searches++
			}
			message = api.ChatMessage{Role: "assistant", ToolCalls: []api.ToolCall{{Type: "function", Function: call}}}
		}
		return &api.ChatCompletionResponse{Choices: []api.ChatCompletionChoice{{FinishReason: reason, Message: message}}}, nil
	})
	cfg := compositionConfig("windows-uia", true)
	cfg.ComputerScope = "desktop"
	cfg.ExecutionRequestVersion = execution.AccessRequestVersion
	cfg.NativeWorkflowVersion = agents.DocumentWorkflowEvidenceVersion
	cfg.NativeActionContractVersion = agents.NativeActionContractVersion
	cfg.ContextWindow, cfg.MaxTokens, cfg.MaxIterations = 4096, 1024, 10
	configureDesktopTask(&cfg)
	task, err := r.Create("Open the materials folder and read the packing list to me.", "fixture", "alice", cfg)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	waiting, err := r.Continue(ctx, task.ID, "alice", "start", "", false)
	if err != nil || waiting.Status != agents.TaskInput || waiting.PendingInput == nil || waiting.PendingInput.Kind != "workspace" || waiting.Config.Execution != nil || i != 1 {
		t.Fatalf("folder grant: %+v, %v", waiting, err)
	}
	resource, err := s.executionHosts.Resolve(ctx, "alice", s.workspaceID, ref)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := r.ResolveExecutionInput(task.ID, "alice", waiting.PendingInput.ID, resource); err != nil {
		t.Fatal(err)
	}
	got, err := r.Continue(ctx, task.ID, "alice", "start", "", false)
	if err != nil || got.Status != agents.TaskCompleted || i != len(steps) {
		t.Fatalf("folder browsing did not finish: %s %s %s, %d proposed operations, %d catalog searches, %v", got.Status, got.ErrorCode, got.Error, i, searches, err)
	}
	var actions []agents.Step
	for _, step := range got.Steps {
		if step.Type == "action" {
			actions = append(actions, step)
		}
	}
	if len(actions) != 3 || actions[0].ToolName != "workspace_change_directory" || actions[1].ToolName != "workspace_list" || actions[2].ToolName != "workspace_read" || !strings.Contains(actions[1].ToolResult, "packing.txt") || !strings.Contains(actions[2].ToolResult, "Extension cord") {
		t.Fatalf("unexpected operations or missing host receipt: %+v", actions)
	}
	t.Logf("decisions=%d searches=%d peak_estimated_input=%d", got.Checkpoint.Iteration, searches, peak)
}
