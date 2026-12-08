//go:build windows && amd64

package computer

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

// A receipt is accepted only from the utility child of the installed desktop
// that actually has focus. Keep both process handles live while comparing their
// images to the executable beside this worker's packaged resources.
func NativeDesktopPanelHost() bool {
	worker, err := os.Executable()
	if err != nil {
		return false
	}
	host := filepath.Clean(filepath.Join(filepath.Dir(worker), "..", "..", "..", "OffGrid LLM Desktop.exe"))
	utility, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(os.Getppid()))
	if err != nil {
		return false
	}
	defer windows.CloseHandle(utility)
	var info windows.PROCESS_BASIC_INFORMATION
	if windows.NtQueryInformationProcess(utility, windows.ProcessBasicInformation, unsafe.Pointer(&info), uint32(unsafe.Sizeof(info)), nil) != nil {
		return false
	}
	foreground, _, _ := foregroundWindow.Call()
	var pid uint32
	windowPID.Call(foreground, uintptr(unsafe.Pointer(&pid)))
	if pid == 0 || uintptr(pid) != info.InheritedFromUniqueProcessId {
		return false
	}
	main, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(main)
	var image [32768]uint16
	for _, process := range []windows.Handle{main, utility} {
		size := uint32(len(image))
		if windows.QueryFullProcessImageName(process, 0, &image[0], &size) != nil || !strings.EqualFold(filepath.Clean(windows.UTF16ToString(image[:size])), host) {
			return false
		}
	}
	current, _, _ := foregroundWindow.Call()
	return current == foreground
}

// The Electron main process owns the top-level application window. Startup of
// the utility and its native worker can outlast the click that opened the menu.
// Do not activate a picker over an unrelated application if focus changed.
func policyMenuOwnsForeground(hwnd uintptr) bool {
	var pid uint32
	if hwnd == 0 {
		return false
	}
	windowPID.Call(hwnd, uintptr(unsafe.Pointer(&pid)))
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return false
	}
	defer windows.CloseHandle(snapshot)
	parents := make(map[uint32]uint32)
	var row windows.ProcessEntry32
	row.Size = uint32(unsafe.Sizeof(row))
	var hostName string
	for err := windows.Process32First(snapshot, &row); err == nil; err = windows.Process32Next(snapshot, &row) {
		parents[row.ProcessID] = row.ParentProcessID
		if row.ProcessID == pid {
			hostName = windows.UTF16ToString(row.ExeFile[:])
		}
	}
	return policyMenuHostAncestor(windows.GetCurrentProcessId(), pid, hostName, parents)
}

func policyMenuHostAncestor(worker, foreground uint32, name string, parents map[uint32]uint32) bool {
	if !strings.EqualFold(name, "OffGrid LLM Desktop.exe") && !strings.EqualFold(name, "electron.exe") {
		return false
	}
	for parent, depth := parents[worker], 0; parent != 0 && depth < 32; parent, depth = parents[parent], depth+1 {
		if parent == foreground {
			return true
		}
	}
	return false
}

// NativeDesktopPolicyMenu paints the composer choices on a worker-owned HMENU.
// Only the command returned by Windows can enable session access. Escape,
// outside click, host Stop and an unavailable display all leave it ungranted.
func NativeDesktopPolicyMenu(ctx context.Context, menu DesktopPolicyMenu) (string, error) {
	if !menu.Valid() || ctx.Err() != nil {
		return "", ErrControlScope
	}
	words := policyMenuTranslation(menu.Locale)
	return showDesktopMenu(ctx, &desktopMenuPoint{*menu.X, *menu.Y}, desktopPolicyItems(words, menu.Mode), words.rtl)
}

func desktopPolicyItems(words policyMenuWords, mode ApprovalMode) []desktopMenuItem {
	return []desktopMenuItem{
		{label: words.heading},
		{choice: "ask_every_time", label: words.ask, help: words.askHelp, checked: mode == ApprovalAskEveryTime},
		{choice: "scoped_changes", label: words.scoped, help: words.scopedHelp, checked: mode == ApprovalScopedChanges},
		{choice: "full_task", label: words.fullTitle, help: words.full},
		{},
		{choice: "settings", label: words.settings},
	}
}

type desktopMenuItem struct {
	choice, label, help string
	checked             bool
}

type desktopMenuPoint struct{ X, Y int32 }

// Keyboard activation can leave the pointer on a different monitor. Keep a
// task review with the OffGrid window the owner actually activated.
func desktopReviewPoint(cursor desktopMenuPoint, hasCursor bool, bounds consentRect) desktopMenuPoint {
	if hasCursor && cursor.X >= bounds.Left && cursor.X < bounds.Right && cursor.Y >= bounds.Top && cursor.Y < bounds.Bottom {
		return cursor
	}
	return desktopMenuPoint{bounds.Left + (bounds.Right-bounds.Left)/2, bounds.Top + (bounds.Bottom-bounds.Top)*3/4}
}

