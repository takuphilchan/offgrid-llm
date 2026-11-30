package server

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestReturnToDocumentFocusNeedsCurrentWindowAndIndependentRead(t *testing.T) {
	for _, fault := range []string{"none", "different-surface", "forged-hint", "no-focus-ack", "missing-inventory", "different-tab", "changed-text", "intervening-navigation"} {
		t.Run(fault, func(t *testing.T) {
			task, _, inventory, read := documentGuardFixture("replace_value")
			task.Config.NativeActionContractVersion = agents.NativeActionContractVersion
			task.Config.ComputerScope = "desktop"
			ref := &computer.DocumentReference{Binding: read.Binding, SHA256: read.TextSHA256}
			ref.Binding.Target.ID = "previous-address"
			task.Config.PreviousDocument = ref
			task.Workflow.Checks = nil
			window := computer.DesktopSurface{NativeTarget: computer.NativeTarget{Identity: inventory.Observation.Target, Title: "Workshop"}, Application: "editor"}
			target := window.Identity.ID
			if fault == "different-surface" {
				window.Identity.Surface = "swapped"
			}
			if fault == "forged-hint" {
				target = "invented"
			}
			task.Steps = []agents.Step{{ID: 1, Type: "action", ToolName: "computer_windows", ToolResult: documentJSON(map[string]any{"surfaces": []computer.DesktopSurface{window}, "previous_document_window_id": target})}}
			call := api.ToolCall{ID: "return", Function: api.FunctionCall{Name: "computer_focus_window", Arguments: documentJSON(map[string]string{"target_id": target})}}
			tools := &browserRunTools{}
			check, err := tools.DeriveNativeActionExpectation(task, call)
			if fault == "forged-hint" {
				if check != nil || !errors.Is(err, computer.ErrStaleObservation) {
					t.Fatalf("invented target was not rejected before focus: check=%+v err=%v", check, err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			wantKind := "document_window_returned"
			if fault == "different-surface" {
				// A real, different window can be selected. Its focus must
				// never attest that we returned to the previous document.
				wantKind = "window_selected"
			}
			if check == nil || check.Kind != wantKind || check.TargetID != target {
				t.Fatalf("wrong focus contract for %s: %+v", target, check)
			}
			task.Workflow.Checks = []agents.OutcomeCheck{{Expectation: *check, ActionDerivedCallID: call.ID}}
			task.Steps = append(task.Steps, agents.Step{ID: 2, CallID: call.ID, Type: "action", ToolName: call.Function.Name, ToolArgs: call.Function.Arguments})
			if fault == "no-focus-ack" {
				task.Steps[1].Type = "tool_error"
			}
			if fault == "intervening-navigation" {
				task.Steps = append(task.Steps, agents.Step{ID: 3, Type: "action", ToolName: "computer_focus_window"})
			}
			if fault == "different-tab" {
				ref.Binding.Container = "other-tab"
			}
			if fault == "changed-text" {
				ref.SHA256 = computer.DocumentTextDigest("different text")
			}
			if fault != "missing-inventory" {
				task.Steps = append(task.Steps, agents.Step{ID: len(task.Steps) + 1, Type: "action", ToolName: "computer_documents", ToolResult: documentJSON(inventory)})
			}
			task.Steps = append(task.Steps, agents.Step{ID: len(task.Steps) + 1, Type: "action", ToolName: "computer_read_text", ToolResult: documentJSON(read), Timestamp: time.Now()})
			assessed := tools.AssessWorkflow(task)[0]
			if (assessed.State == "verified") != (fault == "none") {
				t.Fatalf("unexpected return evidence: %+v", assessed)
			}
		})
	}
}

func TestConversationRetainsOnlyVerifiedHostDocument(t *testing.T) {
	prior, action, read := documentAssessmentFixture("document_edit_matches")
	prior.Steps[1].ToolResult = documentJSON(action)
	prior.Steps[2].ToolResult = documentJSON(read)
	prior.Workflow.Checks = (&browserRunTools{}).AssessWorkflow(prior)
	var history conversationHistory
	history.rememberVerifiedDocument(prior)
	history.rememberVerifiedDocument(&agents.Task{Config: agents.AgentConfig{ComputerDriver: "browser"}})
	child := *prior
	child.ParentID = "delegated-work"
	if ref, _ := verifiedDocumentReference(&child); ref != nil {
		t.Fatal("child task selected a native continuation")
	}
	prior.Steps[2].ToolName = "mcp_computer_read_text"
	prior.Steps[2].Timestamp = time.Now().Add(time.Second)
	if ref, _ := verifiedDocumentReference(prior); ref != nil {
		t.Fatal("untrusted result admitted as host evidence")
	}
	history.rememberVerifiedDocument(prior)
	var config agents.AgentConfig
	history.apply(&config)
	if config.PreviousDocument == nil || !config.PreviousDocument.MatchesRead(read) || config.ComputerSession != "" || config.ComputerDriver != "" ||
		len(config.ConversationContext) != 1 || !strings.Contains(config.ConversationContext[0].StringContent(), "fresh read-back") {
		t.Fatal("expected document evidence without any native session or grant", config.PreviousDocument)
	}
}

func TestDesktopWindowListingMakesFocusAvailable(t *testing.T) {
	// The desktop companion returns a "surfaces" envelope. Each listed item's
	// identity.id is a fresh action address, even for a previously seen editor.
	task := &agents.Task{Config: agents.AgentConfig{ComputerScope: "desktop"}}
	_, _, inv, _ := documentGuardFixture("replace_value")
	surface := computer.DesktopSurface{NativeTarget: computer.NativeTarget{Identity: inv.Observation.Target, Title: "Workshop"}, Application: "editor"}
	for _, field := range []string{"surfaces", "windows"} {
		task.Steps = []agents.Step{{Type: "action", ToolName: "computer_focus_window"}, {Type: "action", ToolName: "computer_windows", ToolResult: documentJSON(map[string]any{field: []computer.DesktopSurface{surface}})}}
		if !desktopPlanningTool(task, "computer_focus_window") || desktopPlanningTool(task, "computer_documents") {
			t.Fatal("listing must offer focus and invalidate old document selection", field)
		}
	}
	_, _, _, read := documentGuardFixture("replace_value")
	ref := &computer.DocumentReference{Binding: read.Binding, SHA256: read.TextSHA256}
	ref.Binding.Target.ID = "outdated-window-address"
	for _, candidates := range [][]computer.DesktopSurface{{surface}, {}, {surface, surface}} {
		var result struct {
			WindowID string `json:"previous_document_window_id"`
		}
		raw := annotateDocumentWindow(ref, documentJSON(map[string]any{"surfaces": candidates}))
		if json.Unmarshal([]byte(raw), &result) != nil || (result.WindowID == surface.Identity.ID) != (len(candidates) == 1) {
			t.Fatal("expected only the fresh, uniquely matched window address", result)
		}
	}
}

func TestDocumentContinuationRequiresCurrentWindowEditorAndText(t *testing.T) {
	for _, fault := range []string{"none", "window", "process", "login", "tab", "editor", "generation", "revision", "digest", "expired"} {
		t.Run(fault, func(t *testing.T) {
			next, args, inv, read := documentGuardFixture("replace_value")
			previous := read.Binding
			previous.Target.ID, previous.Observation = "previous-action-address", "previous-observation"
			ref := &computer.DocumentReference{Binding: previous, SHA256: read.TextSHA256}
			next.Config.PreviousDocument = ref
			switch fault {
			case "window":
				ref.Binding.Target.Surface = "another-window"
			case "process":
				ref.Binding.Target.ProcessGeneration = "another-process"
			case "login":
				ref.Binding.Target.OSSession = "another-login"
			case "tab":
				ref.Binding.Container = "another-tab"
			case "editor":
				ref.Binding.Editor = "another-editor"
			case "generation":
				ref.Binding.Generation = "another-generation"
			case "revision":
				ref.Binding.Revision = "another-revision"
			case "digest":
				ref.SHA256 = computer.DocumentTextDigest("manually edited")
			case "expired":
				next.ComputerSessionExpired = true
			}
			err := guardDocumentContinuation(next, "computer_replace_text", []byte(documentJSON(args)))
			if (err == nil) != (fault == "none") {
				t.Fatalf("unexpected edit admission for %s: %v", fault, err)
			}
			mayRead := fault == "none" || fault == "revision" || fault == "digest"
			if err := guardDocumentContinuation(next, "computer_read_text", nil); (err == nil) != mayRead {
				t.Fatalf("unexpected read admission for %s: %v", fault, err)
			}
			if fault == "none" || fault == "window" {
				selectArgs := []byte(documentJSON(map[string]string{"observation_id": inv.Observation.ID, "document": read.Binding.Document}))
				err := guardDocumentContinuation(next, "computer_select_document", selectArgs)
				if (err == nil) != (fault == "none") {
					t.Fatal("tab selection crossed a surface boundary", err)
				}
			}
		})
	}
}

func TestDocumentContinuationAdvancesAfterVerifiedHostAction(t *testing.T) {
	task, action, read := documentAssessmentFixture("document_edit_matches")
	previous := *action.Before
	previous.Target.ID = "old-window-address"
	task.Config.PreviousDocument = &computer.DocumentReference{Binding: previous, SHA256: action.PreimageSHA256}
	task.Steps[1].ToolResult = documentJSON(action)
	if !continuedDocument(task).MatchesRead(read) {
		t.Fatal("independent read of corrected content rejected")
	}
	task.Steps[1].Type = "uncertain"
	if continuedDocument(task).MatchesRead(read) {
		t.Fatal("uncertain input advanced expected revision")
	}
	task.Steps[1].Type = "action"
	task.Config.PreviousDocument.SHA256 = computer.DocumentTextDigest("different preimage")
	if continuedDocument(task).MatchesRead(read) {
		t.Fatal("input on a different preimage advanced expected revision")
	}
	task.Steps = nil
	if err := guardDocumentContinuation(task, "computer_read_text", nil); !errors.Is(err, computer.ErrDocumentChanged) {
		t.Fatalf("missing live inventory permitted a stale read: %v", err)
	}
}
