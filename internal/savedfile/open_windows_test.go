package savedfile

import (
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestSavedDocumentPinnedIdentityContentAndParent(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "Workshop supplies.txt")
	data := []byte("20 notebooks\r\nextension cord")
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	id := func(p string, dir bool) string {
		f, err := os.Open(p)
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		value, err := Identity(f, dir)
		if err != nil {
			t.Fatal(err)
		}
		return value
	}
	dirID, fileID, revision := id(root, true), id(path, false), fmt.Sprintf("%x", sha256.Sum256(data))
	pin := func(name, rID, fID, hash string) (*Pinned, error) { return Pin(root, name, rID, fID, hash, len(data)) }
	file, err := pin(filepath.Base(path), dirID, fileID, revision)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Rename(path, path+".moved"); err == nil {
		t.Fatal("renamed pinned file")
	}
	if err = os.WriteFile(path, data, 0600); err == nil {
		t.Fatal("wrote to pinned file")
	}
	file.Close()
	for _, bad := range []struct{ name, root, file, hash string }{
		{filepath.Base(path), dirID, fileID, fmt.Sprintf("%064d", 0)},
		{filepath.Base(path), "other directory", fileID, revision},
		{"..\\outside.txt", dirID, fileID, revision},
		{"Workshop supplies.txt:stream.txt", dirID, fileID, revision},
	} {
		if p, e := pin(bad.name, bad.root, bad.file, bad.hash); e == nil {
			p.Close()
			t.Fatalf("accepted %q", bad.name)
		}
	}
	if err = os.Rename(path, path+".original"); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	if p, e := pin(filepath.Base(path), dirID, fileID, revision); e == nil {
		p.Close()
		t.Fatal("accepted replacement with identical bytes")
	}
}
