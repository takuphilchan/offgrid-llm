package agents

import (
	"context"
	"math"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

type marketSecurity struct {
	Symbol   string `json:"1. symbol"`
	Name     string `json:"2. name"`
	Type     string `json:"3. type"`
	Region   string `json:"4. region"`
	Currency string `json:"8. currency"`
}

func (c liveInfoClient) quotes(ctx context.Context, securities []string) any {
	if c.marketKey == "" {
		return missingInfo("Alpha Vantage credentials unavailable")
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	out := make([]map[string]any, len(securities))
	var lookups sync.WaitGroup
	// Admission allows at most four securities. Independent reads let a slow
	// or unreachable security use its time without starving the other quotes.
	for i, security := range securities {
		lookups.Add(1)
		go func() {
			defer lookups.Done()
			res := missingInfo("lookup deadline exceeded")
			if ctx.Err() == nil {
				res = c.usQuote(ctx, strings.TrimSpace(security))
			}
			res["requested"] = security
			out[i] = res
		}()
	}
	lookups.Wait()
	return map[string]any{"source": "Alpha Vantage", "retrieved_at": c.now().UTC().Format(time.RFC3339), "results": out}
}

type marketProviderMessage struct {
	Note         string
	Information  string
	ErrorMessage string `json:"Error Message"`
}

func (m marketProviderMessage) withheld() bool {
	return m.Note != "" || m.Information != "" || m.ErrorMessage != ""
}

// A company name can be spoken without its corporate suffix. A collision
// between share classes remains a choice, even for an exact issuer name.
func issuerName(s string) string {
	s = strings.TrimSuffix(strings.TrimSpace(strings.ToLower(s)), ".")
	for _, suffix := range []string{" inc", " incorporated", " corporation", " corp", " limited", " ltd", " plc"} {
		if strings.HasSuffix(s, suffix) {
			return strings.TrimRight(strings.TrimSuffix(s, suffix), ", ")
		}
	}
	return s
}

func (c liveInfoClient) usQuote(ctx context.Context, security string) map[string]any {
	const endpoint = "https://www.alphavantage.co/query"
	var search struct {
		marketProviderMessage
		BestMatches []marketSecurity
	}
	err := c.fetch(ctx, endpoint, url.Values{"function": {"SYMBOL_SEARCH"}, "keywords": {security}, "apikey": {c.marketKey}}, &search)
	if err != nil {
		return missingInfo(err.Error())
	}
	if search.withheld() {
		// Never echo provider error strings (they can contain the query/key).
		return missingInfo("provider withheld symbol lookup; check service key, access and quota")
	}
	var matches, issuers []marketSecurity
	for _, m := range search.BestMatches {
		if m.Type != "Equity" || m.Region != "United States" || m.Symbol == "" || m.Currency == "" {
			continue
		}
		if strings.EqualFold(m.Symbol, security) {
			matches = []marketSecurity{m}
			issuers = nil
			break
		}
		if issuerName(m.Name) == issuerName(security) {
			issuers = append(issuers, m)
		}
		matches = append(matches, m)
	}
	if len(issuers) > 0 {
		matches = issuers
	}
	if len(matches) == 0 {
		return missingInfo("no verified US equity match; symbol lookup may be unavailable")
	}
	if len(matches) > 1 {
		var options []string
		for _, m := range matches {
			options = append(options, m.Symbol+" ("+m.Name+")")
			if len(options) == 5 {
				break
			}
		}
		return map[string]any{"status": "clarify", "choices": options}
	}
	m := matches[0]
	var quote struct {
		marketProviderMessage
		Global map[string]string `json:"Global Quote"`
	}
	err = c.fetch(ctx, endpoint, url.Values{"function": {"GLOBAL_QUOTE"}, "symbol": {m.Symbol}, "apikey": {c.marketKey}}, &quote)
	if err != nil {
		return missingInfo(err.Error())
	}
	if quote.withheld() {
		return missingInfo("provider withheld the quote; check service key, access and quota")
	}
	row := quote.Global
	close, ce := strconv.ParseFloat(row["05. price"], 64)
	prev, pe := strconv.ParseFloat(row["08. previous close"], 64)
	date, de := time.Parse(time.DateOnly, row["07. latest trading day"])
	zone, err := time.LoadLocation("America/New_York")
	if err != nil {
		return missingInfo("US market timezone unavailable")
	}
	requestDate := c.now().In(zone).Format(time.DateOnly)
	if ce != nil || pe != nil || de != nil || close <= 0 || prev <= 0 || math.IsNaN(close) || math.IsInf(close, 0) || math.IsNaN(prev) || math.IsInf(prev, 0) || row["01. symbol"] != m.Symbol || date.Format(time.DateOnly) > requestDate {
		return missingInfo("no dated, matching quote and previous close")
	}
	pct := math.Round((close-prev)/prev*10000) / 100
	if math.IsNaN(pct) || math.IsInf(pct, 0) {
		return missingInfo("invalid price comparison")
	}
	return map[string]any{"status": "available", "name": m.Name, "symbol": m.Symbol, "region": m.Region, "currency": m.Currency,
		"trading_date": date.Format(time.DateOnly), "market_local_date": requestDate, "from_today": date.Format(time.DateOnly) == requestDate, "freshness": "end_of_day", "price": row["05. price"], "previous_close": row["08. previous close"], "change_percent": pct}
}
