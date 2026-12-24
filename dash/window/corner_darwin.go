package main

import (
	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// rect is AppKit's NSRect: a place counted from the bottom left.
type rect struct{ X, Y, Width, Height float64 }

// systemCorner asks the window for the place of its three buttons, for the smoke run.
func systemCorner(win *application.WebviewWindow) *corner {
	var c corner
	application.InvokeSync(func() {
		window := objc.ID(uintptr(win.NativeWindow()))
		if window == 0 {
			return
		}
		height := objc.Send[rect](window, objc.RegisterName("frame")).Height
		for kind := range 3 { // close, minimise, zoom, as AppKit counts them
			button := window.Send(objc.RegisterName("standardWindowButton:"), kind)
			if button == 0 {
				continue
			}
			bounds := objc.Send[rect](button, objc.RegisterName("bounds"))
			place := objc.Send[rect](button, objc.RegisterName("convertRect:toView:"), bounds, objc.ID(0))
			c.Right = max(c.Right, place.X+place.Width)
			c.Bottom = max(c.Bottom, height-place.Y)
		}
	})
	return &c
}
