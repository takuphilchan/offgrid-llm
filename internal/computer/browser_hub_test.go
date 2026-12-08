package computer

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestSessionBoundFullDesktopTracksHeartbeatAcrossBudgetAndTime(t *testing.T) {
	h := NewBrowserHub()
	target := TargetIdentity{ID: "desktop", OSSession: "signed-in", ProcessGeneration: "desktop", Surface: "desktop", Driver: "windows-uia"}
	pair := func(bound bool) (*BrowserSession, string) {
		t.Helper()
		code, err := h.PairTaskCodeWithLifetime("owner", "run", "input", "workspace", ApprovalFullTask, bound)
		if err != nil {
			t.Fatal(err)
		}
		s, token, err := h.PairDesktop(code, target, ApprovalFullTask)
		if err != nil || s.SessionBoundEligible != bound || s.SessionBound {
			t.Fatal(s, err)
		}
		return s, token
	}
	if _, err := h.PairTaskCodeWithLifetime("owner", "run", "input", "workspace", ApprovalScopedChanges, true); err == nil {
		t.Fatal("scoped task requested indefinite lifetime")
	}
	code, _ := h.PairTaskCodeWithLifetime("owner", "run", "input", "workspace", ApprovalFullTask, true)
	other := target
	other.Driver = "macos-accessibility"
	if _, _, err := h.PairDesktop(code, other, ApprovalFullTask); err == nil {
		t.Fatal("non-Windows target consumed session grant")
	}
	s, token := pair(true)
	if h.Check("owner", s.ID, "run") == nil || h.ActivateDesktopWithLifetime(token, true) != nil || h.ActivateDesktopWithLifetime(token, true) != nil || h.ActivateDesktop(token) == nil {
		t.Fatal("activation changed lifetime or skipped consent")
	}
	h.sessions[s.ID].ExpiresAt = time.Now().Add(-time.Hour)
	if h.Check("intruder", s.ID, "run") == nil || h.Check("owner", s.ID, "other") == nil {
		t.Fatal("session crossed work or actor")
	}
	if _, err := h.DesktopScope("owner", s.ID, "run", "other", "workspace"); err == nil {
		t.Fatal("session crossed input")
	}
	if _, err := h.DesktopScope("owner", s.ID, "run", "input", "other"); err == nil {
		t.Fatal("session crossed workspace")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		for i := 0; i <= DesktopActionBudget; i++ {
			if _, err := h.Execute(ctx, "owner", s.ID, "run", fmt.Sprint(i), "computer_activate", json.RawMessage("{}")); err != nil {
				done <- err
				return
			}
		}
		done <- nil
	}()
	for i := 0; i <= DesktopActionBudget; i++ {
		for {
			if ctx.Err() != nil {
				t.Fatal(ctx.Err())
			}
			action, err := h.Poll(token)
			if err != nil {
				t.Fatal(err)
			}
			if action == nil {
				runtime.Gosched()
				continue
			}
			if action.ID != fmt.Sprintf("run:%d", i) || action.Binding == nil || action.Binding.Actor != "owner" || action.Binding.Target != target {
				t.Fatal("misbound or duplicate action", action.ID)
			}
			if err := h.Reply(token, BrowserReply{ID: action.ID, Result: "ok"}); err != nil {
				t.Fatal(err)
			}
			break
		}
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if views := h.List("owner"); len(views) != 1 || !views[0].SessionBound || views[0].Remaining != -1 || views[0].State != "in_use" {
		t.Fatal(views)
	}
	h.sessions[s.ID].seen = time.Now().Add(-time.Minute)
	if h.Heartbeat(token) == nil {
		t.Fatal("expired heartbeat revived")
	}
	s, token = pair(true)
	if h.ActivateDesktopWithLifetime(token, true) != nil {
		t.Fatal("second session failed")
	}
	h.StopTask("owner", "run")
	if h.Heartbeat(token) == nil || h.ActivateDesktopWithLifetime(token, true) == nil {
		t.Fatal("stopped session revived")
	}
	s, token = pair(false)
	if h.ActivateDesktopWithLifetime(token, true) == nil || h.ActivateDesktop(token) != nil || h.ActivateDesktopWithLifetime(token, true) == nil {
		t.Fatal("legacy session changed lifetime")
	}
	h.sessions[s.ID].Remaining = 0
	if h.Check("owner", s.ID, "run") == nil {
		t.Fatal("legacy budget lifted")
	}
	h.sessions[s.ID].Remaining = 1
	h.sessions[s.ID].ExpiresAt = time.Now().Add(-time.Second)
	if h.Heartbeat(token) == nil {
		t.Fatal("legacy expiry lifted")
	}
}

func paired(t *testing.T) (*BrowserHub, *BrowserSession, string) {
	t.Helper()
	h := NewBrowserHub()
	code, err := h.PairCode("alice")
	if err != nil {
		t.Fatal(err)
	}
	s, token, err := h.Pair(code, "https://example.com", 1)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err = h.Pair(code, "https://example.com", 1); err == nil {
		t.Fatal("pairing code reused")
	}
	return h, s, token
}

func TestDemoPairingDoesNotEnableArbitraryLocalOrigins(t *testing.T) {
	h := NewBrowserHub()
	code, err := h.PairCode("alice")
	if err != nil {
		t.Fatal(err)
	}
	for _, origin := range []string{"http://127.0.0.1:11611", "offgrid-demo://other", "offgrid-demo://research/path", "offgrid-demo://research?url=http://localhost"} {
		if _, _, err := h.Pair(code, origin, ProtocolVersion); err == nil {
			t.Fatalf("accepted %s", origin)
		}
	}
	session, _, err := h.Pair(code, "offgrid-demo://research", ProtocolVersion)
	if err != nil || session.Origin != "offgrid-demo://research" {
		t.Fatalf("demo: %v %v", session, err)
	}
}
func TestBrowserPairingScopeAndExpiry(t *testing.T) {
	h, s, token := paired(t)
	if len(h.List("bob")) != 0 || h.Check("bob", s.ID, "") == nil {
		t.Fatal("cross-user session")
	}
	if _, err := h.Poll("forged"); err == nil {
		t.Fatal("invalid token accepted")
	}
	if _, err := h.Poll(token); err != nil {
		t.Fatal(err)
	}
	h.mu.Lock()
	h.sessions[s.ID].ExpiresAt = time.Now().Add(-time.Second)
	h.mu.Unlock()
	if _, err := h.Poll(token); err == nil {
		t.Fatal("expired session accepted")
	}
}
func TestBrowserDispatchCannotReplayOrChangeRun(t *testing.T) {
	h, s, token := paired(t)
	done := make(chan error, 1)
	go func() {
		_, err := h.Execute(context.Background(), "alice", s.ID, "run", "call", "browser_observe", json.RawMessage(`{}`))
		done <- err
	}()
	var a *BrowserAction
	deadline := time.Now().Add(time.Second)
	for a == nil && time.Now().Before(deadline) {
		a, _ = h.Poll(token)
		time.Sleep(time.Millisecond)
	}
	if a == nil {
		t.Fatal("no action")
	}
	if duplicate, _ := h.Poll(token); duplicate != nil {
		t.Fatal("action redelivered")
	}
	if h.Check("alice", s.ID, "other-run") == nil {
		t.Fatal("session reused across active runs")
	}
	if h.Reply(token, BrowserReply{ID: "forged", Result: `{}`}) == nil {
		t.Fatal("wrong call result accepted")
	}
	if err := h.Reply(token, BrowserReply{ID: a.ID, Result: `{"observed":true}`}); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	h.Stop("alice")
	if h.Heartbeat(token) == nil {
		t.Fatal("stopped token still valid")
	}
}

func TestBrowserCaptureIsPendingBoundTransientAndSingleUse(t *testing.T) {
	h, session, token := paired(t)
	done := make(chan error, 1)
	go func() {
		_, err := h.Execute(context.Background(), "alice", session.ID, "run", "capture", "browser_capture", json.RawMessage(`{"observation_id":"observed"}`))
		done <- err
	}()
	var action *BrowserAction
	deadline := time.Now().Add(time.Second)
	for action == nil && time.Now().Before(deadline) {
		action, _ = h.Poll(token)
		time.Sleep(time.Millisecond)
	}
	if action == nil {
		t.Fatal("capture action was not delivered")
	}
	picture := image.NewRGBA(image.Rect(0, 0, 2, 2))
	picture.Set(0, 0, color.White)
	var content bytes.Buffer
	if err := png.Encode(&content, picture); err != nil {
		t.Fatal(err)
	}
	reference, err := h.StoreCapture(token, action.ID, "observed", "image/png", 2, 2, base64.StdEncoding.EncodeToString(content.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	if err := h.Reply(token, BrowserReply{ID: action.ID, Result: `{"captured":true}`}); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if _, err := h.ResolveCapture("bob", session.ID, "run", reference); err == nil {
		t.Fatal("cross-actor capture access was accepted")
	}
	// A failed actor check consumes nothing belonging to another actor only when
	// the reference is invalid; resolve a fresh image for the positive case.
	// StoreCapture cannot run after the action completed, so repeat the action.
	go func() {
		_, err := h.Execute(context.Background(), "alice", session.ID, "run", "capture-2", "browser_capture", json.RawMessage(`{"observation_id":"observed-2"}`))
		done <- err
	}()
	action = nil
	deadline = time.Now().Add(time.Second)
	for action == nil && time.Now().Before(deadline) {
		action, _ = h.Poll(token)
		time.Sleep(time.Millisecond)
	}
	reference, err = h.StoreCapture(token, action.ID, "observed-2", "image/png", 2, 2, base64.StdEncoding.EncodeToString(content.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	if err := h.Reply(token, BrowserReply{ID: action.ID, Result: `{"captured":true}`}); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	dataURL, err := h.ResolveCapture("alice", session.ID, "run", reference)
	if err != nil || !strings.HasPrefix(dataURL, "data:image/png;base64,") {
		t.Fatalf("capture was not resolved: %v", err)
	}
	if _, err := h.ResolveCapture("alice", session.ID, "run", reference); err == nil {
		t.Fatal("capture reference was reusable")
	}
}
func TestBrowserCancellationLeavesUncertainOutcome(t *testing.T) {
	h, s, _ := paired(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := h.Execute(ctx, "alice", s.ID, "run", "call", "browser_click", json.RawMessage(`{}`))
	if !errors.Is(err, ErrUncertain) {
		t.Fatalf("outcome: %v", err)
	}
	if len(h.List("alice")) != 0 {
		t.Fatal("cancelled session remains live")
	}
}

func TestNativeValidationReplyDoesNotMasqueradeAsDisconnect(t *testing.T) {
	h := NewBrowserHub()
	code, err := h.PairCode("alice")
	if err != nil {
		t.Fatal(err)
	}
	target := TargetIdentity{ID: "window", OSSession: "desktop", ProcessGeneration: "process", Surface: "surface", Driver: "windows-uia"}
	session, token, err := h.PairNative(code, "Editor", target, ControlProtocolVersion)
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() {
		_, executeErr := h.ExecuteAuthorized(context.Background(), "alice", session.ID, "run", "prepare", "computer_prepare", json.RawMessage(`{}`), "prepare")
		done <- executeErr
	}()
	var action *BrowserAction
	deadline := time.Now().Add(time.Second)
	for action == nil && time.Now().Before(deadline) {
		action, _ = h.Poll(token)
		time.Sleep(time.Millisecond)
	}
	if action == nil {
		t.Fatal("native action was not delivered")
	}
	if err := h.Reply(token, BrowserReply{ID: action.ID, Error: "computer_invalid_action"}); err != nil {
		t.Fatal(err)
	}
	if err := <-done; !errors.Is(err, ErrInvalidControl) {
		t.Fatalf("validation error was reported as %v", err)
	}
	if got := h.List("alice"); len(got) != 1 {
		t.Fatal("safe validation failure stopped the native session")
	}
}

func TestBrowserSessionReservationAndPresentation(t *testing.T) {
	h, s, _ := paired(t)
	if got := h.List("alice"); len(got) != 1 || got[0].State != "ready" {
		t.Fatal("fresh session not ready")
	}
	if err := h.Reserve("bob", s.ID, "wrong"); err == nil {
		t.Fatal("cross actor reservation")
	}
	if err := h.Reserve("alice", s.ID, "run-a"); err != nil {
		t.Fatal(err)
	}
	if err := h.Reserve("alice", s.ID, "run-b"); err == nil {
		t.Fatal("session reserved twice")
	}
	got := h.List("alice")
	if got[0].State != "in_use" || got[0].RunID != "run-a" {
		t.Fatal("used session advertised as ready")
	}
	if h.Check("alice", s.ID, "") == nil {
		t.Fatal("new submission allowed on reserved session")
	}
	if h.Check("alice", s.ID, "run-a") != nil {
		t.Fatal("owning task lost session")
	}
}
