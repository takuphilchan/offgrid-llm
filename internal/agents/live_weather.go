package agents

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata"
)

var forecastPeriods = map[string][2]int{"day": {0, 24}, "morning": {6, 12}, "afternoon": {12, 18}, "evening": {18, 24}}

// ForecastSourceURL reconstructs only the public forecast from a historical
// receipt. A recorded URL is never permission to navigate to it.
func ForecastSourceURL(raw string) string {
	var r struct {
		Status string
		URL    string `json:"source_url"`
	}
	if len(raw) > 32<<10 || json.Unmarshal([]byte(raw), &r) != nil || (r.Status != "available" && r.Status != "partial") || len(r.URL) > 640 {
		return ""
	}
	u, err := url.Parse(r.URL)
	if err != nil || u.Scheme != "https" || u.Host != "open-meteo.com" || u.User != nil || u.Path != "/en/docs" || u.Fragment != "api_response" {
		return ""
	}
	q, err := url.ParseQuery(u.RawQuery)
	if q.Has("time_mode") {
		if q.Get("time_mode") != "time_interval" || len(q["time_mode"]) != 1 {
			return ""
		}
		q.Del("time_mode")
	}
	if err != nil || len(q) != 6 || q.Get("hourly") != "temperature_2m,precipitation_probability,rain" || q.Get("start_date") != q.Get("end_date") {
		return ""
	}
	for _, vs := range q {
		if len(vs) != 1 {
			return ""
		}
	}
	if _, err = time.Parse(time.DateOnly, q.Get("start_date")); err != nil {
		return ""
	}
	if _, err = time.LoadLocation(q.Get("timezone")); err != nil || q.Get("timezone") == "" || q.Get("timezone") == "Local" {
		return ""
	}
	for key, max := range map[string]float64{"latitude": 90, "longitude": 180} {
		v, err := strconv.ParseFloat(q.Get(key), 64)
		if err != nil || math.IsNaN(v) || math.Abs(v) > max {
			return ""
		}
	}
	return publicForecastChart(q)
}

// The chart builder ignores start_date and end_date in its default mode.
// Add this display parameter only to the human-readable source URL.
func publicForecastChart(q url.Values) string {
	q.Set("time_mode", "time_interval")
	return "https://open-meteo.com/en/docs?" + q.Encode() + "#api_response"
}

type forecastPlace struct {
	Name, Country, Admin1, Timezone string
	CountryCode                     string `json:"country_code"`
	Latitude, Longitude             *float64
	FeatureCode                     string `json:"feature_code"`
}

func (p forecastPlace) label() string {
	var parts []string
	for _, s := range []string{p.Name, p.Admin1, p.Country} {
		if s != "" && (len(parts) == 0 || !strings.EqualFold(parts[len(parts)-1], s)) {
			parts = append(parts, s)
		}
	}
	return strings.Join(parts, ", ")
}

func forecastDay(day string, now time.Time) (string, bool) {
	day = strings.ToLower(strings.TrimSpace(day))
	switch day {
	case "today":
		return now.Format(time.DateOnly), true
	case "tomorrow":
		return now.AddDate(0, 0, 1).Format(time.DateOnly), true
	}
	for i := 0; i < 7; i++ {
		t := now.AddDate(0, 0, i)
		if day == strings.ToLower(t.Weekday().String()) {
			return t.Format(time.DateOnly), true
		}
	}
	t, err := time.Parse(time.DateOnly, day)
	if err != nil || t.Format(time.DateOnly) < now.Format(time.DateOnly) || day > now.AddDate(0, 0, 15).Format(time.DateOnly) {
		return "", false
	}
	return day, true
}

func (c liveInfoClient) meteo(ctx context.Context, host, path string, params url.Values, target any) error {
	if c.weatherKey != "" {
		host = "customer-" + host
		withKey := url.Values{}
		for k, v := range params {
			withKey[k] = v
		}
		withKey.Set("apikey", c.weatherKey)
		params = withKey
	}
	return c.fetch(ctx, "https://"+host+".open-meteo.com/v1/"+path, params, target)
}

func matchingPlaces(results []forecastPlace, city string, regions []string) []forecastPlace {
	var matches, exact []forecastPlace
	for _, p := range results {
		if !strings.HasPrefix(p.FeatureCode, "PPL") {
			continue
		}
		qualified := true
		for _, part := range regions {
			region := strings.TrimSpace(part)
			if region != "" && !strings.EqualFold(region, p.Admin1) && !strings.EqualFold(region, p.Country) && !strings.EqualFold(region, p.CountryCode) {
				qualified = false
				break
			}
		}
		if !qualified {
			continue
		}
		matches = append(matches, p)
		if strings.EqualFold(city, p.Name) {
			exact = append(exact, p)
		}
	}
	if len(exact) > 0 {
		return exact
	}
	return matches
}

