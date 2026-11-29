//go:build !llama

package inference

import (
	"encoding/json"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
	"testing"
)

func TestForegroundThinkingControlIsPrivateAndPreservesOtherCallers(t *testing.T) {
	for _, disabled := range []bool{false, true} {
		req := &api.ChatCompletionRequest{DisableThinking: disabled, Messages: []api.ChatMessage{{Role: "user", Content: "Hello"}}}
		body, err := marshalLlamaRequest(req)
		if err != nil {
			t.Fatal(err)
		}
		var wire map[string]json.RawMessage
		if err = json.Unmarshal(body, &wire); err != nil {
			t.Fatal(err)
		}
		if disabled {
			if string(wire["chat_template_kwargs"]) != `{"enable_thinking":false}` {
				t.Fatal(string(body))
			}
		} else if wire["chat_template_kwargs"] != nil {
			t.Fatal("changed non-foreground defaults")
		}
	}
	var public api.ChatCompletionRequest
	if err := json.Unmarshal([]byte(`{"disable_thinking":true,"DisableThinking":true,"chat_template_kwargs":{"enable_thinking":false}}`), &public); err != nil || public.DisableThinking {
		t.Fatal("private control accepted over public JSON", err)
	}
}
