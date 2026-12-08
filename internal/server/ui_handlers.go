package server

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// Handler functions (placeholders for now)
func (s *Server) handleRoot(w http.ResponseWriter, r *http.Request) {
	// Serve the UI at root by default, but allow API clients to request JSON.
	if r.URL.Path == "/" {
		accept := r.Header.Get("Accept")
		if strings.Contains(accept, "application/json") || r.URL.Query().Get("format") == "json" {
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprintf(w, `{"name":"OffGrid LLM","version":"%s","status":"running"}`, s.version)
			return
		}

		s.handleWebUI(w, r)
		return
	}

	http.NotFound(w, r)
}

func (s *Server) handleWebUI(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	http.ServeFile(w, r, filepath.Join(resolveUIRoot(), "index.html"))
}

func uiStaticFiles(root string) http.Handler {
	files := http.FileServer(http.Dir(root))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// The entry document and bootstrap resources keep the same URLs on upgrade.
		// Only bundled assets under assets/ carry a content digest in their names.
		if !strings.HasPrefix(strings.TrimPrefix(r.URL.Path, "/"), "assets/") {
			w.Header().Set("Cache-Control", "no-store")
		}
		files.ServeHTTP(w, r)
	})
}

func resolveUIRoot() string {
	executable, _ := os.Executable()
	if resolved, err := filepath.EvalSymlinks(executable); err == nil {
		executable = resolved
	}
	return resolveUIRootForExecutable(executable)
}

func resolveUIRootForExecutable(executable string) string {
	candidates := []string{}
	if configured := strings.TrimSpace(os.Getenv("OFFGRID_UI_DIR")); configured != "" {
		candidates = append(candidates, configured)
	}
	if executable != "" {
		directory := filepath.Dir(executable)
		candidates = append(candidates, filepath.Join(directory, "web", "ui"), filepath.Join(directory, "..", "ui"))
	}
	candidates = append(candidates, "apps/web/dist", "/var/lib/offgrid/web/ui")
	for _, candidate := range candidates {
		if info, err := os.Stat(filepath.Join(candidate, "index.html")); err == nil && info.Mode().IsRegular() {
			return candidate
		}
	}
	return "apps/web/dist"
}
