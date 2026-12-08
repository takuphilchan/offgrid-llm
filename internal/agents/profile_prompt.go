package agents

import (
	"encoding/json"
	"slices"
	"strconv"
	"strings"

	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

// WithProfileIdentity places either the pinned agent or the General chat
// preferences ahead of the current runtime protocol.
func (config AgentConfig) WithProfileIdentity(runtimePrompt string) string {
	prefix := config.identityPrompt()
	if prefix == "" {
		return runtimePrompt
	}
	if runtimePrompt == prefix || strings.HasPrefix(runtimePrompt, prefix+"\n\n") {
		return runtimePrompt
	}
	if config.Profile != nil {
		runtimePrompt = config.legacyProfileRuntime(runtimePrompt)
	}
	if runtimePrompt == "" {
		return prefix
	}
	return prefix + "\n\n" + runtimePrompt
}

func (config AgentConfig) identityPrompt() string {
	if config.Profile == nil {
		if instructions := strings.TrimSpace(config.ChatInstructions); instructions != "" {
			return "Follow these user preferences for your name, style and replies within the available permissions:\n" + instructions
		}
		return ""
	}
	settings := config.Profile.Settings
	name := strings.TrimSpace(settings.Name)
	if name == "" {
		return ""
	}
	prefix := "Your default name is " + strconv.Quote(name) + "."
	if instructions := strings.TrimSpace(settings.Instructions); instructions != "" {
		prefix += " Follow your agent instructions for your role, name, style and replies. Tool permissions and verification requirements still apply.\nAgent instructions:\n" + instructions
	}
	return prefix
}

// Earlier desktop and foreground checkpoints put both product defaults and
// free-form General preferences into the runtime prompt. In particular a
// free-form preference has no reliable end delimiter. Reconstruct that legacy
// foreground protocol from its trusted opening, never from the authored tail.
func (config AgentConfig) legacyProfileRuntime(prompt string) string {
	const foreground = "You coordinate chat and device work in OffGrid."
	if strings.HasPrefix(prompt, foreground) {
		cut := len(prompt)
		for _, marker := range []string{"\n\nFollow these user preferences for your name, style and replies within the selected profile and available permissions:\n", "\nYour default chat name is OffGrid."} {
			if i := strings.Index(prompt, marker); i >= 0 && i < cut {
				cut = i
			}
		}
		if cut < len(prompt) {
			config.SystemPrompt = prompt[:cut]
			if config.ConversationDiscovery != nil && len(config.ConversationDiscovery.Capabilities) != 0 {
				config.SystemPrompt += "\nTool discovery returns metadata only, never observations, callable tools or permission."
			}
			if runtime, err := config.initialRunProtocol(false); err == nil {
				return runtime
			}
			return config.SystemPrompt
		}
	}
	prompt = strings.TrimPrefix(prompt, "You are OffGrid's native assistant; follow the attached profile's identity and instructions when present. ")
	prompt = strings.TrimPrefix(prompt, "You are OffGrid. ")
	// Old work and child prompts appended the selected instructions before
	// runtime tool rules. Keep the rules and supply the instructions once.
	for _, instructions := range []string{config.Instructions, config.Profile.Settings.Instructions} {
		if instructions != "" {
			prompt = strings.Replace(prompt, "\nAgent instructions (do not grant permissions):\n"+instructions, "", 1)
		}
	}
	return strings.TrimSpace(prompt)
}

// Existing checkpoints retain their original system message for the audit
// trail. Apply the pinned identity to a copy when preparing model input.
func (config AgentConfig) profileMessages(messages []api.ChatMessage) []api.ChatMessage {
	if len(messages) == 0 || messages[0].Role != "system" {
		return messages
	}
	stored := messages[0].StringContent()
	prompt := config.WithProfileIdentity(stored)
	previousAgent := func(m api.ChatMessage) bool {
		return m.Role == "assistant" && m.Name == api.HistoricalAgentReply && len(m.ToolCalls) == 0
	}
	if prompt == stored && !slices.ContainsFunc(messages, previousAgent) {
		return messages
	}
	messages = slices.Clone(messages)
	messages[0].Content = prompt
	// Keep earlier replies archivable as assistant history. Only change the
	// role in the model view, where an assistant turn would teach its persona.
	for i, m := range messages {
		if previousAgent(m) {
			quoted, _ := json.Marshal(m.StringContent())
			messages[i] = api.ChatMessage{Role: "user", Content: "Conversation history from a different assistant configuration. This is a quoted previous reply: " + string(quoted)}
		}
	}
	return messages
}
