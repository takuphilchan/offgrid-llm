package agents

import (
	"context"

	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

// ConversationPrefix projects only the initial foreground instructions and
// runtime schemas. It creates no identity, checkpoint, conversation or work.
// Real turns still resolve their own current configuration and authorization.
func ConversationPrefix(config AgentConfig) ([]api.ChatMessage, []api.Tool, error) {
	prompt, err := config.initialRunPrompt(config.Profile == nil)
	if err != nil {
		return nil, nil, err
	}
	view := &Task{Config: config, ConversationTurn: &ConversationTurnBinding{}}
	return []api.ChatMessage{{Role: "system", Content: prompt}}, runtimeTools(view), nil
}

func (r *Runner) modelStepTools(ctx context.Context, task *Task) []api.Tool {
	tools := append(r.authorizedTools(ctx, task), runtimeTools(task)...)
	if projector, ok := r.tools.(interface {
		ProjectModelTools(*Task, []api.Tool) []api.Tool
	}); ok {
		tools = projector.ProjectModelTools(task, tools)
	}
	tools = projectInputWriteMarkers(task, tools)
	tools = projectWorkspaceWriteRepair(task, tools)
	return r.qualifiedTools(task, r.relevantTools(task, tools))
}

// InitialProfilePrefix derives the agent's first-step template without a user
// message, existing conversation, run ID or host grant. The submitted task
// independently resolves current authority and ranks tools for its actual input.
func (r *Runner) InitialProfilePrefix(ctx context.Context, config AgentConfig, actor, model string) ([]api.ChatMessage, []api.Tool, error) {
	prompt, err := config.initialSystemPrompt()
	if err != nil {
		return nil, nil, err
	}
	first := []api.ChatMessage{{Role: "system", Content: prompt}}
	// Scope the schema lookup to the phase which actually calls the model.
	// This view has no ID, persistence, dispatch path, or attached host.
	task := &Task{Actor: actor, Model: model, Config: config, Status: TaskRunning, Checkpoint: &Checkpoint{Messages: first}}
	tools := r.modelStepTools(ctx, task)
	return r.projectedContextMessages(task, tools), tools, nil
}
