//go:build windows && amd64

package computer

import (
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

// A message-only HWND never appears on the user's desktop. Exercise the real
// HMENU, accessibility metadata and window procedure against a memory bitmap.
// No TrackPopupMenu, foreground window inspection or grant is involved.
func TestDesktopMenuPaintsOwnedChoicesOffscreen(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	t.Setenv("OFFGRID_MENU_ZOOM", "1")
	t.Setenv("OFFGRID_MENU_WIDTH", "344")
	for _, tc := range []struct {
		name, theme string
		items       []desktopMenuItem
		rtl         bool
		dpi         int32
	}{
		{"policy-light", "#ffffff,#efefed,#171717,#535351,#e2e2e0", desktopPolicyItems(policyMenuTranslation("en"), ApprovalScopedChanges), false, 96},
		{"policy-light-150", "#ffffff,#efefed,#171717,#535351,#e2e2e0", desktopPolicyItems(policyMenuTranslation("en"), ApprovalScopedChanges), false, 144},
		{"policy-dark", "#181819,#222223,#f5f5f4,#b9b9b7,#303031", desktopPolicyItems(policyMenuTranslation("en"), ApprovalScopedChanges), false, 96},
		{"task-light", "#ffffff,#efefed,#171717,#535351,#e2e2e0", desktopTaskReviewItems("en", "Open the workshop packing list", ApprovalScopedChanges), false, 96},
		{"task-dark", "#181819,#222223,#f5f5f4,#b9b9b7,#303031", desktopTaskReviewItems("en", "Open the workshop packing list", ApprovalScopedChanges), false, 96},
		{"policy-ar-150", "#181819,#222223,#f5f5f4,#b9b9b7,#303031", desktopPolicyItems(policyMenuTranslation("ar"), ApprovalAskEveryTime), true, 144},
	} {
		t.Run(tc.name, func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			colors, ok := menuPalette(tc.theme)
			if !ok {
				t.Fatal("palette")
			}
			panel, err := newDesktopMenuPanel(tc.items, tc.rtl, tc.dpi, colors, true)
			if err != nil {
				t.Fatal(err)
			}
			defer panel.close()
			owner, _, _ := user32.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(consentText("STATIC"))), 0, 0, 0, 0, 0, 0, ^uintptr(2), 0, 0, 0)
			if owner == 0 {
				t.Fatal("message-only owner")
			}
			defer user32.NewProc("DestroyWindow").Call(owner)
			menu, _, _ := user32.NewProc("CreatePopupMenu").Call()
			if menu == 0 {
				t.Fatal("menu")
			}
			defer user32.NewProc("DestroyMenu").Call(menu)
			if !panel.install(owner, menu) {
				t.Fatal("install")
			}
			defer panel.detach(owner)
			runtime.GC()
			width := panel.width
			var height int32
			var bounds []consentRect
			for i, r := range panel.rows {
				var item winMenuItemInfo
				item.Size = uint32(unsafe.Sizeof(item))
				item.Mask = 0x20 | 0x100 | 0x02 | 0x01
				if ok, _, _ := user32.NewProc("GetMenuItemInfoW").Call(menu, uintptr(i), 1, uintptr(unsafe.Pointer(&item))); ok == 0 {
					t.Fatal("menu info")
				}
				if item.ID != uint32(i+1) || item.Type&0x100 == 0 || item.Data == 0 || r.checked != (item.State&8 != 0) || (r.choice == "") != (item.State&3 != 0) {
					t.Fatalf("native item %d lost attributes: %#v", i, item)
				}
				name := (*menuAccessibleName)(unsafe.Pointer(item.Data))
				if name.Signature != 0xAA0DF00D || windows.UTF16ToString(unsafe.Slice(name.Text, name.Length+1)) != strings.TrimSpace(r.label+" "+r.help) {
					t.Fatalf("inaccessible item %d", i)
				}
				measure := struct {
					Type, ID, ItemID, Width, Height uint32
					Data                            uintptr
				}{Type: 1, ItemID: item.ID, Data: item.Data}
				ret, _, _ := user32.NewProc("SendMessageW").Call(owner, 0x002c, 0, uintptr(unsafe.Pointer(&measure)))
				if ret != 1 || int32(measure.Width) != width || int32(measure.Height) != r.height || r.height <= 0 {
					t.Fatalf("unmeasured item %d (%d x %d)", i, measure.Width, measure.Height)
				}
				bounds = append(bounds, consentRect{0, height, width, height + r.height})
				height += r.height
			}
			dc, _, _ := consentGDI.NewProc("CreateCompatibleDC").Call(0)
			if dc == 0 {
				t.Fatal("DC")
			}
			defer consentGDI.NewProc("DeleteDC").Call(dc)
			var bmi struct {
				Size          uint32
				Width, Height int32
				Planes, Bits  uint16
				Other         [6]uint32
			}
			bmi.Size = 40
			bmi.Width = width
			bmi.Height = -height
			bmi.Planes = 1
			bmi.Bits = 32
			var pixels unsafe.Pointer
			bitmap, _, _ := consentGDI.NewProc("CreateDIBSection").Call(dc, uintptr(unsafe.Pointer(&bmi)), 0, uintptr(unsafe.Pointer(&pixels)), 0, 0)
			if bitmap == 0 || pixels == nil {
				t.Fatal("bitmap")
			}
			defer consentGDI.NewProc("DeleteObject").Call(bitmap)
			old, _, _ := consentGDI.NewProc("SelectObject").Call(dc, bitmap)
			defer consentGDI.NewProc("SelectObject").Call(dc, old)
			for i, r := range bounds {
				draw := struct {
					Type, ID, ItemID, Action, State uint32
					Window, DC                      uintptr
					Rect                            consentRect
					Data                            uintptr
				}{Type: 1, ItemID: uint32(i + 1), Action: 1, Window: menu, DC: dc, Rect: r}
				if ret, _, _ := user32.NewProc("SendMessageW").Call(owner, 0x002b, 0, uintptr(unsafe.Pointer(&draw))); ret != 1 {
					t.Fatalf("undrawn item %d", i)
				}
			}
			consentGDI.NewProc("GdiFlush").Call()
			data := unsafe.Slice((*byte)(pixels), int(width*height)*4)
			img := image.NewRGBA(image.Rect(0, 0, int(width), int(height)))
			for i := 0; i < len(data); i += 4 {
				img.Pix[i] = data[i+2]
				img.Pix[i+1] = data[i+1]
				img.Pix[i+2] = data[i]
				img.Pix[i+3] = 255
			}
			if img.RGBAAt(0, 0) != (color.RGBA{uint8(colors.surface), uint8(colors.surface >> 8), uint8(colors.surface >> 16), 255}) {
				t.Fatal("wrong background")
			}
			for i, b := range bounds {
				if tc.items[i].label == "" {
					continue
				}
				count := 0
				for y := b.Top; y < b.Bottom; y++ {
					for x := panel.px(42); x < b.Right-panel.px(40); x++ {
						c := img.RGBAAt(int(x), int(y))
						pixel := uint32(c.R) | uint32(c.G)<<8 | uint32(c.B)<<16
						if pixel != colors.surface && pixel != colors.selected {
							count++
						}
					}
				}
				if count < 12 {
					t.Fatalf("row %d has no painted text", i)
				}
			}
			if dest := os.Getenv("OFFGRID_TEST_MENU_BITMAPS"); dest != "" {
				if err := os.MkdirAll(dest, 0755); err != nil {
					t.Fatal(err)
				}
				out, err := os.Create(filepath.Join(dest, tc.name+".png"))
				if err != nil {
					t.Fatal(err)
				}
				err = png.Encode(out, img)
				closeErr := out.Close()
				if err != nil || closeErr != nil {
					t.Fatal(err, closeErr)
				}
			}
		})
	}
}
