package serviceclient

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestPrepareSelectedModelOutlivesOrdinaryTimeoutAndChecksReceipt(t *testing.T) {
	for _, returned := range []string{"portable", "different"} {
		t.Run(returned, func(t *testing.T) {
			host := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var request map[string]string
				if r.Method != http.MethodPost || r.URL.Path != "/v1/inference/prepare" || r.Header.Get("Authorization") != "Bearer fixture" || json.NewDecoder(r.Body).Decode(&request) != nil || len(request) != 1 || request["model"] != "portable" {
					t.Error("preparation lost its model, service or authorization")
				}
				time.Sleep(25 * time.Millisecond)
				_ = json.NewEncoder(w).Encode(map[string]any{"model": returned, "prepared": true})
			}))
			defer host.Close()
			client, err := New(host.URL, "fixture", &http.Client{Timeout: time.Millisecond})
			if err != nil {
				t.Fatal(err)
			}
			err = client.PrepareSelectedModel(context.Background(), "portable")
			if (err == nil) != (returned == "portable") || client.http.Timeout != time.Millisecond {
				t.Fatalf("unexpected preparation result or changed shared timeout: %v", err)
			}
		})
	}
}
