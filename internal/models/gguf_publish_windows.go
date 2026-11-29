package models

import (
	"os"
	"path/filepath"
	"runtime"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Move the closed, synced stage within the same directory. Windows supports
// this on exFAT as well as NTFS. Neither lookup resolves against the process
// working directory and a concurrent destination always survives.
func publishStagedGGUF(root *os.Root, stage, name string) error {
	parent := filepath.Dir(stage)
	if parent != filepath.Dir(name) {
		return os.ErrInvalid
	}
	dir, err := root.Open(parent)
	if err != nil {
		return err
	}
	defer dir.Close()
	directory := windows.Handle(dir.Fd())
	source, err := windows.NewNTUnicodeString(filepath.Base(stage))
	if err != nil {
		return err
	}
	attributes := windows.OBJECT_ATTRIBUTES{RootDirectory: directory, ObjectName: source, Attributes: windows.OBJ_CASE_INSENSITIVE | windows.OBJ_DONT_REPARSE}
	attributes.Length = uint32(unsafe.Sizeof(attributes))
	var file windows.Handle
	var status windows.IO_STATUS_BLOCK
	err = windows.NtCreateFile(&file, windows.DELETE, &attributes, &status, nil, 0, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, windows.FILE_OPEN, windows.FILE_NON_DIRECTORY_FILE|windows.FILE_OPEN_REPARSE_POINT, 0, 0)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(file)
	target, err := windows.UTF16FromString(filepath.Base(name))
	if err != nil {
		return err
	}
	target = target[:len(target)-1]
	type renameInformation struct {
		ReplaceIfExists uint32
		RootDirectory   windows.Handle
		FileNameLength  uint32
		FileName        [1]uint16
	}
	bytes := make([]byte, int(unsafe.Offsetof(renameInformation{}.FileName))+2*len(target))
	info := (*renameInformation)(unsafe.Pointer(&bytes[0]))
	info.RootDirectory = directory
	info.FileNameLength = uint32(2 * len(target))
	copy(unsafe.Slice(&info.FileName[0], len(target)), target)
	err = windows.NtSetInformationFile(file, &status, &bytes[0], uint32(len(bytes)), windows.FileRenameInformation)
	runtime.KeepAlive(dir)
	if err == windows.STATUS_OBJECT_NAME_COLLISION {
		return os.ErrExist
	}
	return err
}
