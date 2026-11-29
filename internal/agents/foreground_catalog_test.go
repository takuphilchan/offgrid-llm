package agents

import (
	"github.com/takuphilchan/offgrid-llm/pkg/api"
	"testing"
)

func TestForegroundCatalogOmitsOnlyInapplicableWorkSchemas(t *testing.T) {
	names := func(tools []api.Tool) map[string]bool {
		out := map[string]bool{}
		for _, tool := range tools {
			out[tool.Function.Name] = true
		}
		return out
	}
	task := &Task{Config: AgentConfig{TaskFirst: true, DisableDelegation: true}, ConversationTurn: &ConversationTurnBinding{InputID: "fixture"}}
	offered := names(runtimeTools(task))
	if offered["task_plan"] || offered["task_history"] || !offered["conversation_decide"] || !offered["task_find_tools"] {
		t.Fatal(offered)
	}
	task.Plan = []PlanItem{{ID: "existing"}}
	task.Steps = []Step{{}}
	offered = names(runtimeTools(task))
	if !offered["task_plan"] || !offered["task_history"] {
		t.Fatal("legacy saved state lost", offered)
	}
	task.Plan = nil
	task.Steps = nil
	task.ContextArchive = []ArchivedContext{{}}
	if !names(runtimeTools(task))["task_history"] {
		t.Fatal("archived evidence unreachable")
	}
	task.ConversationTurn = nil
	task.ContextArchive = nil
	offered = names(runtimeTools(task))
	if !offered["task_plan"] || !offered["task_history"] || offered["conversation_decide"] {
		t.Fatal("work catalog changed", offered)
	}
}
