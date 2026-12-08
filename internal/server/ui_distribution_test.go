package server

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestWorkspaceReopensUpdatedUIAndBootstrapResources(t *testing.T) {
	root := t.TempDir()
	t.Setenv("OFFGRID_UI_DIR", root)
	index := filepath.Join(root, "index.html")
	if err := os.WriteFile(index, []byte("before upgrade"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "workspace-startup.js"), []byte("bootstrap"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(root, "assets"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "assets", "chat-AbC12345.js"), []byte("hashed module"), 0600); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	(&Server{}).registerUIRoutes(mux, routeGuards{})
	check := func(url, want string) {
		t.Helper()
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, httptest.NewRequest(http.MethodGet, url, nil))
		if response.Code != http.StatusOK || response.Header().Get("Cache-Control") != "no-store" || response.Body.String() != want {
			t.Fatalf("%s: %d %q %q", url, response.Code, response.Header().Get("Cache-Control"), response.Body.String())
		}
	}
	check("/ui/", "before upgrade")
	if err := os.WriteFile(index, []byte("after upgrade"), 0600); err != nil {
		t.Fatal(err)
	}
	check("/ui/", "after upgrade")
	check("/ui/?build=new", "after upgrade")
	check("/", "after upgrade")
	check("/ui/workspace-startup.js", "bootstrap")
	asset := httptest.NewRecorder()
	mux.ServeHTTP(asset, httptest.NewRequest(http.MethodGet, "/ui/assets/chat-AbC12345.js", nil))
	if asset.Code != http.StatusOK || asset.Header().Get("Cache-Control") == "no-store" || asset.Body.String() != "hashed module" {
		t.Fatal("content-addressed modules must remain cacheable")
	}
}

func TestPackagedUIDiscoveryAndOverride(t *testing.T) {
	root := t.TempDir()
	packaged := filepath.Join(root, "web", "ui")
	configured := filepath.Join(root, "configured")
	for _, dir := range []string{packaged, configured} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("fixture"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	executable := filepath.Join(root, "offgrid.exe")
	t.Setenv("OFFGRID_UI_DIR", "")
	if got := resolveUIRootForExecutable(executable); got != packaged {
		t.Fatalf("got %q, want %q", got, packaged)
	}
	t.Setenv("OFFGRID_UI_DIR", configured)
	if got := resolveUIRootForExecutable(executable); got != configured {
		t.Fatalf("explicit UI override lost: %q", got)
	}
	if err := os.Remove(filepath.Join(configured, "index.html")); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(configured, "index.html"), 0700); err != nil {
		t.Fatal(err)
	}
	if got := resolveUIRootForExecutable(executable); got != packaged {
		t.Fatalf("directory accepted as UI index: %q", got)
	}
}
