package server

import (
	"encoding/json"
	"fmt"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
)

// Model aliases are rebuilt solely from this task's durable, successful evidence.
// They are never grants, fuzzy matches, or shared across actors. Canonical arguments
// are restored before the runner records a proposal or requests authorization.
func nativeModelReferences(task *agents.Task) map[string]string {
	refs := map[string]string{}
	for _, step := range task.Steps {
		if step.Type != "action" {
			continue
		}
		var data struct {
			Applications []computer.NativeApplication `json:"applications"`
			computer.NativeView
			View computer.NativeView `json:"view"`
		}
		if json.Unmarshal([]byte(step.ToolResult), &data) != nil {
			continue
		}
		switch step.ToolName {
		case "computer_applications":
			for i, app := range data.Applications {
				if refs[app.ID] == "" {
					refs[app.ID] = fmt.Sprintf("a%d_%d", step.ID, i)
				}
			}
		case "computer_observe", "computer_verify_application":
			view := data.NativeView
			if step.ToolName == "computer_verify_application" {
				view = data.View
			}
			if view.Observation.ID == "" {
				continue
			}
			refs[view.Observation.ID] = fmt.Sprintf("o%d", step.ID)
			for i, el := range view.Elements {
				refs[el.ID] = fmt.Sprintf("e%d_%d", step.ID, i)
			}
		}
	}
	return refs
}

func modelReference(refs map[string]string, id string) string {
	if alias := refs[id]; alias != "" {
		return alias
	}
	return id
}

func translateNativeReferences(name, arguments string, refs map[string]string) string {
	if name == "task_expectations" {
		var req struct {
			Expectations []agents.OutcomeExpectation `json:"expectations"`
		}
		if !decodeNativeModelResult(arguments, &req) {
			return arguments
		}
		for i := range req.Expectations {
			e := &req.Expectations[i]
			for _, field := range []*string{&e.ApplicationID, &e.TargetID, &e.Element} {
				if exact := refs[*field]; exact != "" {
					*field = exact
				}
			}
		}
		encoded, err := json.Marshal(req)
		if err != nil {
			return arguments
		}
		return string(encoded)
	}
	fields := []string{}
	switch name {
	case "computer_open_application", "computer_verify_application":
		fields = []string{"application_id"}
	case "computer_find_controls":
		fields = []string{"observation_id"}
	case "computer_replace_text", "computer_activate", "computer_set_checked", "computer_shortcut", "computer_verify", "computer_verify_checked", "computer_inspect_control":
		fields = []string{"observation_id", "element"}
	default:
		return arguments
	}
	var args map[string]json.RawMessage
	if json.Unmarshal([]byte(arguments), &args) != nil || args == nil {
		return arguments
	}
	for _, field := range fields {
		var value string
		if json.Unmarshal(args[field], &value) == nil && refs[value] != "" {
			args[field], _ = json.Marshal(refs[value])
		}
	}
	encoded, err := json.Marshal(args)
	if err != nil {
		return arguments
	}
	return string(encoded)
}

func (b *browserRunTools) ResolveModelArguments(task *agents.Task, name, arguments string) string {
	if !task.Config.TaskFirst || task.Config.ComputerScope != "desktop" || !nativeComputerDriver(task.Config.ComputerDriver) {
		return arguments
	}
	reverse := map[string]string{}
	for id, alias := range nativeModelReferences(task) {
		reverse[alias] = id
	}
	return translateNativeReferences(name, arguments, reverse)
}
