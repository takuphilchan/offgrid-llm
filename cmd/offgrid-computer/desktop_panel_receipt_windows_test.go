//go:build windows && amd64

package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/computer"
)

func TestPanelSelectionIsSingleUseAndBoundToTheLocalOwner(t *testing.T) {
	for _, fault := range []string{"", "unarmed", "other receipt", "workspace", "actor", "service", "focus", "lock", "stop", "existing grant"} {
		t.Run("case "+fault, func(t *testing.T) {
			d, req, cancel, driver := policyFixture(t)
			defer cancel()
			req.Menu, req.Kind, req.Receipt = nil, "accept_desktop_policy", strings.Repeat("11", 32)
			binding, err := json.Marshal(req.Permission)
			if err != nil {
				t.Fatal(err)
			}
			t.Setenv("OFFGRID_DESKTOP_POLICY_BINDING", string(binding))
			t.Setenv("OFFGRID_DESKTOP_POLICY_RECEIPT", req.Receipt)
			d.panelReceipt = takeDesktopPanelReceipt()
			if d.panelReceipt == nil || os.Getenv("OFFGRID_DESKTOP_POLICY_RECEIPT") != "" || os.Getenv("OFFGRID_DESKTOP_POLICY_BINDING") != "" {
				t.Fatal("receipt was not consumed from the environment")
			}
			if !req.valid() {
				t.Fatal("valid receipt rejected")
			}
			switch fault {
			case "unarmed":
				d.panelReceipt = nil
			case "other receipt":
				req.Receipt = strings.Repeat("12", 32)
			case "workspace":
				req.Permission.Workspace = "another"
			case "actor":
				req.Permission.Actor = "another"
			case "service":
				req.Permission.Service = "http://127.0.0.1:6543"
			case "lock":
				driver.identity.OSSession = "changed"
			case "stop":
				cancel()
			case "existing grant":
				d.permission = &computer.DesktopPermission{Workspace: "occupied"}
			}
			result, err := d.acceptPanelPolicy(req, func() bool { return fault != "focus" })
			if fault == "" {
				if err != nil || result.Choice != "full_task" || !result.Enabled || result.SessionLifetime != 1 || *d.permission != *req.Permission {
					t.Fatal(result, err)
				}
			} else if err == nil || result.Enabled || (d.permission != nil && d.permission.Workspace != "occupied") {
				t.Fatal("unexpected change to permission", fault)
			}
			d.permission = nil
			if _, err := d.acceptPanelPolicy(req, func() bool { return true }); err == nil || d.permission != nil {
				t.Fatal("reused receipt")
			}
		})
	}
}

func TestPanelReceiptCannotAuthorizeAnotherCommand(t *testing.T) {
	_, req, cancel, _ := policyFixture(t)
	defer cancel()
	req.Receipt = strings.Repeat("1", 64)
	if req.valid() {
		t.Fatal("chooser accepted an injected decision")
	}
	req.Kind = "accept_desktop_policy"
	if req.valid() {
		t.Fatal("mixed menu and receipt accepted")
	}
	req.Menu = nil
	req.Protocol = 2
	if req.valid() {
		t.Fatal("receipt accepted by old protocol")
	}
}
