//go:build windows && amd64

package computer

import (
	"time"
)

func (driver *NativeWindows) FocusSelected() error {
	if driver.selected == nil {
		return ErrControlScope
	}
	return focusWindowsSurface(driver.selected.hwnd, func() (uintptr, error) {
		if err := driver.checkTarget(false); err != nil {
			return 0, err
		}
		hwnd, _, _ := foregroundWindow.Call()
		return hwnd, nil
	}, func(hwnd uintptr) bool {
		set, _, _ := user32.NewProc("SetForegroundWindow").Call(hwnd)
		return set != 0
	})
}

func focusWindowsSurface(target uintptr, readForeground func() (uintptr, error), request func(uintptr) bool) error {
	before, err := readForeground()
	if err != nil || before == target {
		return err
	}
	accepted := request(target)
	// A zero return means Windows did not bring the window to the foreground.
	// Recheck the exact target. Another user action may have focused it, and
	// GetForegroundWindow can return NULL transiently during a switch.
	for attempt := 0; attempt < 10; attempt++ {
		if attempt > 0 {
			time.Sleep(20 * time.Millisecond)
		}
		current, err := readForeground()
		if err != nil {
			return ErrUncertain
		}
		if current == target {
			return nil
		}
		if !accepted && current != 0 {
			return errForegroundRefused
		}
	}
	// The request was accepted but cannot be confirmed, or the OS never
	// supplied a readable foreground. Never send the request a second time.
	return ErrUncertain
}
