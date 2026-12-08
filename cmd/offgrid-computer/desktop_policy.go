package main

import (
	"context"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"os"

	"github.com/takuphilchan/offgrid-llm/internal/computer"
)

// The local Electron panel owns the gesture. The main process starts exactly
// one utility with its decision. Neither the service nor the workspace page
// receives either half of this hand-off. Consume it before launching any app.
type desktopPanelReceipt struct {
	token string
	owner computer.DesktopPermission
}

func takeDesktopPanelReceipt() *desktopPanelReceipt {
	token := os.Getenv("OFFGRID_DESKTOP_POLICY_RECEIPT")
	binding := os.Getenv("OFFGRID_DESKTOP_POLICY_BINDING")
	os.Unsetenv("OFFGRID_DESKTOP_POLICY_RECEIPT")
	os.Unsetenv("OFFGRID_DESKTOP_POLICY_BINDING")
	if len(token) != 64 || len(binding) > 4096 {
		return nil
	}
	var owner computer.DesktopPermission
	if _, err := hex.DecodeString(token); err != nil || json.Unmarshal([]byte(binding), &owner) != nil || owner.Validate() != nil {
		return nil
	}
	return &desktopPanelReceipt{token: token, owner: owner}
}

func (d *desktopWorker) acceptPanelPolicy(req request, trustedHost func() bool) (desktopPolicyChoice, error) {
	receipt := d.panelReceipt
	d.panelReceipt = nil
	if receipt == nil || req.Permission == nil || *req.Permission != receipt.owner ||
		subtle.ConstantTimeCompare([]byte(receipt.token), []byte(req.Receipt)) != 1 ||
		d.permission != nil || d.supervisor != nil || d.ctx.Err() != nil ||
		!trustedHost() || d.controller.Check() != nil || d.ctx.Err() != nil {
		return desktopPolicyChoice{}, computer.ErrControlScope
	}
	owner := receipt.owner
	d.permission = &owner
	return desktopPolicyChoice{Choice: "full_task", Enabled: true, SessionLifetime: 1}, nil
}

type desktopPolicyChoice struct {
	Choice          string `json:"choice"`
	Enabled         bool   `json:"enabled"`
	SessionLifetime int    `json:"session_lifetime,omitempty"`
}

func (d *desktopWorker) chooseDesktopPolicy(req request, show func(context.Context, computer.DesktopPolicyMenu) (string, error)) (desktopPolicyChoice, error) {
	var result desktopPolicyChoice
	if req.Permission == nil || req.Permission.Validate() != nil || req.Menu == nil || !req.Menu.Valid() ||
		d.ctx.Err() != nil || d.supervisor != nil || d.permission != nil || d.controller.Check() != nil {
		return result, computer.ErrControlScope
	}
	menu := *req.Menu
	if menu.Mode == computer.ApprovalFullTask {
		// A saved preference cannot mark a fresh process as already authorized.
		menu.Mode = ""
	}
	choice, err := show(d.ctx, menu)
	if err != nil {
		return result, err
	}
	if d.ctx.Err() != nil || d.controller.Check() != nil {
		return result, computer.ErrControlScope
	}
	switch choice {
	case "full_task":
		permission := *req.Permission
		d.permission = &permission
		result.Enabled = true
		result.SessionLifetime = 1
	case "ask_every_time", "scoped_changes", "settings", "dismissed":
	default:
		return result, computer.ErrControlScope
	}
	result.Choice = choice
	return result, nil
}
