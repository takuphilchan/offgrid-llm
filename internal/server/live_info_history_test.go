package server

import (
	"encoding/json"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
)

func TestLiveInfoHistoryKeepsLatestObservedForecast(t *testing.T) {
	forecast := func(date string) string {
		q := url.Values{"latitude": {"1"}, "longitude": {"2"}, "timezone": {"Etc/UTC"}, "hourly": {"temperature_2m,precipitation_probability,rain"}, "start_date": {date}, "end_date": {date}}
		data, _ := json.Marshal(map[string]string{"status": "available", "source_url": "https://open-meteo.com/en/docs?" + q.Encode() + "#api_response"})
		return string(data)
	}
	at := time.Unix(100, 0)
	first := agents.Step{Type: "action", ToolName: "weather_forecast", Timestamp: at, ToolResult: forecast("2026-11-30")}
	second := first
	second.Timestamp = at.Add(time.Hour)
	second.ToolResult = forecast("2026-12-05")
	userReport := second
	userReport.Type = "reconciled"
	userReport.Timestamp = at.Add(2 * time.Hour)
	userReport.ToolResult = forecast("2026-12-07")
	h := conversationHistory{}
	h.rememberForecast(&agents.Task{Steps: []agents.Step{second, userReport}})
	h.rememberForecast(&agents.Task{Steps: []agents.Step{first}})
	var config agents.AgentConfig
	h.apply(&config)
	if len(config.ConversationContext) != 1 || !strings.Contains(config.ConversationContext[0].Content.(string), "2026-12-05") {
		t.Fatal(config.ConversationContext)
	}
	latest := second
	latest.Timestamp = at.Add(3 * time.Hour)
	latest.ToolResult = `{"status":"unavailable","reason":"provider unreachable"}`
	h = conversationHistory{}
	h.rememberForecast(&agents.Task{Steps: []agents.Step{second, latest}})
	h.rememberForecast(&agents.Task{Steps: []agents.Step{first}})
	config = agents.AgentConfig{}
	h.apply(&config)
	if len(config.ConversationContext) != 1 || !strings.Contains(config.ConversationContext[0].Content.(string), "no verified forecast source") {
		t.Fatal(config.ConversationContext)
	}
}
