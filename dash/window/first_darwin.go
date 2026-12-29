package main

import (
	"time"

	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// showSelf says that the window is shown by showFirst, and not by Wails. That one waits until WebKit has started its three
// programs and loaded a page, and shows the window again with each page that comes: also a window that the person had closed,
// when its page ended in the meantime and was loaded again.
const showSelf = true

// showFirst shows the window as soon as there is one, in the colour of its page.
func (d *desktop) showFirst() {
	for d.win.NativeWindow() == nil {
		time.Sleep(5 * time.Millisecond) // Wails has no word for it
	}
	application.InvokeSync(func() {
		// WebKit's view is white until its page is drawn. Without a ground of its own the window's is seen, in the page's colour.
		ground := objc.RegisterName("_setDrawsBackground:")
		views := send(send(objc.ID(uintptr(d.win.NativeWindow())), "contentView"), "subviews")
		for i := range objc.Send[int](views, objc.RegisterName("count")) {
			if view := send(views, "objectAtIndex:", i); objc.Send[bool](view, objc.RegisterName("respondsToSelector:"), ground) {
				view.Send(ground, false)
			}
		}
	})
	if d.grows.Swap(false) {
		d.win.Maximise() // it is at its place by now, and not shown yet
	}
	d.win.Show()
	if d.fills.Swap(false) {
		d.win.Fullscreen()
	}
}
