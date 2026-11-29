package server

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/takuphilchan/offgrid-llm/internal/config"
	"github.com/takuphilchan/offgrid-llm/internal/models"
)

func TestTextCatalogEstimateUsesPinnedLocalMetadata(t *testing.T) {
	dir := t.TempDir()
	hub := models.NewHuggingFaceClient().WithHTTPClient(&http.Client{Transport: modelTestTransport(func(*http.Request) (*http.Response, error) {
		t.Fatal("catalog review contacted the network")
		return nil, nil
	})})
	s := &Server{config: &config.Config{ModelsDir: dir}, modelHub: hub}
	w := httptest.NewRecorder()
	s.handleDownloadEstimate(w, httptest.NewRequest("GET", "/v1/models/download/estimate?repository=ggml-org/SmolLM3-3B-GGUF&model_id=smollm3-3b&file=SmolLM3-Q4_K_M.gguf", nil))
	var result struct {
		Required  int64  `json:"required_free_bytes"`
		Total     int64  `json:"total_bytes"`
		Projector *bool  `json:"includes_projector"`
		Revision  string `json:"revision"`
	}
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Total != 1915305312 || result.Required != result.Total || result.Revision != "4965cb60b150737b68a0408c36aeefb65078f894" || result.Projector == nil || *result.Projector {
		t.Fatal(w.Code, w.Body.String())
	}
	if files, err := os.ReadDir(dir); err != nil || len(files) != 0 {
		t.Fatal("review wrote model data", err)
	}
}

func TestDownloadRejectsSpaceShortfallBeforeStartingTransfer(t *testing.T) {
	dir := t.TempDir()
	const id = "smollm3-3b"
	const repo = "ggml-org/SmolLM3-3B-GGUF"
	const filename = "SmolLM3-Q4_K_M.gguf"
	bundle := models.DefaultCatalog().PinnedTextBundle(id, repo, filename)
	_, available, err := models.GGUFStorageEstimate(dir, id+".gguf", *bundle)
	if err != nil {
		t.Fatal(err)
	}
	bundle.Weights.Size = available + (1 << 30)
	if err := bundle.Validate(); err != nil {
		t.Skip("test volume has space for the largest supported model")
	}
	previous := &DownloadProgress{Repository: repo, SourceFile: filename, Bundle: bundle, Status: "cancelled"}
	s := &Server{config: &config.Config{ModelsDir: dir}, downloadProgress: map[string]*DownloadProgress{id + ".gguf": previous}}
	request := httptest.NewRequest("POST", "/v1/models/download", strings.NewReader(`{"model_id":"smollm3-3b","repository":"ggml-org/SmolLM3-3B-GGUF","file_name":"SmolLM3-Q4_K_M.gguf"}`))
	response := httptest.NewRecorder()
	s.handleDownloadModel(response, request)
	if response.Code != http.StatusInsufficientStorage || s.downloadProgress[id+".gguf"] != previous || len(s.downloadCancelFuncs) != 0 {
		t.Fatal("shortfall created or replaced a transfer", response.Code, response.Body.String())
	}
}

