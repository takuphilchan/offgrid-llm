package savedfile

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"unicode"

	"golang.org/x/sys/windows"
)

// Pinned retains the directory chain and a non-writable, non-renamable file
// through Shell activation and independent observation of the editor.
type Pinned struct {
	Path    string
	handles []*os.File
}

func (p *Pinned) Close() {
	for i := len(p.handles) - 1; i >= 0; i-- {
		p.handles[i].Close()
	}
	p.handles = nil
}

func Pin(root, name, rootID, fileID, revision string, bytes int) (*Pinned, error) {
	errChanged := errors.New("saved document changed or unavailable")
	volume := filepath.VolumeName(root)
	if len(volume) != 2 || volume[1] != ':' || !filepath.IsAbs(root) || filepath.Clean(root) != root ||
		!filepath.IsLocal(name) || filepath.Base(name) != name || !strings.EqualFold(filepath.Ext(name), ".txt") ||
		strings.TrimSpace(name) != name || strings.HasPrefix(name, ".") || len(name) > 180 ||
		strings.ContainsAny(name, `/\:<>"|?*`) || strings.IndexFunc(name, unicode.IsControl) >= 0 ||
		bytes < 0 || bytes > 16<<20 || len(revision) != 64 || rootID == "" || fileID == "" {
		return nil, errChanged
	}
	result := &Pinned{Path: filepath.Join(root, name)}
	success := false
	defer func() {
		if !success {
			result.Close()
		}
	}()
	current := volume + `\`
	parts := strings.FieldsFunc(strings.TrimPrefix(root, current), func(r rune) bool { return r == '\\' })
	parts = append(parts, name)
	for i := -1; i < len(parts); i++ {
		if i >= 0 {
			current = filepath.Join(current, parts[i])
		}
		directory := i < len(parts)-1
		ptr, err := windows.UTF16PtrFromString(current)
		if err != nil {
			return nil, errChanged
		}
		flags, access, sharing := uint32(windows.FILE_FLAG_OPEN_REPARSE_POINT), uint32(windows.GENERIC_READ), uint32(windows.FILE_SHARE_READ)
		if directory {
			flags |= windows.FILE_FLAG_BACKUP_SEMANTICS
			access = windows.FILE_READ_ATTRIBUTES
			sharing |= windows.FILE_SHARE_WRITE
		}
		h, err := windows.CreateFile(ptr, access, sharing, nil, windows.OPEN_EXISTING, flags, 0)
		if err != nil {
			return nil, errChanged
		}
		f := os.NewFile(uintptr(h), current)
		result.handles = append(result.handles, f)
		id, err := Identity(f, directory)
		if err != nil || i == len(parts)-2 && id != rootID || !directory && id != fileID {
			return nil, errChanged
		}
		if !directory {
			hash := sha256.New()
			n, err := io.Copy(hash, io.LimitReader(f, int64(bytes)+1))
			if err != nil || n != int64(bytes) || hex.EncodeToString(hash.Sum(nil)) != revision {
				return nil, errChanged
			}
		}
	}
	success = true
	return result, nil
}
