package models

import (
	"errors"
	"os"
	"path"
	"path/filepath"
)

// GGUFStorageEstimate uses the same digest-specific staging files as acquisition.
// The installer renames completed artifacts in place on the model volume.
func GGUFStorageEstimate(dir, local string, bundle GGUFBundle) (required, available int64, err error) {
	if err := bundle.Validate(); err != nil {
		return 0, 0, err
	}
	// A fresh workspace may have a planned model directory on an existing
	// volume. Preview is read-only, so inspect its nearest existing ancestor.
	volumePath := filepath.Clean(dir)
	for {
		_, statErr := os.Stat(volumePath)
		parent := filepath.Dir(volumePath)
		if !errors.Is(statErr, os.ErrNotExist) || parent == volumePath {
			break
		}
		volumePath = parent
	}
	available, err = getDiskSpace(volumePath)
	return bundle.TotalBytes() - retainedBundleBytes(dir, local, bundle, true), available, err
}

// RetainedGGUFBundleBytes reports resumable storage, not verified installation.
// It uses the pinned digest-specific staging names and never follows symlinks.
func RetainedGGUFBundleBytes(dir, local string, b GGUFBundle) int64 {
	return retainedBundleBytes(dir, local, b, false)
}

func retainedBundleBytes(dir, local string, b GGUFBundle, estimate bool) int64 {
	if b.Validate() != nil || !validArtifactPath(local) || path.Base(local) != local {
		return 0
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return 0
	}
	defer root.Close()
	var total int64
	for i, a := range b.Artifacts() {
		target := local
		if i == 1 {
			target = companionPath(local, b)
		}
		if checkedDirectory(root, path.Dir(target)) != nil {
			continue
		}
		names := []string{target, target + "." + a.SHA256[:16] + ".tmp"}
		if estimate && i == 1 {
			// Repair preserves a damaged projector and needs space for the replacement.
			// The install receipt verifies identity without hashing GBs during review.
			if _, installed, ok := installedCompanionBundle(filepath.Join(dir, local)); !ok || installed.Projector.SHA256 != a.SHA256 {
				names = names[1:]
			}
		}
		for _, name := range names {
			if identity, err := assetIdentity(root, name); err == nil {
				if estimate && (identity.Size > a.Size || name == target && identity.Size != a.Size) {
					continue
				}
				total += min(identity.Size, a.Size)
				break
			}
		}
	}
	return total
}
