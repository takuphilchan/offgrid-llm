package server

import (
	"regexp"
	"strings"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
)

// This shortcut can only finish existing work. An unrecognized phrase keeps
// the normal model path. Requiring the entire object to be a catalog name or
// alias prevents "open X and write a list" from completing at launch.
var standaloneLaunch = regexp.MustCompile(`(?i)^(?:hey offgrid[, ]+)?(?:(?:can|could|would|will) you |(?:i'd like|i want) you to )?(?:please[, ]+)?(?:open(?: up)?|launch|start(?: up)?|bring up|pull up) (.+?)(?: for me)?(?:,? please)?[.?!]*$`)

func requestedLaunchOnly(request string, app computer.NativeApplication) bool {
	match := standaloneLaunch.FindStringSubmatch(strings.Join(strings.Fields(request), " "))
	if match == nil {
		return false
	}
	target := strings.Trim(match[1], "\"'“”‘’")
	if strings.EqualFold(target, app.Name) {
		return true
	}
	for _, alias := range app.Aliases {
		if strings.EqualFold(target, alias) {
			return true
		}
	}
	return false
}

// The runner calls this at a fresh decision boundary. Use the same validated
// workflow check and catalog resolution that admitted the launch. A document
// or additional requested action still needs its own evidence.
func (b *browserRunTools) VerifiedLaunchAnswer(task *agents.Task) string {
	if !agents.UsesNativeActionContract(task) || task.Config.ComputerScope != "desktop" ||
		task.ComputerSessionExpired || task.Workflow == nil || len(task.Workflow.Checks) != 1 ||
		len(task.Instructions) != 0 || len(task.PendingInstructions) != 0 || task.Delegation != nil ||
		len(task.ChildHistory) != 0 || task.ParentID != "" || len(task.Steps) == 0 {
		return ""
	}
	for _, item := range task.Plan {
		if item.State != "done" {
			return ""
		}
	}
	last := task.Steps[len(task.Steps)-1]
	check := task.Workflow.Checks[0]
	if last.Type != "action" || last.ToolName != "computer_verify_application" ||
		check.Expectation.Kind != "application_open" || check.State != "verified" ||
		len(check.EvidenceSteps) != 1 || check.EvidenceSteps[0] != last.ID || derivedActionStep(task, &check) == 0 {
		return ""
	}
	app, err := resolvedCatalogApplication(task)
	if err != nil || app.ID != check.Expectation.ApplicationID || app.Name == "" || !requestedLaunchOnly(task.Prompt, app) {
		return ""
	}
	return app.Name + " is open."
}
