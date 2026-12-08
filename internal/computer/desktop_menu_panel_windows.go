//go:build windows && amd64

package computer

import (
	"math"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// The window manager still owns navigation, dismissal, accessibility and the
// selected command. Only measurement and painting are customized.
type menuColors struct{ surface, selected, text, muted, line, selectedText uint32 }

// Win32 colors are COLORREF (BGR), whereas the desktop catalog uses CSS hex.
func menuPalette(value string) (menuColors, bool) {
	values := strings.Split(value, ",")
	if len(values) != 5 {
		return menuColors{}, false
	}
	var colors [5]uint32
	for i, v := range values {
		if len(v) != 7 || v[0] != '#' {
			return menuColors{}, false
		}
		n, err := strconv.ParseUint(v[1:], 16, 24)
		if err != nil {
			return menuColors{}, false
		}
		colors[i] = uint32(n>>16 | n&0xff00 | (n&0xff)<<16)
	}
	return menuColors{colors[0], colors[1], colors[2], colors[3], colors[4], colors[2]}, true
}

func desktopMenuPalette() menuColors {
	var contrast struct {
		Size, Flags uint32
		Scheme      uintptr
	}
	contrast.Size = uint32(unsafe.Sizeof(contrast))
	user32.NewProc("SystemParametersInfoW").Call(0x0042, uintptr(contrast.Size), uintptr(unsafe.Pointer(&contrast)), 0) // SPI_GETHIGHCONTRAST
	if contrast.Flags&1 == 0 {
		if colors, ok := menuPalette(os.Getenv("OFFGRID_MENU_PALETTE")); ok {
			return colors
		}
	}
	sysColor := func(n uintptr) uint32 { v, _, _ := user32.NewProc("GetSysColor").Call(n); return uint32(v) }
	return menuColors{sysColor(4), sysColor(13), sysColor(7), sysColor(7), sysColor(7), sysColor(14)}
}

type menuRow struct {
	desktopMenuItem
	height, titleHeight, helpHeight int32
}
type desktopMenuPanel struct {
	rows                                      []menuRow
	scale                                     float64
	width, maxHeight                          int32
	rtl                                       bool
	colors                                    menuColors
	titleFont, bodyFont, background, previous uintptr
	memory                                    runtime.Pinner
}

func newDesktopMenuPanel(items []desktopMenuItem, rtl bool, dpi int32, colors menuColors, anchored bool) (*desktopMenuPanel, error) {
	zoom, err := strconv.ParseFloat(os.Getenv("OFFGRID_MENU_ZOOM"), 64)
	if err != nil || math.IsNaN(zoom) || zoom < 0.25 || zoom > 5 {
		zoom = 1
	}
	p := &desktopMenuPanel{rtl: rtl, scale: zoom * float64(max(96, dpi)) / 96, colors: colors}
	width := 344
	if anchored {
		if w, err := strconv.Atoi(os.Getenv("OFFGRID_MENU_WIDTH")); err == nil {
			width = min(344, max(96, w))
		}
		if h, err := strconv.Atoi(os.Getenv("OFFGRID_MENU_HEIGHT")); err == nil && h > 0 {
			p.maxHeight = p.px(int32(min(h, 10000)))
		}
	}
	p.width = p.px(int32(width))
	font := func(face string, size int32, weight int) uintptr {
		f, _, _ := consentGDI.NewProc("CreateFontW").Call(uintptr(-p.px(size)), 0, 0, 0, uintptr(weight), 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(consentText(face))))
		return f
	}
	p.titleFont, p.bodyFont = font("Segoe UI Semibold", 14, 600), font("Segoe UI", 13, 400)
	p.background, _, _ = consentGDI.NewProc("CreateSolidBrush").Call(uintptr(colors.surface))
	dc, _, _ := consentGDI.NewProc("CreateCompatibleDC").Call(0)
	if dc == 0 || p.titleFont == 0 || p.bodyFont == 0 || p.background == 0 {
		if dc != 0 {
			consentGDI.NewProc("DeleteDC").Call(dc)
		}
		p.close()
		return nil, ErrControlScope
	}
	defer consentGDI.NewProc("DeleteDC").Call(dc)
	for _, item := range items {
		row := menuRow{desktopMenuItem: item}
		if item.label == "" {
			row.height = p.px(9)
		} else {
			r := p.textBounds(consentRect{Right: p.width}, item)
			face := p.titleFont
			if item.choice == "" {
				face = p.bodyFont
			}
			row.titleHeight = p.text(dc, item.label, r, face, 0, true)
			if item.help != "" {
				row.helpHeight = p.text(dc, item.help, r, p.bodyFont, 0, true)
			}
			if row.titleHeight == 0 || item.help != "" && row.helpHeight == 0 {
				p.close()
				return nil, ErrControlScope
			}
			row.height = max(p.px(32), row.titleHeight+p.px(14))
			if row.helpHeight > 0 {
				row.height = row.titleHeight + row.helpHeight + p.px(18)
			}
		}
		p.rows = append(p.rows, row)
	}
	return p, nil
}