func TestVisionDownloadCompletesAllAssetsAndRepairsMissing(t *testing.T) {
	dir := t.TempDir()
	revision := strings.Repeat("a", 40)
	contents := map[string]string{"family-Q4_K_M.gguf": "fixture weights", "mmproj-F16.gguf": "fixture projector"}
	var listing []map[string]any
	for name, data := range contents {
		digest := sha256.Sum256([]byte(data))
		listing = append(listing, map[string]any{"type": "file", "path": name, "size": len(data), "lfs": map[string]any{"oid": hex.EncodeToString(digest[:]), "size": len(data)}})
	}
	weightFetches := 0
	hf := models.NewHuggingFaceClient().WithHTTPClient(&http.Client{Transport: modelTestTransport(func(r *http.Request) (*http.Response, error) {
		var body []byte
		switch {
		case strings.Contains(r.URL.Path, "/tree/"):
			body, _ = json.Marshal(listing)
		case strings.Contains(r.URL.Path, "/api/models/"):
			body, _ = json.Marshal(map[string]any{"id": "fixture/vision", "sha": revision, "pipeline_tag": "image-text-to-text"})
		default:
			if !strings.Contains(r.URL.Path, "/resolve/"+revision+"/") {
				t.Errorf("mutable transfer: %s", r.URL)
			}
			name := filepath.Base(r.URL.Path)
			body = []byte(contents[name])
			if name == "family-Q4_K_M.gguf" {
				weightFetches++
			}
		}
		return &http.Response{StatusCode: 200, Header: http.Header{}, ContentLength: int64(len(body)), Body: io.NopCloser(bytes.NewReader(body)), Request: r}, nil
	})})
	s := &Server{config: &config.Config{DataDir: dir, ModelsDir: filepath.Join(dir, "models")}, registry: models.NewRegistry(filepath.Join(dir, "models")), runtimeCtx: context.Background(), modelHub: hf}
	total := len(contents["family-Q4_K_M.gguf"]) + len(contents["mmproj-F16.gguf"])
	estimate := func(want int) {
		t.Helper()
		w := httptest.NewRecorder()
		s.handleDownloadEstimate(w, httptest.NewRequest(http.MethodGet, "/v1/models/download/estimate?repository=fixture/vision&file=family-Q4_K_M.gguf&model_id=local-model", nil))
		var result struct {
			Required  int    `json:"required_free_bytes"`
			Total     int    `json:"total_bytes"`
			Available int64  `json:"available_bytes"`
			Revision  string `json:"revision"`
		}
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &result) != nil || result.Required != want || result.Total != total || result.Available <= 0 || result.Revision != revision {
			t.Fatalf("estimate (want %d): %d %s", want, w.Code, w.Body)
		}
	}
	estimate(total)
	if weightFetches != 0 {
		t.Fatal("preview transferred model weights")
	}
	request := func() {
		r := httptest.NewRequest(http.MethodPost, "/v1/models/download", strings.NewReader(`{"repository":"fixture/vision","file_name":"family-Q4_K_M.gguf","model_id":"local-model"}`))
		w := httptest.NewRecorder()
		s.handleDownloadModel(w, r)
		if w.Code != 200 {
			t.Fatalf("admission: %d %s", w.Code, w.Body)
		}
		s.downloadWorkers.Wait()
		p := s.downloadProgress["local-model.gguf"]
		if p == nil || p.Status != "complete" || p.Bundle == nil || p.BytesDone != int64(len(contents["family-Q4_K_M.gguf"])+len(contents["mmproj-F16.gguf"])) {
			t.Fatalf("incomplete operation: %+v", p)
		}
	}
	request()
	estimate(0)
	model, err := s.registry.GetModel("local-model")
	if err != nil || model.ProjectorPath == "" {
		t.Fatalf("missing installed vision assets: %+v %v", model, err)
	}
	if err := s.sessionImageReady("local-model"); err != nil {
		t.Fatal("installed projector rejected", err)
	}
	if err := os.WriteFile(model.ProjectorPath, nil, 0600); err != nil {
		t.Fatal(err)
	}
	if err := s.sessionImageReady("local-model"); err == nil {
		t.Fatal("empty projector admitted image inference")
	}
	// Restart reuses the pinned bundle, even if the upstream default moves.
	if err := s.loadDownloads(); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(model.ProjectorPath); err != nil {
		t.Fatal(err)
	}
	estimate(len(contents["mmproj-F16.gguf"]))
	request()
	if weightFetches != 1 {
		t.Fatalf("repair redownloaded unchanged weights %d times", weightFetches)
	}
	if _, err := os.Stat(model.ProjectorPath); err != nil {
		t.Fatal(fmt.Errorf("repair failed: %w", err))
	}
	// A retained source binding cannot be replaced by a new request using the
	// same local ID, even if the new source advertises identical weights.
	p := s.downloadProgress["local-model.gguf"]
	oldBundle := *p.Bundle
	oldBundle.Weights = p.Bundle.Weights
	oldSource := *oldBundle.Weights.Source
	oldSource.Path = "earlier-Q4_K_M.gguf"
	oldBundle.Weights.Source = &oldSource
	oldBundle.Weights.Path = oldSource.Path
	p.Bundle, p.SourceFile = &oldBundle, oldSource.Path
	r := httptest.NewRequest(http.MethodPost, "/v1/models/download", strings.NewReader(`{"repository":"fixture/vision","file_name":"family-Q4_K_M.gguf","model_id":"local-model"}`))
	w := httptest.NewRecorder()
	s.handleDownloadModel(w, r)
	if w.Code != http.StatusConflict || s.downloadProgress["local-model.gguf"].SourceFile != oldSource.Path {
		t.Fatalf("source binding was replaced: %d %s", w.Code, w.Body)
	}
}

func TestCatalogDownloadUsesReviewedRevisionAndRejectsChangedDigest(t *testing.T) {
	dir := t.TempDir()
	entry := models.DefaultCatalog().FindModel("qwen3.5-2b")
	file := "Qwen3.5-2B-Q4_K_M.gguf"
	repo := "unsloth/Qwen3.5-2B-GGUF"
	revision, _ := models.DefaultCatalog().PinnedSource(entry.ID, repo, file)
	fetches := 0
	hf := models.NewHuggingFaceClient().WithHTTPClient(&http.Client{Transport: modelTestTransport(func(r *http.Request) (*http.Response, error) {
		fetches++
		if !strings.Contains(r.URL.Path, revision) || strings.Contains(r.URL.Path, "/resolve/") {
			t.Errorf("mutable metadata or premature transfer: %s", r.URL)
		}
		var value any
		if strings.Contains(r.URL.Path, "/tree/") {
			value = []map[string]any{}
			for _, name := range []string{file, "mmproj-F16.gguf"} {
				value = append(value.([]map[string]any), map[string]any{"type": "file", "path": name, "size": 12, "lfs": map[string]any{"oid": strings.Repeat("b", 64), "size": 12}})
			}
		} else {
			value = map[string]any{"id": repo, "sha": revision, "pipeline_tag": "image-text-to-text"}
		}
		body, _ := json.Marshal(value)
		return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(bytes.NewReader(body)), Request: r}, nil
	})})
	s := &Server{config: &config.Config{ModelsDir: dir}, modelHub: hf}
	body, _ := json.Marshal(map[string]string{"model_id": entry.ID, "repository": repo, "file_name": file})
	w := httptest.NewRecorder()
	s.handleDownloadModel(w, httptest.NewRequest("POST", "/v1/models/download", bytes.NewReader(body)))
	if fetches == 0 || w.Code != 422 || !strings.Contains(w.Body.String(), "catalog_digest_mismatch") {
		t.Fatalf("changed catalog artifact accepted: %d %s", w.Code, w.Body)
	}
	files, _ := os.ReadDir(dir)
	if len(files) != 0 || len(s.downloadProgress) != 0 {
		t.Fatal("rejected artifact changed model storage")
	}
}
