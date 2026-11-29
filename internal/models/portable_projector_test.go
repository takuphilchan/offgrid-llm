package models

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPortableProjectorDiscoveryKeepsModelIdentity(t *testing.T) {
	for _, bad := range []string{"", "missing", "receipt", "directory"} {
		t.Run(bad, func(t *testing.T) {
			root := t.TempDir()
			for _, name := range []string{"Qwen3.5-2B-Q4_K_M.gguf", "Qwen3.5-4B-Q4_K_M.gguf", "Qwen3.5-4B-mmproj-F16.gguf", "mmproj-F16.gguf"} {
				if err := os.WriteFile(filepath.Join(root, name), []byte("fixture"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			companion := filepath.Join(root, "Qwen3.5-2B-mmproj-F16.gguf")
			if bad == "directory" {
				if err := os.Mkdir(companion, 0700); err != nil {
					t.Fatal(err)
				}
			} else if bad != "missing" {
				if err := os.WriteFile(companion, []byte("fixture"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if bad == "receipt" {
				if err := os.WriteFile(filepath.Join(root, "Qwen3.5-2B-Q4_K_M.gguf.assets.json"), []byte("invalid"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			r := NewRegistry(root)
			if err := r.ScanModels(); err != nil {
				t.Fatal(err)
			}
			if len(r.models) != 2 {
				t.Fatalf("projector offered as chat model: %d", len(r.models))
			}
			for id, m := range r.models {
				if id == "Qwen3.5-2B-Q4_K_M" {
					want := ""
					if bad == "" {
						want = companion
					}
					if m.ProjectorPath != want {
						t.Fatalf("wrong companion: %q want %q", m.ProjectorPath, want)
					}
				} else if m.ProjectorPath != filepath.Join(root, "Qwen3.5-4B-mmproj-F16.gguf") {
					t.Fatalf("4B companion lost: %+v", m)
				}
			}
		})
	}
	if got := GetProjectorFilename("Qwen3.5-2B", "Qwen3.5-2B0-Q4_K_M.gguf"); got != "" {
		t.Fatal("partial size matched", got)
	}
}
