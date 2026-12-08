package agents

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
	"unicode"

	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

const (
	forecastTool = "weather_forecast"
	marketTool   = "market_quotes"
)

func liveInfoEnabled(name string) bool {
	var key string
	switch name {
	case forecastTool:
		key = "OFFGRID_ENABLE_WEATHER"
	case marketTool:
		key = "OFFGRID_ENABLE_MARKET_QUOTES"
	default:
		return false
	}
	return strings.EqualFold(os.Getenv(key), "true")
}

func liveInfoTools() []api.Tool {
	var tools []api.Tool
	add := func(name, description string, fields map[string]any, required ...string) {
		if liveInfoEnabled(name) {
			tools = append(tools, api.Tool{Type: "function", Function: api.FunctionDef{
				Name: name, Description: description, Parameters: map[string]any{
					"type": "object", "additionalProperties": false, "properties": fields, "required": required,
				},
			}})
		}
	}
	add(forecastTool, "Get hourly weather for a city and local date. Keep city and period on follow-up. Report only covered hours. Missing rain data is unknown. To show the source, open source_url in the managed browser and read it.", map[string]any{
		"place":  map[string]any{"type": "string", "maxLength": 96, "description": "City name. Add region or country after a comma if needed."},
		"day":    map[string]any{"type": "string", "maxLength": 16, "description": "today, tomorrow, an English weekday, or YYYY-MM-DD in the place's timezone"},
		"period": map[string]any{"type": "string", "enum": []string{"day", "morning", "afternoon", "evening"}},
	}, "place", "day", "period")
	add(marketTool, "Compare dated US equity closes against previous closes. Give trading date, end-of-day freshness and lookup time. Earlier dates are historical. Report each available or missing security.", map[string]any{
		"securities": map[string]any{"type": "array", "minItems": 1, "maxItems": 4, "items": map[string]any{"type": "string", "maxLength": 80}},
	}, "securities")
	return tools
}

type liveInfoClient struct {
	http       *http.Client
	now        func() time.Time
	marketKey  string
	weatherKey string
}

func configuredLiveInfo() liveInfoClient {
	return liveInfoClient{
		http: &http.Client{Timeout: 6 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		now:  time.Now, marketKey: os.Getenv("OFFGRID_ALPHA_VANTAGE_API_KEY"), weatherKey: os.Getenv("OFFGRID_OPEN_METEO_API_KEY"),
	}
}

func executeLiveInfo(ctx context.Context, name string, raw json.RawMessage) (string, error) {
	if !liveInfoEnabled(name) {
		return "", errors.New("provider is disabled")
	}
	return configuredLiveInfo().execute(ctx, name, raw)
}

func decodeLiveArgs(raw json.RawMessage, out any) error {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(out); err != nil || dec.Decode(new(any)) != io.EOF {
		return errors.New("invalid provider arguments")
	}
	return nil
}

func liveQuery(s string, limit int) bool {
	return strings.TrimSpace(s) != "" && len(s) <= limit && !strings.ContainsFunc(s, unicode.IsControl)
}

func (c liveInfoClient) execute(ctx context.Context, name string, args json.RawMessage) (string, error) {
	var result any
	switch name {
	case forecastTool:
		var query struct{ Place, Day, Period string }
		if err := decodeLiveArgs(args, &query); err != nil || !liveQuery(query.Place, 96) || !liveQuery(query.Day, 16) {
			return "", errors.New("provide a place, a local day, and day, morning, afternoon, or evening")
		}
		if _, ok := forecastPeriods[query.Period]; !ok {
			return "", errors.New("unknown forecast period")
		}
		result = c.forecast(ctx, query.Place, query.Day, query.Period)
	case marketTool:
		var query struct{ Securities []string }
		if err := decodeLiveArgs(args, &query); err != nil || len(query.Securities) < 1 || len(query.Securities) > 4 {
			return "", errors.New("provide one to four company names or tickers")
		}
		for _, s := range query.Securities {
			if !liveQuery(s, 80) {
				return "", errors.New("invalid company name or ticker")
			}
		}
		result = c.quotes(ctx, query.Securities)
	default:
		return "", errors.New("unknown information provider")
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	data, err := json.Marshal(result)
	return string(data), err
}

// Endpoints are fixed by the adapters. HTTP errors, bodies and request URLs
// can contain provider keys. Only sanitized errors enter tool history.
func (c liveInfoClient) fetch(ctx context.Context, endpoint string, params url.Values, target any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint+"?"+params.Encode(), nil)
	if err != nil {
		return errors.New("invalid provider request")
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return errors.New("provider unreachable")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("provider returned HTTP %d", resp.StatusCode)
	}
	const limit = 128 << 10
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil || len(data) > limit || json.Unmarshal(data, target) != nil {
		return errors.New("provider returned an unreadable result")
	}
	return nil
}

func missingInfo(reason string) map[string]any {
	return map[string]any{"status": "unavailable", "reason": reason}
}