func (p *desktopMenuPanel) px(v int32) int32 { return int32(math.Round(float64(v) * p.scale)) }
func (p *desktopMenuPanel) close() {
	p.memory.Unpin()
	for _, h := range []uintptr{p.titleFont, p.bodyFont, p.background} {
		if h != 0 {
			consentGDI.NewProc("DeleteObject").Call(h)
		}
	}
}
func (p *desktopMenuPanel) textBounds(r consentRect, item desktopMenuItem) consentRect {
	leading, trailing := int32(43), int32(16)
	if item.choice == "" {
		leading = 16
	}
	if item.checked || item.choice == "settings" {
		trailing = 40
	}
	if p.rtl {
		leading, trailing = trailing, leading
	}
	r.Left += p.px(leading)
	r.Right = max(r.Left+1, r.Right-p.px(trailing))
	return r
}
func (p *desktopMenuPanel) text(dc uintptr, label string, r consentRect, font uintptr, color uint32, measure bool) int32 {
	flags := uintptr(0x0810) // DT_NOPREFIX | DT_WORDBREAK
	if p.rtl {
		flags |= 0x0002 | 0x00020000
	} // DT_RIGHT | DT_RTLREADING
	if measure {
		flags |= 0x0400
	}
	old, _, _ := consentGDI.NewProc("SelectObject").Call(dc, font)
	defer consentGDI.NewProc("SelectObject").Call(dc, old)
	consentGDI.NewProc("SetTextColor").Call(dc, uintptr(color))
	n, _, _ := user32.NewProc("DrawTextW").Call(dc, uintptr(unsafe.Pointer(consentText(label))), ^uintptr(0), uintptr(unsafe.Pointer(&r)), flags)
	return int32(n)
}

// Win32 requires MSAAMENUINFO at the start of dwItemData for an owner-drawn
// row's accessible name. Windows reads both addresses for the life of HMENU.
type menuAccessibleName struct {
	Signature, Length uint32
	Text              *uint16
}
type winMenuItemInfo struct {
	Size, Mask, Type, State, ID       uint32
	SubMenu, Checked, Unchecked, Data uintptr
	Text                              *uint16
	Length                            uint32
	Bitmap                            uintptr
}

func (p *desktopMenuPanel) populate(handle uintptr) bool {
	var info struct {
		Size, Mask, Style, MaxHeight uint32
		Background                   uintptr
		HelpID                       uint32
		Data                         uintptr
	}
	info.Size = uint32(unsafe.Sizeof(info))
	info.Mask = 0x02 | 0x10
	info.Style = 0x80000000 // MIM_BACKGROUND, MIM_STYLE, MNS_NOCHECK
	info.Background = p.background
	if p.maxHeight > 0 {
		info.Mask |= 0x01
		info.MaxHeight = uint32(p.maxHeight)
	}
	if ok, _, _ := user32.NewProc("SetMenuInfo").Call(handle, uintptr(unsafe.Pointer(&info))); ok == 0 {
		return false
	}
	for i, row := range p.rows {
		item := winMenuItemInfo{Mask: 0x0100 | 0x02 | 0x01 | 0x20, Type: 0x0100, ID: uint32(i + 1)} // MIIM_FTYPE/ID/STATE/DATA, MFT_OWNERDRAW
		if row.choice == "" {
			item.State = 3
		} // MFS_DISABLED
		if row.checked {
			item.State |= 8
		}
		if row.label == "" {
			item.Type |= 0x0800
		}
		label := strings.TrimSpace(row.label + " " + row.help)
		name := windows.StringToUTF16(label)
		accessible := &menuAccessibleName{0xAA0DF00D, uint32(len(name) - 1), &name[0]}
		p.memory.Pin(&name[0])
		p.memory.Pin(accessible)
		item.Data = uintptr(unsafe.Pointer(accessible))
		item.Size = uint32(unsafe.Sizeof(item))
		if ok, _, _ := user32.NewProc("InsertMenuItemW").Call(handle, uintptr(i), 1, uintptr(unsafe.Pointer(&item))); ok == 0 {
			return false
		}
	}
	return true
}

