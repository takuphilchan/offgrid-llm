package computer

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"
)

type readinessAdapter struct {
	*desktopFixtureAdapter
	observations int
	observe      func(context.Context) (NativeView, error)
	surfaces     int
	surface      func() ([]NativeTarget, error)
}

func (d *readinessAdapter) Observe(ctx context.Context) (NativeView, error) {
	d.observations++
	if d.observe != nil {
		return d.observe(ctx)
	}
	return d.desktopFixtureAdapter.Observe(ctx)
}
func (d *readinessAdapter) Targets() ([]NativeTarget, error) {
	d.surfaces++
	if d.surface != nil {
		return d.surface()
	}
	return d.desktopFixtureAdapter.Targets()
}

func TestApplicationReadinessNeverFabricatesZeroTarget(t *testing.T) {
	for _, state := range []string{"surface_unavailable", "observation_unavailable", "unsupported_identity"} {
		t.Run(state, func(t *testing.T) {
			c, fixture := desktopControllerFixture(t)
			d := &readinessAdapter{desktopFixtureAdapter: fixture}
			c.driver, c.provider = d, d
			switch state {
			case "surface_unavailable":
				fixture.targets = nil
			case "observation_unavailable":
				d.observe = func(context.Context) (NativeView, error) { return NativeView{}, errors.New("provider unavailable") }
			case "unsupported_identity":
				app := c.apps["editor"]
				app.kind = "unknown-identity"
				c.apps["editor"] = app
			}
			ctx, cancel := context.WithTimeout(context.Background(), 40*time.Millisecond)
			defer cancel()
			result, err := c.VerifyApplication(ctx, "editor")
			if err != nil || result.Verified || result.Readiness != state || result.Target != nil || result.View != nil {
				t.Fatal(result, err)
			}
			data, _ := json.Marshal(result)
			if strings.Contains(string(data), `"target"`) || strings.Contains(string(data), `"view"`) {
				t.Fatal(string(data))
			}
			if fixture.focus != 0 {
				t.Fatal("readiness focused application")
			}
		})
	}
}

func TestApplicationReadinessDelayedSurfaceAndCancellation(t *testing.T) {
	c, fixture := desktopControllerFixture(t)
	d := &readinessAdapter{desktopFixtureAdapter: fixture}
	c.driver, c.provider = d, d
	d.surface = func() ([]NativeTarget, error) {
		if d.surfaces < 2 {
			return nil, nil
		}
		return fixture.targets, nil
	}
	result, err := c.VerifyApplication(context.Background(), "editor")
	if err != nil || !result.Verified || result.Readiness != "ready" || result.Target == nil || result.View == nil || d.surfaces != 2 || fixture.focus != 0 {
		t.Fatal(result, err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := c.VerifyApplication(ctx, "editor"); !errors.Is(err, context.Canceled) {
		t.Fatal("cancellation lost", err)
	}
	fixture.identity.OSSession = "revoked"
	if _, err := c.VerifyApplication(context.Background(), "editor"); !errors.Is(err, ErrControlScope) {
		t.Fatal("revocation lost", err)
	}
}

func TestApplicationReadinessDoesNotSelectOneOfTwoEditorWindows(t *testing.T) {
	c, d := desktopControllerFixture(t)
	d.targets[1].Title = "Workshop"
	second := d.targets[1]
	second.Title = "Home"
	second.Identity.ID = "second-editor-window"
	second.Identity.Surface = "second-editor-surface"
	d.paths[second.Identity.ID] = d.paths[d.targets[1].Identity.ID]
	d.targets = append(d.targets, second)
	result, err := c.VerifyApplication(context.Background(), "editor")
	if err != nil || result.Verified || result.Readiness != "surface_ambiguous" || result.Target != nil || result.View != nil {
		t.Fatal(result, err)
	}
	if len(result.WindowTitles) != 2 || result.WindowTitles[0] != "Workshop" || result.WindowTitles[1] != "Home" {
		t.Fatal("question does not describe the matching windows", result.WindowTitles)
	}
	if d.selected.Identity.ID != "" || d.focus != 0 || c.selected.Identity.ID != "" {
		t.Fatal("ambiguous readiness selected or focused a window")
	}
	action, err := c.Prepare(Operation{Kind: "focus_surface", Target: second.Identity.ID})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = c.Dispatch(context.Background(), action); err != nil {
		t.Fatal(err)
	}
	result, err = c.VerifyApplication(context.Background(), "editor")
	if err != nil || !result.Verified || result.Target == nil || *result.Target != second.Identity || d.focus != 1 {
		t.Fatal("explicitly selected window lost during readiness", result, err)
	}
}
