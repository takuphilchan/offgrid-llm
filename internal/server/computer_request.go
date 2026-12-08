package server

import (
	"slices"
	"strings"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

// Protocol selection belongs to governed work, not public tool cardinality.
func configureComputerRequest(request *api.ChatCompletionRequest, task *agents.Task) {
	if task.Config.ComputerSession != "" || task.Config.TaskFirst {
		parallel := false
		request.ParallelToolCalls = &parallel
		request.SingleStepTools = true
		// The first device-work decision happens before the desktop driver
		// exists. Use the starter's short decision mode there as well when
		// the user selected desktop access and the consent tool is offered.
		config := task.Config
		requestingDesktop := task.ConversationTurn == nil && task.ParentID == "" && len(task.Steps) == 0 && config.TaskFirst && config.ComputerSession == "" &&
			config.ComputerAccessOnDemand && config.RequestedComputerScope == "desktop" &&
			config.ContextWindow > 0 && config.ContextWindow <= 4096 && request.ReasoningEffort == "" &&
			slices.ContainsFunc(request.Tools, func(tool api.Tool) bool { return tool.Function.Name == computerAccessToolName })
		if (config.CompactNativePlanning() || requestingDesktop) && task.Config.ToolAdapter == nil && task.Config.ConversationProfile != "extended" &&
			(task.Config.ReasoningStyle == "" || task.Config.ReasoningStyle == "react") && strings.Contains(strings.ToLower(request.Model), "qwen3.5") {
			request.DisableThinking = true
		}
	}
}
