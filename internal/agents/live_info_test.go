package agents

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/capabilities"
)

type liveInfoTransport func(*http.Request) (*http.Response, error)

func (f liveInfoTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func liveFixture(f func(*http.Request) (string, error)) liveInfoClient {
	c := configuredLiveInfo()
	c.weatherKey, c.marketKey = "private-fake-token", "private-fake-token"
	c.now = func() time.Time { return time.Date(2026, 11, 29, 23, 30, 0, 0, time.UTC) }
	c.http.Transport = liveInfoTransport(func(r *http.Request) (*http.Response, error) {
		raw, err := f(r)
		if err != nil {
			return nil, err
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(raw)), Header: http.Header{}, Request: r}, nil
	})
	return c
}

const fakeCity = `{"results":[{"name":"Harare","country":"Zimbabwe","feature_code":"PPLC","latitude":-17.8,"longitude":31.1,"timezone":"Africa/Harare"}]}`

func TestLiveInfoForecast(t *testing.T) {
	for input, expected := range map[string]string{"tomorrow": "2026-12-01", "Saturday": "2026-12-05"} {
		c := liveFixture(func(r *http.Request) (string, error) {
			if r.URL.Query().Get("apikey") != "private-fake-token" {
				t.Fatal("missing api key")
			}
			switch r.URL.Host {
			case "customer-geocoding-api.open-meteo.com":
				return fakeCity, nil
			case "customer-api.open-meteo.com":
				q := r.URL.Query()
				if q.Has("time_mode") || q.Get("timezone") != "Africa/Harare" || q.Get("start_date") != expected || q.Get("end_date") != expected {
					t.Fatal(q)
				}
				return `{"timezone":"Africa/Maputo","hourly":{"time":["` + expected + `T11:00","` + expected + `T12:00"],"temperature_2m":[10,22],"precipitation_probability":[99,33],"rain":[5,0.1]}}`, nil
			default:
				t.Fatal("unexpected host", r.URL.Host)
				return "", nil
			}
		})
		out, err := c.execute(context.Background(), forecastTool, []byte(`{"place":"Harare","day":"`+input+`","period":"afternoon"}`))
		if err != nil || !strings.Contains(out, `"status":"partial"`) || !strings.Contains(out, `"expected_hours":6`) || !strings.Contains(out, `"precipitation_probability_percent":33`) || strings.Contains(out, "11:00") || strings.Contains(out, "private-fake-token") {
			t.Fatal(out, err)
		}
		source := ForecastSourceURL(out)
		u, err := url.Parse(source)
		if err != nil || u.Host != "open-meteo.com" || u.Query().Get("start_date") != expected || u.Query().Get("time_mode") != "time_interval" {
			t.Fatal(source, err)
		}
		legacy := u.Query()
		legacy.Del("time_mode")
		u.RawQuery = legacy.Encode()
		oldReceipt, _ := json.Marshal(map[string]string{"status": "available", "source_url": u.String()})
		if ForecastSourceURL(string(oldReceipt)) != source {
			t.Fatal("the historical chart must reopen on the same date")
		}
		for _, suffix := range []string{"&apikey=secret", "&latitude=42", "&noise=1", "&time_mode=week", "&time_mode=time_interval&time_mode=time_interval"} {
			u.RawQuery = legacy.Encode() + suffix
			input, _ := json.Marshal(map[string]string{"status": "available", "source_url": u.String()})
			if ForecastSourceURL(string(input)) != "" {
				t.Fatal("unsafe historical source")
			}
		}
	}
}

