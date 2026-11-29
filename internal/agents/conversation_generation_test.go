package agents

import (
	"strings"
	"testing"

	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func TestConversationGenerationValidatedBeforeAdmission(t *testing.T) {
	_, _, _, conversation := controlFixture(t)
	command := inboxCommand(conversation, "generation-settings", "Hello")
	zero, fraction, high := float32(0), float32(.95), float32(2.01)
	command.Payload.Generation = &api.ChatGenerationOptions{Temperature: &zero, TopP: &fraction, Instructions: strings.Repeat("界", 2000)}
	if err := validateConversationInput(command); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []api.ChatGenerationOptions{
		{Temperature: &high}, {TopP: &zero}, {TopP: &high}, {Instructions: strings.Repeat("界", 2001)}, {Instructions: "a\x00b"},
	} {
		command.Payload.Generation = &invalid
		if validateConversationInput(command) == nil {
			t.Fatal("accepted invalid generation options")
		}
	}
}
