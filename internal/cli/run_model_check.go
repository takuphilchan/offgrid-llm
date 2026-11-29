package cli

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/serviceclient"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

func serviceHasRunModel(ctx context.Context, env Environment, port int, id string) bool {
	probe, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	client, err := serviceclient.New(fmt.Sprintf("http://127.0.0.1:%d", port), env.Getenv("OFFGRID_API_KEY"), env.HTTP)
	if err != nil {
		return false
	}
	var catalog struct {
		Data []api.Model `json:"data"`
	}
	if err := client.JSON(probe, http.MethodGet, "/v1/models", nil, &catalog); err != nil {
		return false
	}
	for _, candidate := range catalog.Data {
		if candidate.ID == id && candidate.SupportsChat() {
			return true
		}
	}
	return false
}