func showDesktopMenu(ctx context.Context, anchor *desktopMenuPoint, items []desktopMenuItem, rtl bool) (string, error) {
	if ctx.Err() != nil {
		return "dismissed", nil
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	previousDPI, _, _ := user32.NewProc("SetThreadDpiAwarenessContext").Call(^uintptr(3))
	if previousDPI != 0 {
		defer user32.NewProc("SetThreadDpiAwarenessContext").Call(previousDPI)
	}
	oldForeground, _, _ := foregroundWindow.Call()
	if !policyMenuOwnsForeground(oldForeground) {
		return "dismissed", nil
	}
	anchored := anchor != nil
	if !anchored {
		var cursor desktopMenuPoint
		var bounds consentRect
		if ok, _, _ := user32.NewProc("GetWindowRect").Call(oldForeground, uintptr(unsafe.Pointer(&bounds))); ok == 0 {
			return "", ErrControlScope
		}
		ok, _, _ := user32.NewProc("GetCursorPos").Call(uintptr(unsafe.Pointer(&cursor)))
		position := desktopReviewPoint(cursor, ok != 0, bounds)
		anchor = &position
	}
	x, y := anchor.X, anchor.Y
	point := uintptr(uint64(uint32(x)) | uint64(uint32(y))<<32)
	if monitor, _, _ := user32.NewProc("MonitorFromPoint").Call(point, 0); monitor == 0 {
		return "", ErrControlScope
	}
	owner, _, _ := user32.NewProc("CreateWindowExW").Call(0x80, // WS_EX_TOOLWINDOW
		uintptr(unsafe.Pointer(consentText("STATIC"))), uintptr(unsafe.Pointer(consentText("OffGrid"))),
		0x80000000, uintptr(x), uintptr(y), 1, 1, 0, 0, 0, 0) // WS_POPUP
	if owner == 0 {
		return "", ErrControlScope
	}
	defer user32.NewProc("DestroyWindow").Call(owner)
	dpi, _, _ := user32.NewProc("GetDpiForWindow").Call(owner)
	panel, err := newDesktopMenuPanel(items, rtl, int32(dpi), desktopMenuPalette(), anchored)
	if err != nil {
		return "", err
	}
	defer panel.close()
	handle, _, _ := user32.NewProc("CreatePopupMenu").Call()
	if handle == 0 {
		return "", ErrControlScope
	}
	defer user32.NewProc("DestroyMenu").Call(handle)
	if !panel.install(owner, handle) {
		return "", ErrControlScope
	}
	defer panel.detach(owner)
	if current, _, _ := foregroundWindow.Call(); current != oldForeground || ctx.Err() != nil {
		return "dismissed", nil
	}
	user32.NewProc("ShowWindow").Call(owner, 4) // SW_SHOWNOACTIVATE
	user32.NewProc("SetForegroundWindow").Call(owner)
	foreground, _, _ := foregroundWindow.Call()
	if foreground != owner {
		return "", ErrControlScope
	}
	defer func() {
		current, _, _ := foregroundWindow.Call()
		if current == owner && oldForeground != 0 {
			user32.NewProc("SetForegroundWindow").Call(oldForeground)
		}
	}()
	// Stop and lost pipe cancel the menu without waiting for a menu selection.
	// Join cancellation before the owner handle can be destroyed or recycled.
	posted := make(chan struct{})
	cancelWatcher := context.AfterFunc(ctx, func() {
		user32.NewProc("PostMessageW").Call(owner, 0x001f, 0, 0) // WM_CANCELMODE
		close(posted)
	})
	defer func() {
		if !cancelWatcher() {
			<-posted
		}
	}()
	flags := uintptr(0x0100 | 0x0080) // TPM_RETURNCMD | TPM_NONOTIFY
	placement := ""
	if anchored {
		placement = os.Getenv("OFFGRID_MENU_PLACEMENT")
	}
	if placement != "below" {
		flags |= 0x0020
	} // TPM_BOTTOMALIGN
	if placement == "" && rtl {
		flags |= 0x0008 // A legacy RTL anchor identifies the leading edge.
	}
	id, _, _ := user32.NewProc("TrackPopupMenuEx").Call(handle, flags, uintptr(x), uintptr(y), owner, 0)
	if ctx.Err() != nil || id == 0 || id > uintptr(len(items)) || items[id-1].choice == "" {
		return "dismissed", nil
	}
	return items[id-1].choice, nil
}
