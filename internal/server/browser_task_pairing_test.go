package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
)

func TestFullDesktopLifetimeRequiresNegotiatedLocalActivation(t *testing.T) {
	for _, tc := range []struct {
		name, mode        string
		request, activate bool
		pairOK, activeOK  bool
	}{
		{"old-peer", "full_task", false, false, true, true},
		{"no-enrollment", "full_task", false, true, true, false},
		{"bounded-fallback", "full_task", true, false, true, true},
		{"session-lifetime", "full_task", true, true, true, true},
		{"scoped", "scoped_changes", true, true, false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := taskFirstServer(t)
			s.workspaceID = "workspace"
			cfg := agents.DefaultAgentConfig()
			cfg.TaskFirst = true
			cfg.RequestedComputerScope = "desktop"
			cfg.RequestedComputerApprovalMode = tc.mode
			task, err := s.agentRunner.Create("Use editor", "model", "local-admin", cfg)
			if err != nil || task.PendingInput == nil {
				t.Fatal(task, err)
			}
			post := func(path, token string, payload map[string]any) *httptest.ResponseRecorder {
				t.Helper()
				raw, _ := json.Marshal(payload)
				r := httptest.NewRequest(http.MethodPost, path, strings.NewReader(string(raw)))
				r.Header.Set("Content-Type", "application/json")
				if token != "" {
					r.Header.Set("Authorization", "Bearer "+token)
				}
				w := httptest.NewRecorder()
				if path == "/api/v2/computer/pairing" {
					s.handleBrowserPairing(w, r)
				} else {
					s.browserTransport(http.NotFoundHandler()).ServeHTTP(w, r)
				}
				return w
			}
			input := map[string]any{"protocol_version": 3, "run_id": task.ID, "input_id": task.PendingInput.ID}
			if tc.request {
				input["session_bound"] = true
			}
			w := post("/api/v2/computer/pairing", "", input)
			if !tc.pairOK {
				if w.Code < 400 {
					t.Fatal("ineligible ticket", w.Body.String())
				}
				return
			}
			var issue struct {
				Code     string
				Eligible bool `json:"session_bound_eligible"`
			}
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &issue) != nil || issue.Code == "" || issue.Eligible != tc.request {
				t.Fatal(w.Code, w.Body.String())
			}
			target := computer.TargetIdentity{ID: "desktop", ProcessGeneration: "desktop", OSSession: "os", Surface: "desktop", Driver: "windows-uia"}
			w = post("/api/v2/computer/companion/pair", "", map[string]any{"protocol_version": 3, "code": issue.Code, "target": target, "approval_mode": tc.mode})
			var paired struct {
				Token    string
				Session  computer.BrowserSession
				Eligible bool `json:"session_bound_eligible"`
			}
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &paired) != nil || paired.Token == "" || paired.Eligible != tc.request || paired.Session.SessionBound {
				t.Fatal(w.Code, w.Body.String())
			}
			if s.browserHub.Check(task.Actor, paired.Session.ID, task.ID) == nil {
				t.Fatal("enrollment alone granted access")
			}
			options := map[string]any{}
			if tc.activate {
				options["session_bound"] = true
			}
			w = post("/api/v2/computer/companion/activate", paired.Token, options)
			if (w.Code == 200) != tc.activeOK {
				t.Fatal(w.Code, w.Body.String())
			}
			if tc.activeOK {
				var receipt struct {
					Active bool
					Bound  bool `json:"session_bound"`
				}
				if json.Unmarshal(w.Body.Bytes(), &receipt) != nil || !receipt.Active || receipt.Bound != tc.activate {
					t.Fatal(w.Body.String())
				}
				if s.browserHub.Check(task.Actor, paired.Session.ID, task.ID) != nil {
					t.Fatal("confirmed grant unavailable")
				}
			}
		})
	}
}