func (c liveInfoClient) forecast(ctx context.Context, place, day, period string) any {
	parts := strings.Split(place, ",")
	city := strings.TrimSpace(parts[0])
	if city == "" {
		return missingInfo("provide a city name")
	}
	// A qualified lookup can surface a smaller place beyond the first ten
	// name-only hits. Some locations are indexed only under their city name.
	queries := []string{strings.TrimSpace(place)}
	if len(parts) > 1 {
		queries = append(queries, city)
	}
	var matches []forecastPlace
	for _, query := range queries {
		var geo struct{ Results []forecastPlace }
		if err := c.meteo(ctx, "geocoding-api", "search", url.Values{"name": {query}, "count": {"10"}, "language": {"en"}}, &geo); err != nil {
			return missingInfo(err.Error())
		}
		matches = matchingPlaces(geo.Results, city, parts[1:])
		if len(matches) != 0 {
			break
		}
	}
	if len(matches) == 0 {
		return missingInfo("no matching city")
	}
	if len(matches) > 1 {
		var choices []string
		for _, p := range matches {
			choices = append(choices, p.label())
		}
		return map[string]any{"status": "clarify", "choices": choices}
	}
	p := matches[0]
	z, err := time.LoadLocation(p.Timezone)
	if err != nil || p.Timezone == "" || p.Timezone == "Local" || p.Latitude == nil || p.Longitude == nil || *p.Latitude < -90 || *p.Latitude > 90 || *p.Longitude < -180 || *p.Longitude > 180 {
		return missingInfo("location coordinates or timezone unavailable")
	}
	date, ok := forecastDay(day, c.now().In(z))
	if !ok {
		return missingInfo("use a day within the next 16 days in " + p.Timezone)
	}
	params := url.Values{"latitude": {strconv.FormatFloat(*p.Latitude, 'f', -1, 64)}, "longitude": {strconv.FormatFloat(*p.Longitude, 'f', -1, 64)},
		"timezone": {p.Timezone}, "start_date": {date}, "end_date": {date}, "hourly": {"temperature_2m,precipitation_probability,rain"}}
	var weather struct {
		Timezone string
		Hourly   struct {
			Time   []string
			Temp   []*float64 `json:"temperature_2m"`
			Chance []*float64 `json:"precipitation_probability"`
			Rain   []*float64
		}
	}
	if err = c.meteo(ctx, "api", "forecast", params, &weather); err != nil {
		return missingInfo(err.Error())
	}
	sourceZone, err := time.LoadLocation(weather.Timezone)
	if err != nil || weather.Timezone == "" || weather.Timezone == "Local" {
		return missingInfo("provider timezone unavailable")
	}
	// Providers may canonicalize IANA aliases. Verify the clock mapping for
	// this interval, including days with a local daylight-saving transition.
	dayStart, _ := time.ParseInLocation(time.DateOnly, date, z)
	window := forecastPeriods[period]
	expected := make(map[string]bool)
	const layout = "2006-01-02T15:04"
	for t, end := dayStart, dayStart.AddDate(0, 0, 1); t.Before(end); t = t.Add(time.Hour) {
		if t.Hour() < window[0] || t.Hour() >= window[1] {
			continue
		}
		if t.In(sourceZone).Format(layout) != t.Format(layout) {
			return missingInfo("provider timezone does not match the requested local period")
		}
		hour := t.Format(layout)
		if expected[hour] {
			return missingInfo("repeated local hour cannot be distinguished in this forecast")
		}
		expected[hour] = true
	}
	h := weather.Hourly
	if len(h.Time) == 0 || len(h.Time) != len(h.Temp) || len(h.Time) != len(h.Chance) || len(h.Time) != len(h.Rain) {
		return missingInfo("provider returned incomplete hourly columns")
	}
	type hour struct {
		Time        string   `json:"local_time"`
		Temperature *float64 `json:"temperature_c"`
		Chance      *float64 `json:"precipitation_probability_percent"`
		Rain        *float64 `json:"rain_mm"`
	}
	hours := []hour{}
	seen := make(map[string]bool)
	probabilityHours, rainHours := 0, 0
	for i, s := range h.Time {
		if !expected[s] {
			continue
		}
		if seen[s] {
			return missingInfo("provider returned ambiguous duplicate local hours")
		}
		seen[s] = true
		if h.Chance[i] != nil && (*h.Chance[i] < 0 || *h.Chance[i] > 100) || h.Rain[i] != nil && *h.Rain[i] < 0 {
			return missingInfo("invalid hourly precipitation data")
		}
		if h.Temp[i] == nil && h.Chance[i] == nil && h.Rain[i] == nil {
			continue
		}
		hours = append(hours, hour{s, h.Temp[i], h.Chance[i], h.Rain[i]})
		if h.Chance[i] != nil {
			probabilityHours++
		}
		if h.Rain[i] != nil {
			rainHours++
		}
	}
	if len(hours) == 0 {
		return missingInfo("no hourly forecast for the requested period")
	}
	status := "available"
	if probabilityHours != len(expected) || rainHours != len(expected) {
		status = "partial"
	}
	return map[string]any{"status": status, "coverage": map[string]int{"expected_hours": len(expected), "precipitation_probability_hours": probabilityHours, "rain_amount_hours": rainHours}, "source": "Open-Meteo; geocoding: GeoNames", "source_url": publicForecastChart(params),
		"place": p.label(), "timezone": p.Timezone, "date": date, "period": fmt.Sprintf("%02d:00 to %02d:00", window[0], window[1]), "retrieved_at": c.now().UTC().Format(time.RFC3339), "hours": hours}
}
