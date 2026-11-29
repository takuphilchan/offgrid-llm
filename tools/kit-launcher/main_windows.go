//go:build windows

// Build with go build -ldflags="-H windowsgui" for a console-free USB entry point.
package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"unsafe"

	"golang.org/x/sys/windows"
)

func main() {
	executable, err := os.Executable()
	if err == nil {
		root := filepath.Dir(executable)
		// The same launcher works inside an installed kit and at the USB root.
		for _, candidate := range []string{root, filepath.Join(root, "OFFGRID")} {
			if info, e := os.Stat(filepath.Join(candidate, "kit.json")); e != nil || !info.Mode().IsRegular() {
				continue
			}
			if info, e := os.Stat(filepath.Join(candidate, "portable-kit.json")); e != nil || !info.Mode().IsRegular() {
				continue
			}
			command := exec.Command(filepath.Join(candidate, "application", "OffGrid LLM Desktop.exe"))
			command.Dir = candidate
			if err = command.Start(); err == nil {
				_ = command.Process.Release()
				return
			}
			break
		}
	}
	title, _ := windows.UTF16PtrFromString("OffGrid kit cannot start")
	message, _ := windows.UTF16PtrFromString("Keep Start OffGrid.exe with the complete OffGrid kit. The application or completion manifest is missing or could not be opened. No workspace was changed.")
	windows.NewLazySystemDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(message)), uintptr(unsafe.Pointer(title)), 0x10)
	os.Exit(1)
}