func TestBrowserTaskPairingActualSavedInputAndCompanion(t *testing.T) {
	s := taskFirstServer(t)
	s.workspaceID = "workspace"
	code, _ := s.browserHub.PairCode("local-admin")
	features := computer.BrowserFeatures{Discovery: 1, Workspace: 1, Structured: 1}
	origins := []string{"https://one.example", "https://two.example"}
	old, _, err := s.browserHub.PairBrowserFeatures(code, origins[0], 1, computer.ApprovalScopedChanges, features, origins)
	if err != nil {
		t.Fatal(err)
	}
	cfg := agents.DefaultAgentConfig()
	cfg.TaskFirst = true
	cfg.ComputerSession = old.ID
	cfg.ComputerDriver = "browser"
	cfg.ComputerApprovalMode = "scoped_changes"
	cfg.RequestedComputerApprovalMode = "scoped_changes"
	task, err := s.agentRunner.Create("Inspect the same owned browser", "model", "local-admin", cfg)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.browserHub.Reserve(task.Actor, old.ID, task.ID); err != nil {
		t.Fatal(err)
	}
	s.browserHub.StopSession(task.Actor, old.ID)
	if _, err = s.agentRunner.Pause(task.ID, task.Actor, true); err != nil {
		t.Fatal(err)
	}
	task, err = s.agentRunner.RequestAccess(task.ID, task.Actor, "browser", "Documentation", origins[0])
	if err != nil {
		t.Fatal(err)
	}
	body := map[string]any{"protocol_version": 1, "run_id": task.ID, "input_id": task.PendingInput.ID, "previous_session": old.ID, "approval_mode": "scoped_changes"}
	post := func(body map[string]any) *httptest.ResponseRecorder {
		encoded, _ := json.Marshal(body)
		r := httptest.NewRequest("POST", "/api/v2/computer/pairing", strings.NewReader(string(encoded)))
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		s.handleBrowserPairing(w, r)
		return w
	}
	for key, value := range map[string]any{"run_id": "run-other", "input_id": "input-other", "previous_session": "another", "approval_mode": "full_task", "protocol_version": 3, "unknown": true} {
		bad := map[string]any{}
		for k, v := range body {
			bad[k] = v
		}
		bad[key] = value
		if response := post(bad); response.Code < 400 {
			t.Fatal("invalid task pairing accepted", key, response.Body.String())
		}
	}
	response := post(body)
	var enrollment struct {
		Code string `json:"code"`
	}
	if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &enrollment) != nil || enrollment.Code == "" {
		t.Fatal(response.Code, response.Body.String())
	}
	pair, _ := json.Marshal(map[string]any{"code": enrollment.Code, "origin": origins[0], "protocol_version": 1, "approval_mode": "scoped_changes", "browser_features": features, "browser_origins": origins})
	request := httptest.NewRequest("POST", "/api/v2/computer/companion/pair", strings.NewReader(string(pair)))
	request.Header.Set("Content-Type", "application/json")
	result := httptest.NewRecorder()
	s.browserTransport(http.NotFoundHandler()).ServeHTTP(result, request)
	var paired struct {
		Session computer.BrowserSession `json:"session"`
	}
	if result.Code != 200 || json.Unmarshal(result.Body.Bytes(), &paired) != nil || paired.Session.RunID != task.ID || paired.Session.InputID != task.PendingInput.ID {
		t.Fatal(result.Code, result.Body.String())
	}
	if err = s.browserHub.ReserveTask(task.Actor, paired.Session.ID, "run-other"); err == nil {
		t.Fatal("other task claimed renewal")
	}
	if _, err = s.browserHub.ExecuteAuthorized(context.Background(), task.Actor, paired.Session.ID, "run-other", "call", "browser_observe", json.RawMessage("{}"), "auto"); err == nil {
		t.Fatal("other task dispatched")
	}
	identity := httptest.NewRecorder()
	s.handleSystemIdentity(identity, httptest.NewRequest("GET", "/api/v2/system", nil))
	if !strings.Contains(identity.Body.String(), "browser-task-pairing-v1") {
		t.Fatal("missing additive capability")
	}
}
