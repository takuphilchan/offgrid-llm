package storage

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Explicit scope: a fresh tiny source directory on the supplied test volume;
// archives and restored data stay in the ordinary isolated test directory.
func TestBackupFromExplicitRemovableVolume(t *testing.T) {
	base := os.Getenv("OFFGRID_TEST_REMOVABLE_BACKUP_ROOT")
	if base == "" {
		t.Skip("requires an explicit removable test root")
	}
	base, err := filepath.Abs(base)
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.MkdirTemp(base, "offgrid-backup-test-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if filepath.Dir(data) != filepath.Clean(base) || !strings.HasPrefix(filepath.Base(data), "offgrid-backup-test-") {
			t.Fatal("unexpected cleanup scope")
		}
		if err := os.RemoveAll(data); err != nil {
			t.Error(err)
		}
	})
	for _, name := range []string{".layout-version", "saved.txt"} {
		if err := os.WriteFile(filepath.Join(data, name), []byte("isolated removable fixture"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	local := t.TempDir()
	archive := filepath.Join(local, "snapshot.zip")
	if _, err := BackupWorkspace(context.Background(), data, archive, "test"); err != nil {
		t.Fatal(err)
	}
	restored := filepath.Join(local, "restored")
	if _, err := RestoreWorkspace(context.Background(), archive, restored, "test"); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{".layout-version", "saved.txt"} {
		bytes, err := os.ReadFile(filepath.Join(restored, name))
		if err != nil || string(bytes) != "isolated removable fixture" {
			t.Fatalf("restore mismatch: %s: %v", name, err)
		}
	}
}
