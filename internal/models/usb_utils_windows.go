//go:build windows
// +build windows

package models

import "golang.org/x/sys/windows"

// getDiskSpace returns available disk space in bytes for a given path (Windows)
func getDiskSpace(path string) (int64, error) {
	pathPtr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return 0, err
	}

	var available uint64
	if err := windows.GetDiskFreeSpaceEx(pathPtr, &available, nil, nil); err != nil {
		return 0, err
	}
	return int64(available), nil
}
