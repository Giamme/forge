package main

import (
	"bytes"
	_ "embed"
	"image"
	"image/png"
	"syscall"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/w32"
)

// The numbers 1 to 9, and 9+, side by side, 96 pixels each, in the app's typeface and in the red that Windows has for this: what
// the button in the taskbar carries. There is no room on it for more.
//
//go:embed badges.png
var badges []byte

// marker puts them there. It is used on the main thread alone.
var marker *w32.ITaskbarList3

// badge says on the window's button in the taskbar how many things wait for the person, or takes the number off. It is called on
// the main thread.
func badge(win *application.WebviewWindow, waiting int) {
	window := handle(win)
	if window == 0 {
		return
	}
	if marker == nil {
		of, err := w32.NewTaskbarList3()
		if err != nil {
			return
		}
		marker = of
	}
	if waiting <= 0 {
		_ = marker.SetOverlayIcon(window, 0, nil)
		return
	}
	icon, err := w32.CreateSmallHIconFromImage(badgeOf(waiting, smallSize(window)))
	if err != nil {
		return
	}
	_ = marker.SetOverlayIcon(window, icon, utf16Of(waitingWords(waiting))) // it takes a copy
	w32.DestroyIcon(icon)
}

// badgeOf is the picture for a number, in size pixels.
func badgeOf(waiting, size int) []byte {
	all, err := png.Decode(bytes.NewReader(badges))
	if err != nil {
		panic("badges.png: " + err.Error()) // a test reads it too
	}
	one := all.Bounds().Dy()
	left := (min(waiting, 10) - 1) * one
	var out bytes.Buffer
	_ = png.Encode(&out, shrink(all, image.Rect(left, 0, left+one, one), size))
	return out.Bytes()
}

var loadImage = syscall.NewLazyDLL("user32.dll").NewProc("LoadImageW")

// smallIcon gives the window its icon for lists, in 16 pixels on a plain screen. Windows makes one of the large one otherwise,
// with a grey edge.
func smallIcon(win *application.WebviewWindow) {
	window := handle(win)
	if window == 0 {
		return
	}
	size := uintptr(smallSize(window))
	if icon, _, _ := loadImage.Call(w32.GetModuleHandle(""), iconID, w32.IMAGE_ICON, size, size, 0); icon != 0 {
		w32.SendMessage(window, w32.WM_SETICON, w32.ICON_SMALL, icon)
	}
}

// smallSize is how many pixels a small icon has on the screen that the window is on.
func smallSize(window w32.HWND) int {
	return max(16, w32.GetSystemMetricsForDpi(w32.SM_CXSMICON, w32.GetDpiForWindow(window)))
}

func handle(win *application.WebviewWindow) w32.HWND {
	if win == nil {
		return 0
	}
	return w32.HWND(win.NativeWindow())
}
