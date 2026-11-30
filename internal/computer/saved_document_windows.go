//go:build windows && amd64

package computer

import (
	"context"
	"time"
	"unsafe"

	ole "github.com/go-ole/go-ole"
	"github.com/takuphilchan/offgrid-llm/internal/savedfile"
	"golang.org/x/sys/windows"
)

// The activation manager gets one Shell item, the already selected Notepad
// package and the open verb. No file association, executable or command line
// can be chosen by the model.
func (d *NativeWindows) ReopenSavedDocument(ctx context.Context, binding ControlBinding, saved SavedDocument) (*DocumentReference, error) {
	if d.checkTarget(true) != nil || d.selected.target.Identity != binding.Target {
		return nil, ErrControlScope
	}
	app, err := d.TargetApplication(d.selected.target)
	if err != nil || !notepadDocumentProfile(app.AUMID, app.FullName) {
		return nil, ErrDocumentUnavailable
	}
	registered, err := resolvePackagedApplication(app.AUMID, "")
	if err != nil || registered.packageIdentity == nil || registered.packageIdentity.FullName != app.FullName {
		return nil, ErrControlScope
	}
	file, err := savedfile.Pin(saved.Root, saved.Name, saved.RootIdentity, saved.FileIdentity, saved.Revision, saved.Bytes)
	if err != nil {
		return nil, ErrDocumentChanged
	}
	defer file.Close()
	before, source, err := d.ReadDocument(ctx, binding)
	if err != nil || !before.Complete || DocumentTextDigest(source.Text) != saved.Revision {
		return nil, ErrDocumentChanged
	}
	shell := windows.NewLazySystemDLL("shell32.dll")
	name, err := windows.UTF16PtrFromString(file.Path)
	if err != nil {
		return nil, ErrDocumentChanged
	}
	var item, array *ole.IUnknown
	hr, _, _ := shell.NewProc("SHCreateItemFromParsingName").Call(uintptr(unsafe.Pointer(name)), 0, uintptr(unsafe.Pointer(ole.NewGUID("{43826D1E-E718-42EE-BC55-A1E261C37BFE}"))), uintptr(unsafe.Pointer(&item)))
	if int32(hr) < 0 || item == nil {
		return nil, ErrDocumentUnavailable
	}
	defer item.Release()
	hr, _, _ = shell.NewProc("SHCreateShellItemArrayFromShellItem").Call(uintptr(unsafe.Pointer(item)), uintptr(unsafe.Pointer(ole.NewGUID("{B63EA76D-1F85-456F-A19C-48159EFA858B}"))), uintptr(unsafe.Pointer(&array)))
	if int32(hr) < 0 || array == nil {
		return nil, ErrDocumentUnavailable
	}
	defer array.Release()
	manager, err := ole.CreateInstance(ole.NewGUID("{45BA127D-10A8-46EA-8AB7-56EA9078943C}"), ole.NewGUID("{2E941141-7F97-4756-BA1D-9DECDE894A3D}"))
	if err != nil {
		return nil, err
	}
	defer manager.Release()
	id, _ := windows.UTF16PtrFromString(app.AUMID)
	verb, _ := windows.UTF16PtrFromString("open")
	if ctx.Err() != nil || d.checkTarget(true) != nil || checkInstalledApplication(registered) != nil {
		return nil, ErrControlScope
	}
	var pid uint32
	if err = comCall(manager, 4, uintptr(unsafe.Pointer(id)), uintptr(unsafe.Pointer(array)), uintptr(unsafe.Pointer(verb)), uintptr(unsafe.Pointer(&pid))); err != nil {
		return nil, ErrUncertain
	}
	if pid != d.selected.pid {
		return nil, nil
	}
	// Some editor versions expose only the basename. In that case activation
	// succeeded, but the visible file association cannot be confirmed.
	deadline := time.NewTimer(3 * time.Second)
	defer deadline.Stop()
	tick := time.NewTicker(120 * time.Millisecond)
	defer tick.Stop()
	for {
		if ref := d.savedTabMatches(ctx, binding, file.Path, saved.Revision, before); ref != nil {
			return ref, nil
		}
		select {
		case <-ctx.Done():
			return nil, ErrUncertain
		case <-deadline.C:
			return nil, nil
		case <-tick.C:
		}
	}
}

func (d *NativeWindows) savedTabMatches(ctx context.Context, binding ControlBinding, path, revision string, before DocumentInventory) *DocumentReference {
	if ctx.Err() != nil || d.checkTarget(true) != nil {
		return nil
	}
	inventory, snapshot, err := d.ReadDocument(ctx, binding)
	if err != nil || inventory.Active == nil || DocumentTextDigest(snapshot.Text) != revision || d.documentState == nil {
		return nil
	}
	// A pre-existing tab can retain an obsolete file association after a
	// rename. A basename, path tooltip and identical text in such a tab do
	// not establish that it opened the object passed to ActivateForFile.
	for _, tab := range before.Documents {
		if tab.ID == inventory.Active.Document || tab.Container == inventory.Active.Container {
			return nil
		}
	}
	tab := d.documentState.docs[inventory.Active.Container].tabRef
	if tab == nil {
		return nil
	}
	var help ole.VARIANT
	if comCall(tab, 10, 30013, uintptr(unsafe.Pointer(&help))) != nil {
		return nil
	}
	defer help.Clear()
	if help.VT != ole.VT_BSTR || help.ToString() != path {
		return nil
	}
	after, again, err := d.ReadDocument(ctx, binding)
	if err == nil && after.Active != nil && after.Active.Document == inventory.Active.Document && after.Active.Generation == inventory.Active.Generation && again.Text == snapshot.Text && d.checkTarget(true) == nil {
		return &DocumentReference{Binding: *after.Active, SHA256: revision}
	}
	return nil
}
