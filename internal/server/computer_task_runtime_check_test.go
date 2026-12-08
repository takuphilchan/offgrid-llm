package server

import (
	"context"
	"testing"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/config"
	"github.com/takuphilchan/offgrid-llm/internal/inference"
)

func TestTaskAttachmentReusesOnlyTheCurrentSuccessfulModelCheck(t *testing.T) {
	ctx := context.Background()
	engine := &probeEngine{mode: "good"}
	gate := inference.NewLifecycleGate(1)
	release, err := gate.AcquireWithContext(ctx, "fixture", 8192, func(context.Context, string) error { return nil })
	if err != nil {
		t.Fatal(err)
	}
	release()
	owner := &observedAgentRuntime{llamaLifecycleFixture: llamaLifecycleFixture{generation: 3}, observation: inference.ToolRuntimeObservation{
		ModelID: "fixture", Generation: 3, ConfigSHA256: "config-hash", Info: inference.ToolRuntimeInfo{Build: "fixture-build", TemplateSHA256: "template", Context: 8192},
	}}
	s := &Server{config: &config.Config{MaxContextSize: 8192}, engine: engine, inferenceLifecycle: gate, llamaProcess: owner, currentModelID: "fixture", currentGeneration: 3, currentPort: 12345}
	check := func() computerModelCheck {
		return s.checkComputerModelDriverWithBudget(ctx, "fixture", "browser", 8192, time.Second)
	}
	reuse := func() bool { return s.reuseComputerToolCheck(ctx, "fixture", "browser", 8192) }
	if reuse() || !check().Passed || engine.requests != 2 || !reuse() || engine.requests != 2 {
		t.Fatalf("missing first pass or redundant generation: %d", engine.requests)
	}
	if s.reuseComputerToolCheck(ctx, "fixture", "windows-uia", 8192) || s.reuseComputerToolCheck(ctx, "fixture", "browser", 4096) {
		t.Fatal("changed driver or context reused a pass")
	}
	owner.observation.Info.TemplateSHA256 = "other"
	if reuse() {
		t.Fatal("different template reused a pass")
	}
	owner.observation.Info.TemplateSHA256 = "template"
	owner.generation++
	if reuse() {
		t.Fatal("restarted model reused a pass")
	}
	owner.generation--
	engine.mode = "prose"
	if check().Passed || reuse() {
		t.Fatal("a failed fresh check retained its predecessor")
	}
}