func TestLiveInfoAmbiguityOutageAndCancel(t *testing.T) {
	c := liveFixture(func(r *http.Request) (string, error) {
		if r.URL.Path != "/v1/search" {
			t.Fatal("queried before clarification")
		}
		return `{"results":[{"name":"Paris","country":"France","feature_code":"PPLC"},{"name":"Paris","country":"United States","feature_code":"PPL"}]}`, nil
	})
	q := []byte(`{"place":"Paris","day":"tomorrow","period":"day"}`)
	out, err := c.execute(context.Background(), forecastTool, q)
	if err != nil || !strings.Contains(out, "clarify") {
		t.Fatal(out, err)
	}
	c = liveFixture(func(r *http.Request) (string, error) {
		if r.URL.Path == "/v1/search" {
			if r.URL.Query().Get("name") == "Paris, Texas, US" {
				return `{"results":[]}`, nil
			}
			if r.URL.Query().Get("name") != "Paris" {
				t.Fatalf("qualified city was sent to the name-only geocoder: %s", r.URL.Path)
			}
			return `{"results":[{"name":"Paris","country":"France","feature_code":"PPLC"},{"name":"Paris","admin1":"Texas","country":"United States","country_code":"US","feature_code":"PPL","latitude":33.66,"longitude":-95.55,"timezone":"America/Chicago"}]}`, nil
		}
		if r.URL.Query().Get("timezone") != "America/Chicago" {
			t.Fatal("wrong forecast location")
		}
		return `{"timezone":"America/Chicago","hourly":{"time":["2026-11-30T12:00"],"temperature_2m":[20],"precipitation_probability":[10],"rain":[0]}}`, nil
	})
	out, err = c.execute(context.Background(), forecastTool, []byte(`{"place":"Paris, Texas, US","day":"tomorrow","period":"day"}`))
	if err != nil || !strings.Contains(out, `"place":"Paris, Texas, United States"`) {
		t.Fatal(out, err)
	}
	c = liveFixture(func(r *http.Request) (string, error) {
		return "", errors.New("transport rejected secret URL " + r.URL.String())
	})
	out, err = c.execute(context.Background(), forecastTool, q)
	if err != nil || !strings.Contains(out, "unavailable") || strings.Contains(out, "private-fake-token") {
		t.Fatal(out, err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err = c.execute(ctx, forecastTool, q); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func TestLiveInfoMarketPartialAndFreshness(t *testing.T) {
	// Saturday/Sunday returns the last actual trading day, never the lookup date.
	c := liveFixture(func(r *http.Request) (string, error) {
		q := r.URL.Query()
		if r.URL.Host != "www.alphavantage.co" || q.Has("entitlement") {
			t.Fatal("wrong provider or freshness")
		}
		switch q.Get("function") {
		case "SYMBOL_SEARCH":
			if q.Get("keywords") == "Example" {
				return `{"bestMatches":[{"1. symbol":"X","2. name":"Example, Inc.","3. type":"Equity","4. region":"United States","8. currency":"USD"},{"1. symbol":"XX","2. name":"Example River","3. type":"Equity","4. region":"United States","8. currency":"USD"}]}`, nil
			}
			return `{"Note":"provider throttled request"}`, nil
		case "GLOBAL_QUOTE":
			return `{"Global Quote":{"01. symbol":"X","05. price":"101.00","08. previous close":"100.00","07. latest trading day":"2026-11-27"}}`, nil
		default:
			t.Fatal(q)
			return "", nil
		}
	})
	q := []byte(`{"securities":["Example","Missing"]}`)
	out, err := c.execute(context.Background(), marketTool, q)
	for _, s := range []string{"2026-11-27", "end_of_day", `"from_today":false`, `"change_percent":1`, `"requested":"Missing"`, "unavailable"} {
		if err != nil || !strings.Contains(out, s) {
			t.Fatal(out, err)
		}
	}
	if strings.Contains(out, "private-fake-token") {
		t.Fatal("exposed credentials")
	}
	c.marketKey = ""
	out, err = c.execute(context.Background(), marketTool, q)
	if err != nil || !strings.Contains(out, "credentials unavailable") {
		t.Fatal(out, err)
	}
}

func TestLiveInfoSlowQuotePreservesOtherCompanyAndTradingDate(t *testing.T) {
	secondReady := make(chan struct{})
	c := liveFixture(func(r *http.Request) (string, error) {
		q := r.URL.Query()
		if q.Get("keywords") == "Slow" {
			select {
			case <-secondReady:
				return "", errors.New("connection lost, private-fake-token")
			case <-r.Context().Done():
				return "", r.Context().Err()
			}
		}
		if q.Get("keywords") == "AAPL" {
			return `{"bestMatches":[{"1. symbol":"AAPL","2. name":"Apple Inc.","3. type":"Equity","4. region":"United States","8. currency":"USD"}]}`, nil
		}
		if q.Get("symbol") == "AAPL" {
			close(secondReady)
			return `{"Global Quote":{"01. symbol":"AAPL","05. price":"90","08. previous close":"100","07. latest trading day":"2026-10-30"}}`, nil
		}
		return "", errors.New("unexpected synthetic request")
	})
	// A Monday before the regular open, with a month-old close.
	c.now = func() time.Time { return time.Date(2026, 11, 30, 13, 0, 0, 0, time.UTC) }
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	out, err := c.execute(ctx, marketTool, []byte(`{"securities":["Slow","AAPL"]}`))
	var data struct {
		Retrieved string `json:"retrieved_at"`
		Results   []struct {
			Requested, Status, Freshness string
			TradingDate                  string  `json:"trading_date"`
			Change                       float64 `json:"change_percent"`
			FromToday                    bool    `json:"from_today"`
		}
	}
	if err != nil || json.Unmarshal([]byte(out), &data) != nil || len(data.Results) != 2 ||
		data.Results[0].Requested != "Slow" || data.Results[0].Status != "unavailable" || strings.Contains(out, "private-fake-token") {
		t.Fatal("expected sanitized partial response in request order", err, out)
	}
	quote := data.Results[1]
	if quote.Status != "available" || quote.Requested != "AAPL" || quote.TradingDate != "2026-10-30" ||
		quote.Change != -10 || quote.FromToday || quote.Freshness != "end_of_day" || data.Retrieved != "2026-11-30T13:00:00Z" {
		t.Fatal("verified historical quote lost or mislabeled as current", out)
	}
}

func TestLiveInfoQuoteWithheldAndShareClassAmbiguity(t *testing.T) {
	for _, tc := range []struct{ search, quote, want string }{
		{`{"Information":"bad credentials private-fake-token"}`, "", "provider withheld symbol lookup"},
		{`{"bestMatches":[{"1. symbol":"EX","2. name":"Example Inc.","3. type":"Equity","4. region":"United States","8. currency":"USD"}]}`, `{"Note":"quota private-fake-token"}`, "provider withheld the quote"},
		{`{"bestMatches":[{"1. symbol":"EX.A","2. name":"Example Inc.","3. type":"Equity","4. region":"United States","8. currency":"USD"},{"1. symbol":"EX.B","2. name":"Example Inc.","3. type":"Equity","4. region":"United States","8. currency":"USD"}]}`, "", `"status":"clarify"`},
	} {
		c := liveFixture(func(r *http.Request) (string, error) {
			if r.URL.Query().Get("function") == "SYMBOL_SEARCH" {
				return tc.search, nil
			}
			if tc.quote == "" {
				return "", errors.New("unexpected quote for unresolved issuer")
			}
			return tc.quote, nil
		})
		out, err := c.execute(context.Background(), marketTool, []byte(`{"securities":["Example"]}`))
		if err != nil || !strings.Contains(out, tc.want) || strings.Contains(out, "private-fake-token") {
			t.Fatal(err, out)
		}
	}
}

func TestLiveInfoForecastCoverage(t *testing.T) {
	const times = `["2026-12-01T12:00","2026-12-01T13:00","2026-12-01T14:00","2026-12-01T15:00","2026-12-01T16:00","2026-12-01T17:00"]`
	const zeros = `[0,0,0,0,0,0]`
	for _, tc := range []struct{ zone, chance, rain, want string }{
		{"Africa/Harare", zeros, zeros, "available"},
		{"Africa/Maputo", zeros, `[0,0,null,0,0,0]`, "partial"},
		{"Africa/Harare", `[null,null,null,null,null,null]`, `[null,null,null,null,null,null]`, "partial"},
		{"Europe/London", zeros, zeros, "unavailable"},
	} {
		c := liveFixture(func(r *http.Request) (string, error) {
			if r.URL.Path == "/v1/search" {
				return fakeCity, nil
			}
			return `{"timezone":"` + tc.zone + `","hourly":{"time":` + times + `,"temperature_2m":[24,25,26,25,24,23],"precipitation_probability":` + tc.chance + `,"rain":` + tc.rain + `}}`, nil
		})
		out, err := c.execute(context.Background(), forecastTool, []byte(`{"place":"Harare","day":"tomorrow","period":"afternoon"}`))
		var result struct{ Status string }
		if err != nil || json.Unmarshal([]byte(out), &result) != nil || result.Status != tc.want || (ForecastSourceURL(out) == "") != (tc.want == "unavailable") {
			t.Fatalf("zone %s, want %s: %s, %v", tc.zone, tc.want, out, err)
		}
	}
}

func TestLiveInfoNetworkPolicy(t *testing.T) {
	t.Setenv("OFFGRID_ENABLE_WEATHER", "false")
	t.Setenv("OFFGRID_ENABLE_MARKET_QUOTES", "false")
	if _, ok := NewToolRegistry().Capability(forecastTool); ok {
		t.Fatal("present before opt-in")
	}
	t.Setenv("OFFGRID_ENABLE_WEATHER", "true")
	t.Setenv("OFFGRID_ENABLE_MARKET_QUOTES", "true")
	registry := NewToolRegistry()
	for _, id := range []string{marketTool, forecastTool} {
		d, ok := registry.Capability(id)
		if !ok || d.Kind != capabilities.Network || d.Risk != capabilities.RiskMedium || d.Location != "service" {
			t.Fatal(d)
		}
	}
}

// Optional probe. No configured credentials or personal locations are read.
func TestLiveInfoPublicForecast(t *testing.T) {
	if os.Getenv("OFFGRID_TEST_PUBLIC_FORECAST") != "1" {
		t.Skip("requires explicit public provider request")
	}
	c := configuredLiveInfo()
	c.weatherKey = ""
	for _, day := range []string{"tomorrow", "saturday"} {
		args, _ := json.Marshal(map[string]string{"place": "Harare, Zimbabwe", "day": day, "period": "afternoon"})
		out, err := c.execute(context.Background(), forecastTool, args)
		if err != nil || ForecastSourceURL(out) == "" {
			t.Fatal(out, err)
		}
		t.Logf("%s public forecast receipt: %s", day, out)
	}
}
