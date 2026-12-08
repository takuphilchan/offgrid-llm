package server

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestCompactObservedEditorAndFormDiscovery(t *testing.T) {
	projector := &browserRunTools{}
	task, _ := actionContractFixture("new_document")
	task.Config.ContextWindow = 4096
	target := computer.TargetIdentity{ID: "surface", OSSession: "os", ProcessGeneration: "process", Surface: "window", Driver: task.Config.ComputerDriver}
	view := computer.NativeView{Observation: computer.ControlObservation{ID: "ready-view", Target: target}, Elements: []computer.NativeElement{
		{ID: "button", Name: "Create", Role: "button", Invokable: true},
		{ID: "body", Name: "文章", Role: "document"},
	}}
	evidence := computer.ApplicationEvidence{Verified: true, Application: "fixture", Target: &target, View: &view}
	task.Steps = []agents.Step{{ID: 1, Type: "action", ToolName: "computer_verify_application", ToolResult: documentJSON(evidence)}}
	offered := append(nativeComputerTools(), stagedDocumentTools(task)...)
	project := func() []api.Tool { return projector.ProjectModelTools(task, offered) }
	assertEditor := func() {
		t.Helper()
		menu := project()
		names := availableNames(menu)
		if len(menu) == 0 || menu[0].Function.Name != "computer_documents" || !names["computer_observe"] || !names["computer_activate"] || names["computer_replace_text"] || names["computer_create_document"] || names["computer_read_text"] {
			t.Fatalf("editor discovery offered unevidenced input or lost controls: %v", names)
		}
		if name, _ := projector.NativeVerificationRead(task); name != "" {
			t.Fatalf("editor presence automatically dispatched %s", name)
		}
	}
	assertEditor()
	task.Steps = append(task.Steps, agents.Step{ID: 2, Type: "action", ToolName: "computer_observe", ToolResult: documentJSON(view)})
	assertEditor()
	if availableNames(projector.ProjectModelTools(task, nativeComputerTools()))["computer_documents"] {
		t.Fatal("editor observation restored an unavailable capability")
	}
	task.Config.ContextWindow = 32768
	if !availableNames(project())["computer_replace_text"] {
		t.Fatal("compact-only ranking changed the full profile")
	}
	task.Config.ContextWindow = 4096
	view.Elements = append(view.Elements, computer.NativeElement{ID: "field", Identity: "stable-field", Name: "New document", Role: "entry", Writable: true})
	task.Steps[1].ToolResult = documentJSON(view)
	menu := project()
	if menu[0].Function.Name == "computer_documents" {
		t.Fatal("a document container overshadowed an ordinary form input")
	}
	var replace api.Tool
	for _, tool := range menu {
		if tool.Function.Name == "computer_replace_text" {
			replace = tool
		}
	}
	params := documentJSON(replace.Function.Parameters)
	if !strings.Contains(params, `"enum":["e2_2"]`) || !strings.Contains(params, `"enum":["o2"]`) || strings.Contains(params, "New document") {
		t.Fatalf("form input lacks exact observed aliases: %s", params)
	}
	view.Elements, view.Limited = view.Elements[:2], true
	task.Steps[1].ToolResult = documentJSON(view)
	if !availableNames(project())["computer_replace_text"] {
		t.Fatal("an incomplete observation was treated as proof that a field is absent")
	}
}

