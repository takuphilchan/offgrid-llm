package serviceclient

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/sessions"
)

// PrepareSelectedModel can outlive the ordinary 30-second request deadline on USB.
func (c *Client) PrepareSelectedModel(ctx context.Context, model string) error {
	return c.prepareModel(ctx, model, nil, false)
}

func (c *Client) PrepareProfileModel(ctx context.Context, model string, agent sessions.AgentSelection, requestWorkspace bool) error {
	return c.prepareModel(ctx, model, &agent, requestWorkspace)
}

func (c *Client) prepareModel(ctx context.Context, model string, agent *sessions.AgentSelection, requestWorkspace bool) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	transport := *c.http
	transport.Timeout = 0
	client := *c
	client.http = &transport
	var receipt struct {
		Model          string
		Prepared       bool
		PrefixPrepared bool `json:"prefix_prepared"`
	}
	body := struct {
		Model            string                   `json:"model"`
		Agent            *sessions.AgentSelection `json:"agent,omitempty"`
		RequestWorkspace bool                     `json:"request_workspace,omitempty"`
	}{model, agent, requestWorkspace}
	if err := client.JSON(ctx, http.MethodPost, "/v1/inference/prepare", body, &receipt); err != nil {
		return err
	}
	if receipt.Model != model || !receipt.Prepared || agent != nil && !receipt.PrefixPrepared {
		return errors.New("model preparation returned an incomplete receipt")
	}
	return nil
}