var desktopMenuOwners sync.Map
var desktopMenuProc = syscall.NewCallback(func(hwnd uintptr, msg uint32, wparam, lparam uintptr) uintptr {
	value, ok := desktopMenuOwners.Load(hwnd)
	if !ok {
		v, _, _ := user32.NewProc("DefWindowProcW").Call(hwnd, uintptr(msg), wparam, lparam)
		return v
	}
	p := value.(*desktopMenuPanel)
	switch msg {
	case 0x002c: // WM_MEASUREITEM, ODT_MENU
		item := (*struct {
			Type, ID, ItemID, Width, Height uint32
			Data                            uintptr
		})(unsafe.Pointer(lparam))
		if item.Type == 1 && item.ItemID >= 1 && int(item.ItemID) <= len(p.rows) {
			item.Width = uint32(p.width)
			item.Height = uint32(p.rows[item.ItemID-1].height)
			return 1
		}
	case 0x002b: // WM_DRAWITEM
		item := (*struct {
			Type, ID, ItemID, Action, State uint32
			Window, DC                      uintptr
			Rect                            consentRect
			Data                            uintptr
		})(unsafe.Pointer(lparam))
		if item.Type == 1 && item.ItemID >= 1 && int(item.ItemID) <= len(p.rows) {
			p.paint(item.DC, item.Rect, p.rows[item.ItemID-1], item.State&1 != 0)
			return 1
		}
	}
	v, _, _ := user32.NewProc("CallWindowProcW").Call(p.previous, hwnd, uintptr(msg), wparam, lparam)
	return v
})

func (p *desktopMenuPanel) install(owner, handle uintptr) bool {
	if !p.populate(handle) {
		return false
	}
	p.previous, _, _ = user32.NewProc("SetWindowLongPtrW").Call(owner, ^uintptr(3), desktopMenuProc)
	if p.previous == 0 {
		return false
	}
	desktopMenuOwners.Store(owner, p)
	return true
}
func (p *desktopMenuPanel) detach(owner uintptr) {
	user32.NewProc("SetWindowLongPtrW").Call(owner, ^uintptr(3), p.previous)
	desktopMenuOwners.Delete(owner)
}

func (p *desktopMenuPanel) paint(dc uintptr, r consentRect, row menuRow, hot bool) {
	saved, _, _ := consentGDI.NewProc("SaveDC").Call(dc)
	defer consentGDI.NewProc("RestoreDC").Call(dc, saved)
	user32.NewProc("FillRect").Call(dc, uintptr(unsafe.Pointer(&r)), p.background)
	consentGDI.NewProc("SetBkMode").Call(dc, 1)
	brush, _, _ := consentGDI.NewProc("GetStockObject").Call(18) // DC_BRUSH
	pen, _, _ := consentGDI.NewProc("GetStockObject").Call(19)   // DC_PEN
	consentGDI.NewProc("SelectObject").Call(dc, brush)
	consentGDI.NewProc("SelectObject").Call(dc, pen)
	fg, muted := p.colors.text, p.colors.muted
	cy := (r.Top + r.Bottom) / 2
	if row.label == "" {
		consentGDI.NewProc("SetDCPenColor").Call(dc, uintptr(p.colors.line))
		consentGDI.NewProc("MoveToEx").Call(dc, uintptr(r.Left+p.px(8)), uintptr(cy), 0)
		consentGDI.NewProc("LineTo").Call(dc, uintptr(r.Right-p.px(8)), uintptr(cy))
		return
	}
	if row.checked || hot {
		fill := p.colors.selected
		consentGDI.NewProc("SetDCBrushColor").Call(dc, uintptr(fill))
		consentGDI.NewProc("SetDCPenColor").Call(dc, uintptr(fill))
		consentGDI.NewProc("RoundRect").Call(dc, uintptr(r.Left+p.px(6)), uintptr(r.Top+p.px(1)), uintptr(r.Right-p.px(6)), uintptr(r.Bottom-p.px(1)), uintptr(p.px(14)), uintptr(p.px(14)))
		fg = p.colors.selectedText
		if fg != p.colors.text {
			muted = fg
		}
	}
	content := p.textBounds(r, row.desktopMenuItem)
	bodyHeight := row.titleHeight
	if row.helpHeight > 0 {
		bodyHeight += p.px(2) + row.helpHeight
	}
	content.Top = cy - bodyHeight/2
	font := p.titleFont
	if row.choice == "" {
		font = p.bodyFont
		fg = muted
	}
	if row.choice == "settings" {
		fg = muted
	}
	p.text(dc, row.label, content, font, fg, false)
	if row.helpHeight > 0 {
		content.Top += row.titleHeight + p.px(2)
		p.text(dc, row.help, content, p.bodyFont, muted, false)
	}
	left, right := r.Left+p.px(15), r.Right-p.px(31)
	if p.rtl {
		left, right = right, left
	}
	p.icon(dc, row.choice, left, cy-p.px(8), muted)
	if row.checked {
		p.icon(dc, "check", right, cy-p.px(8), fg)
	}
	if row.choice == "settings" {
		p.icon(dc, "next", right, cy-p.px(8), muted)
	}
}

