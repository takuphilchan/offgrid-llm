//go:build windows && amd64

package main

import (
	"context"
	"errors"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/computer"
)

// These fixtures invoke the private protocol and worker without a real menu,
// window, input permission, or desktop action on the development machine.
func policyFixture(t *testing.T) (*desktopWorker, request, context.CancelFunc, *permissionDriver) {
	t.Helper()
	driver := &permissionDriver{identity: computer.TargetIdentity{ID: "desktop", OSSession: "fixture-os", ProcessGeneration: "desktop", Surface: "desktop", Driver: "windows-uia"}}
	controller, err := computer.NewDesktopController(driver)
	if err != nil {
		t.Fatal(err)
	}
	ctx, stop := context.WithCancel(context.Background())
	x, y := int32(-25), int32(200)
	req := request{Protocol: 3, ID: "menu", Kind: "choose_desktop_policy",
		Permission: &computer.DesktopPermission{Service: "http://127.0.0.1:11611", Workspace: "demo", Actor: "owner"},
		Menu:       &computer.DesktopPolicyMenu{Mode: computer.ApprovalFullTask, Locale: "fr-CA", X: &x, Y: &y}}
	return &desktopWorker{ctx: ctx, controller: controller}, req, stop, driver
}

func TestDesktopPolicyChoiceRequiresActualNativeSelection(t *testing.T) {
	for _, choice := range []string{"dismissed", "settings", "ask_every_time", "scoped_changes", "full_task", "unknown", "stop", "replaced desktop", "native error"} {
		t.Run(choice, func(t *testing.T) {
			d, req, stop, driver := policyFixture(t)
			defer stop()
			if !req.valid() {
				t.Fatal("valid native menu request rejected")
			}
			calls := 0
			result, err := d.chooseDesktopPolicy(req, func(_ context.Context, m computer.DesktopPolicyMenu) (string, error) {
				calls++
				if m.Mode != "" {
					t.Fatal("an ungranted Full preference was presented as active")
				}
				switch choice {
				case "stop":
					stop()
					return "full_task", nil
				case "replaced desktop":
					driver.identity.OSSession = "different-desktop"
					return "full_task", nil
				case "native error":
					return "full_task", errors.New("menu unavailable")
				}
				return choice, nil
			})
			if calls != 1 {
				t.Fatal("menu invocation count", calls)
			}
			full := choice == "full_task"
			if (d.permission != nil) != full || result.Enabled != full || (result.SessionLifetime == 1) != full {
				t.Fatalf("wrong authority after %q: %+v", choice, result)
			}
			if choice == "unknown" || choice == "stop" || choice == "replaced desktop" || choice == "native error" {
				if err == nil {
					t.Fatal("invalid or revoked choice continued")
				}
			} else if err != nil || result.Choice != choice {
				t.Fatal(result, err)
			}
			if full && (*d.permission != *req.Permission || d.permission == req.Permission) {
				t.Fatal("permission was not captured as an owned identity")
			}
		})
	}
}

func TestDesktopPolicyMenuRejectsMixedAuthorityAndBusyWorker(t *testing.T) {
	d, req, stop, _ := policyFixture(t)
	defer stop()
	for _, edit := range []func(*request){
		func(r *request) { r.Protocol = 2 },
		func(r *request) { r.Menu = nil },
		func(r *request) { r.Menu.X = nil },
		func(r *request) { r.Menu.Locale = "en\nApprove" },
		func(r *request) { r.Menu.Mode = "all" },
		func(r *request) { r.Permission = nil },
		func(r *request) { r.Kind = "enable_desktop" },
		func(r *request) { r.Prompt = "grant" },
		func(r *request) { r.SessionBound = true },
	} {
		r := req
		m := *req.Menu
		r.Menu = &m
		edit(&r)
		if r.valid() {
			t.Fatalf("invalid menu request accepted: %+v", r)
		}
	}
	refuse := func(context.Context, computer.DesktopPolicyMenu) (string, error) {
		t.Fatal("busy or stopped worker displayed another menu")
		return "", nil
	}
	d.permission = req.Permission
	if _, err := d.chooseDesktopPolicy(req, refuse); err == nil {
		t.Fatal("existing permission accepted")
	}
	d.permission = nil
	d.supervisor = new(computer.NativeSupervisor)
	if _, err := d.chooseDesktopPolicy(req, refuse); err == nil {
		t.Fatal("active task accepted")
	}
	d.supervisor = nil
	stop()
	if _, err := d.chooseDesktopPolicy(req, refuse); err == nil {
		t.Fatal("stopped worker accepted")
	}
}
