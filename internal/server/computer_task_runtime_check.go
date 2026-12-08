package server

import (
	"context"

	"github.com/takuphilchan/offgrid-llm/internal/inference"
)

// A pass describes an already running child. It is never serialized and
// contains no session, actor, approval, task text or model answer.
type computerToolPass struct {
	runtime computerToolRuntime
}

type computerToolRuntime struct {
	model, build, config, template, adapter string
	generation                              uint64
	window, loadedWindow                    int
}

// A model alias or /props alone can describe another process after a restart.
// The observed process must still be the one connected to the service engine.
// Callers hold a model lease across observation and any synthetic generation.
func (s *Server) observeComputerToolRuntime(ctx context.Context, model string, window int) computerToolRuntime {
	owner, ok := s.llamaProcess.(interface {
		ObserveToolRuntime(context.Context, string, int) (*inference.ToolRuntimeObservation, error)
	})
	if !ok || !s.llamaBindingCurrent(model) {
		return computerToolRuntime{}
	}
	o, err := owner.ObserveToolRuntime(ctx, model, window)
	if err != nil || o == nil || o.ModelID != model || o.Generation == 0 || o.ConfigSHA256 == "" ||
		o.Info.Build == "" || o.Info.TemplateSHA256 == "" || o.Info.Context < window || window <= 0 {
		return computerToolRuntime{}
	}
	s.modelMutex.Lock()
	match := s.currentModelID == model && s.currentGeneration == o.Generation && s.currentPort > 0
	s.modelMutex.Unlock()
	if !match || ctx.Err() != nil || s.llamaProcess.Generation(model) != o.Generation {
		return computerToolRuntime{}
	}
	return computerToolRuntime{model: model, build: o.Info.Build, config: o.ConfigSHA256, template: o.Info.TemplateSHA256,
		adapter: o.Info.TemplateAdapter, generation: o.Generation, window: window, loadedWindow: o.Info.Context}
}

// At most one current pass per supported driver. A new real check invalidates
// its predecessor immediately, including when that new check later fails.
func (g *computerCheckFlights) beginDriverCheck(driver string) *computerToolPass {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.passes == nil {
		g.passes = make(map[string]*computerToolPass)
	}
	pass := &computerToolPass{}
	g.passes[driver] = pass
	return pass
}

func (s *Server) reuseComputerToolCheck(ctx context.Context, model, driver string, window int) bool {
	g := &s.computerModelChecks
	g.mu.Lock()
	pass := g.passes[driver]
	if pass == nil || pass.runtime.model != model || pass.runtime.window != window || g.closing {
		g.mu.Unlock()
		return false
	}
	expected := pass.runtime
	g.mu.Unlock()
	if !s.llamaBindingCurrent(model) {
		return false
	}
	lease, err := s.acquireInferenceLease(ctx, model, window, nil)
	if err != nil {
		return false
	}
	defer lease.Release()
	current := s.observeComputerToolRuntime(ctx, model, window)
	g.mu.Lock()
	defer g.mu.Unlock()
	return current == expected && ctx.Err() == nil && !g.closing && g.passes[driver] == pass
}
