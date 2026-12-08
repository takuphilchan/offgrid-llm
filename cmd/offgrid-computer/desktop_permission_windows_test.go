//go:build windows && amd64

package main

import (
	"context"
	"sync/atomic"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/computer"
)

// Pure authority fixture: no real native driver, dialogs, input or application launch.
type permissionDriver struct {
	computer.NativeAdapter
	identity computer.TargetIdentity
}

func (d *permissionDriver) DesktopIdentity() (computer.TargetIdentity, error)      { return d.identity, nil }
func (d *permissionDriver) TargetExecutable(computer.NativeTarget) (string, error) { return "", nil }

func TestDesktopTaskReviewRetainsExactlyTheNativeChoice(t *testing.T) {
	for _, choice := range []string{"task", "session", "dismissed", "cancelled owner", "wrong actor"} {
		t.Run(choice, func(t *testing.T) {
			d, menu, stop, driver := policyFixture(t)
			defer stop()
			journal, err := computer.OpenNativeJournal(t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			defer journal.Close()
			d.driver, d.active, d.journal = driver, &atomic.Pointer[computer.NativeSupervisor]{}, journal
			defer d.stop()
			authority := &computer.DesktopAuthority{Workspace: menu.Permission.Workspace, Binding: computer.ControlBinding{Actor: menu.Permission.Actor, Task: "first", Companion: "session", Session: "session", Target: driver.identity}}
			req := request{Protocol: 3, ID: "req", Kind: "grant_desktop", Permission: menu.Permission, Desktop: authority, ApprovalMode: computer.ApprovalFullTask, Prompt: "Open the editor", SessionBound: true}
			if !req.valid() {
				t.Fatal("private enrollment rejected")
			}
			calls := 0
			d.taskReview = func(_ context.Context, prompt string, mode computer.ApprovalMode) string {
				calls++
				if prompt != req.Prompt || mode != req.ApprovalMode {
					t.Fatal("wrong review")
				}
				if choice == "cancelled owner" {
					stop()
					return "session"
				}
				return choice
			}
			if choice == "wrong actor" {
				authority.Binding.Actor = "another-owner"
			}
			first, err := d.call(req)
			if choice != "task" && choice != "session" {
				if err == nil || d.permission != nil || d.active.Load() != nil || (choice == "wrong actor" && calls != 0) {
					t.Fatal("unexpected authority", choice, first, err)
				}
				return
			}
			if err != nil || calls != 1 {
				t.Fatal("review", first, err, calls)
			}
			receipt := first.(map[string]any)
			if choice == "task" {
				if d.permission != nil || receipt["remembered"] != nil || receipt["session_bound"] != nil || receipt["remaining_actions"] != computer.DesktopActionBudget {
					t.Fatal("one task promoted", receipt)
				}
				return
			}
			if d.permission == nil || receipt["remembered"] != true || receipt["session_bound"] != true {
				t.Fatal("missing session consent", receipt)
			}
			if _, err = d.call(request{Kind: "release_desktop"}); err != nil {
				t.Fatal(err)
			}
			authority.Binding.Task = "second"
			req.Permission, req.Service, req.SessionBound, req.ApprovalMode = nil, menu.Permission.Service, false, computer.ApprovalAskEveryTime
			next, err := d.call(req)
			if err != nil || calls != 1 || d.mode != computer.ApprovalAskEveryTime || next.(map[string]any)["remaining_actions"] != computer.DesktopActionBudget {
				t.Fatal("lost strict task policy or prompted again", calls, next, err)
			}
		})
	}
}

func TestDesktopSessionPermissionReleasesTaskNotConsent(t *testing.T) {
	driver := &permissionDriver{identity: computer.TargetIdentity{ID: "desktop", OSSession: "fixture-os", ProcessGeneration: "desktop", Surface: "desktop", Driver: "windows-uia"}}
	controller, err := computer.NewDesktopController(driver)
	if err != nil {
		t.Fatal(err)
	}
	journal, err := computer.OpenNativeJournal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer journal.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	d := &desktopWorker{driver: driver, controller: controller, journal: journal, ctx: ctx, active: &atomic.Pointer[computer.NativeSupervisor]{}, permission: &computer.DesktopPermission{Service: "http://127.0.0.1:11611", Workspace: "workspace", Actor: "owner"}}
	defer d.stop()
	authority := &computer.DesktopAuthority{Workspace: "workspace", Binding: computer.ControlBinding{Actor: "owner", Task: "first", Companion: "companion", Session: "session", Target: driver.identity}}
	grant := request{Kind: "grant_desktop", Desktop: authority, Service: d.permission.Service, ApprovalMode: computer.ApprovalFullTask, Prompt: "Owned test"}
	first, err := d.call(grant)
	if err != nil {
		t.Fatal(err)
	}
	if receipt := first.(map[string]any); receipt["session_bound"] != nil || receipt["remaining_actions"] != computer.DesktopActionBudget {
		t.Fatal("legacy grant lifetime changed", receipt)
	}
	previous := d.supervisor
	d.prepared["old"] = desktopPreparation{}
	if _, err := d.call(request{Kind: "release_desktop"}); err != nil {
		t.Fatal(err)
	}
	if previous.Check() == nil || d.supervisor != nil || d.active.Load() != nil || len(d.prepared) != 0 || d.permission == nil {
		t.Fatal("task authority survived release or root permission was lost")
	}
	if _, err := d.call(request{Kind: "applications"}); err == nil {
		t.Fatal("idle permission dispatched without a task grant")
	}
	authority.Binding.Task = "next"
	grant.SessionBound = true
	rootPermission := d.permission
	d.permission = nil
	if _, err := d.call(grant); err == nil {
		t.Fatal("session-bound task issued without explicit host permission")
	}
	d.permission = rootPermission
	for _, field := range []string{"actor", "workspace", "policy", "service"} {
		bad := grant
		a := *authority
		bad.Desktop = &a
		switch field {
		case "actor":
			a.Binding.Actor = "other"
		case "workspace":
			a.Workspace = "other"
		case "policy":
			bad.ApprovalMode = computer.ApprovalAskEveryTime
		case "service":
			bad.Service = "http://127.0.0.1:9"
		}
		if _, err := d.call(bad); err == nil {
			t.Fatal("broadened", field)
		}
	}
	next, err := d.call(grant)
	if err != nil {
		t.Fatal(err)
	}
	if receipt := next.(map[string]any); receipt["session_bound"] != true || receipt["remaining_actions"] != nil || receipt["expires_at"] != nil {
		t.Fatal("bad session-bound receipt", receipt)
	}
	if d.supervisor == previous || d.authority.Binding.Task != "next" {
		t.Fatal("did not create separate authority")
	}
	driver.identity.OSSession = "different"
	if _, err := d.call(request{Kind: "release_desktop"}); err == nil {
		t.Fatal("adopted a different signed-in desktop")
	}
	cancel()
	if _, err := d.call(grant); err == nil {
		t.Fatal("revoked worker reused consent")
	}
}