// Small single-stroke symbols use the same silhouettes as the composer. Using
// geometry keeps their dimensions stable with Windows font substitutions.
func (p *desktopMenuPanel) icon(dc uintptr, name string, x, y int32, color uint32) {
	type xy struct{ x, y int32 }
	var lines [][]xy
	switch name {
	case "ask_every_time":
		lines = [][]xy{{{3, 8}, {3, 5}, {4, 5}, {5, 9}, {5, 3}, {6, 3}, {7, 8}, {7, 1}, {8, 1}, {9, 8}, {9, 3}, {10, 3}, {11, 9}, {12, 6}, {13, 7}, {12, 12}, {10, 14}, {6, 14}, {3, 11}, {1, 8}, {2, 7}, {4, 9}}}
	case "scoped_changes", "task":
		lines = [][]xy{{{8, 1}, {14, 4}, {14, 8}, {12, 12}, {8, 15}, {4, 12}, {2, 8}, {2, 4}, {8, 1}}, {{5, 8}, {7, 10}, {11, 6}}}
	case "full_task", "session":
		lines = [][]xy{{{2, 3}, {14, 3}, {14, 12}, {2, 12}, {2, 3}}, {{4, 6}, {11, 6}}, {{2, 10}, {6, 10}}}
	case "settings":
		lines = [][]xy{{{1, 5}, {5, 5}}, {{5, 3}, {9, 3}, {9, 7}, {5, 7}, {5, 3}}, {{9, 5}, {15, 5}}, {{1, 11}, {8, 11}}, {{8, 9}, {12, 9}, {12, 13}, {8, 13}, {8, 9}}, {{12, 11}, {15, 11}}}
	case "check":
		lines = [][]xy{{{2, 8}, {6, 12}, {14, 4}}}
	case "next":
		lines = [][]xy{{{6, 3}, {11, 8}, {6, 13}}}
	case "dismissed":
		lines = [][]xy{{{4, 4}, {12, 12}}, {{12, 4}, {4, 12}}}
	default:
		return
	}
	pen, _, _ := consentGDI.NewProc("CreatePen").Call(0, uintptr(max(1, p.px(1))), uintptr(color))
	old, _, _ := consentGDI.NewProc("SelectObject").Call(dc, pen)
	for _, line := range lines {
		points := make([]desktopMenuPoint, len(line))
		for i, a := range line {
			if p.rtl && name == "next" {
				a.x = 16 - a.x
			}
			points[i] = desktopMenuPoint{x + p.px(a.x), y + p.px(a.y)}
		}
		consentGDI.NewProc("Polyline").Call(dc, uintptr(unsafe.Pointer(&points[0])), uintptr(len(points)))
	}
	consentGDI.NewProc("SelectObject").Call(dc, old)
	consentGDI.NewProc("DeleteObject").Call(pen)
}