func TestFreshEditorObservationOffersAuthorizedDiscoveryWithoutReading(t *testing.T) {
	projector := &browserRunTools{}
	task, _ := actionContractFixture("new_document")
	task.Config.ContextWindow = 4096
	target := computer.TargetIdentity{ID: "surface", OSSession: "os", ProcessGeneration: "process", Surface: "window", Driver: task.Config.ComputerDriver}
	view := computer.NativeView{Observation: computer.ControlObservation{
		ID: "current", Target: target, Sequence: 1, CapturedAt: time.Now().UTC(), StateDigest: strings.Repeat("a", 64),
	}, Elements: []computer.NativeElement{{ID: "body", Name: "untrusted caption", Role: "document"}}}
	discover := api.Tool{Type: "function", Function: api.FunctionDef{Name: "computer_documents"}}
	save := func() {
		task.Steps = []agents.Step{{ID: 1, Type: "action", ToolName: "computer_observe", ToolArgs: "{}", ToolResult: documentJSON(view)}}
	}
	project := func(step int, offered ...api.Tool) string {
		message := api.ChatMessage{Role: "tool", Name: "computer_observe", Content: documentJSON(struct {
			computer.NativeView
			Step int `json:"offgrid_step_id"`
		}{view, step})}
		return projector.ProjectModelContext(task, []api.ChatMessage{message}, offered...)[0].StringContent()
	}
	const choice = "if_user_requests_document_work"
	save()
	got := project(1, discover)
	if !strings.Contains(got, choice) || !strings.Contains(got, "All observed controls are shown") || strings.Contains(got, "Search omitted controls") || !strings.Contains(got, `"arguments":{}`) {
		t.Fatal(got)
	}
	if len(task.Steps) != 1 || strings.Contains(task.Steps[0].ToolResult, choice) {
		t.Fatal("suggestion changed canonical evidence")
	}
	if name, _ := projector.NativeVerificationRead(task); name != "" {
		t.Fatal("generic observation triggered an unrequested host read", name)
	}
	if strings.Contains(project(1), choice) || strings.Contains(project(2, discover), choice) {
		t.Fatal("absent capability or unrelated evidence produced a choice")
	}
	view.Observation.Target.Surface = "other-window"
	if strings.Contains(project(1, discover), choice) {
		t.Fatal("wrong target received a document hint")
	}
	view.Observation.Target = target
	view.Observation.CapturedAt = time.Now().Add(-time.Minute)
	save()
	if strings.Contains(project(1, discover), choice) {
		t.Fatal("expired evidence produced a discovery hint")
	}
	view.Observation.CapturedAt = time.Now().UTC()
	view.Elements = append(view.Elements, computer.NativeElement{ID: "field", Role: "entry", Writable: true})
	save()
	if strings.Contains(project(1, discover), choice) {
		t.Fatal("ordinary form was treated as a document")
	}
}

func TestSelectedWindowSchemaPinsObservedReferencesWithoutMutatingTools(t *testing.T) {
	view := desktopContextFixture(computer.TargetIdentity{ID: "surface", OSSession: "os", ProcessGeneration: "process", Surface: "window", Driver: "windows-uia"}, "Registered app")
	raw, _ := json.Marshal(view)
	task := &agents.Task{Config: agents.AgentConfig{TaskFirst: true, ComputerSession: "session", ComputerDriver: "windows-uia"}, Steps: []agents.Step{{ID: 1, Type: "action", ToolName: "computer_observe", ToolResult: string(raw)}}}
	tool := nativeComputerTools()[1]
	before, _ := json.Marshal(tool)
	got := selectedWindowToolReferences(task, tool)
	encoded, _ := json.Marshal(got)
	if !strings.Contains(string(encoded), `"enum":["search-field"]`) || !strings.Contains(string(encoded), `"enum":["view"]`) {
		t.Fatalf("missing reference constraints: %s", encoded)
	}
	after, _ := json.Marshal(tool)
	if string(before) != string(after) || task.Steps[0].ToolResult != string(raw) {
		t.Fatal("mutated shared schema or evidence")
	}
	task.Steps = append(task.Steps, agents.Step{ID: 2, Type: "action", ToolName: "computer_replace_text", ToolArgs: `{"observation_id":"view","element":"search-field","text":"tourism"}`})
	stale, _ := json.Marshal(selectedWindowToolReferences(task, tool))
	if string(stale) != string(before) {
		t.Fatal("pinned invalidated references")
	}
	task.Steps = task.Steps[:1]
	task.Config.ComputerScope = "desktop"
	desktop, _ := json.Marshal(selectedWindowToolReferences(task, tool))
	if string(desktop) != string(before) {
		t.Fatal("canonical references mixed with desktop aliases")
	}
	task.Config.ComputerScope = ""
	task.Config.ComputerStepOffset = 1
	previous, _ := json.Marshal(selectedWindowToolReferences(task, tool))
	if string(previous) != string(before) {
		t.Fatal("reused prior session")
	}
}
