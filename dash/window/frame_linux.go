package main

import (
	"context"

	"github.com/ebitengine/purego"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// frameClass marks the app's own window for its style: a dialog of GTK's keeps the look that it is made in.
const frameClass = "forge-window"

// frameStyle is the edge of the window: the corners, a thin line and the shadow that GNOME gives its own programs. None of it
// where the window fills the screen, or stands at a side of it. Without a compositor a window has no see-through edge, so
// there it ends as it is (solid-csd), and is resized by the page (edgeAt in dash/web/src/lib/desktop.ts).
const frameStyle = `
window.` + frameClass + `.csd {
  border-radius: 12px;
  outline: 1px solid rgba(255, 255, 255, 0.07);
  outline-offset: -1px;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.05), 0 2px 8px 2px rgba(0, 0, 0, 0.13), 0 3px 20px 10px rgba(0, 0, 0, 0.09),
    0 6px 32px 16px rgba(0, 0, 0, 0.04);
}
window.` + frameClass + `.csd:backdrop {
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.02), 0 1px 3px 3px rgba(0, 0, 0, 0.09), 0 2px 14px 5px rgba(0, 0, 0, 0.05),
    0 4px 28px 12px rgba(0, 0, 0, 0.03), 0 6px 32px 16px transparent;
}
window.` + frameClass + `.tiled, window.` + frameClass + `.tiled-top, window.` + frameClass + `.tiled-left,
window.` + frameClass + `.tiled-right, window.` + frameClass + `.tiled-bottom {
  border-radius: 0;
  outline: none;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.15), 0 0 0 20px transparent;
}
window.` + frameClass + `.maximized, window.` + frameClass + `.fullscreen {
  border-radius: 0;
  outline: none;
  box-shadow: none;
}
window.` + frameClass + `.solid-csd {
  padding: 0;
  border: none;
  border-radius: 0;
  box-shadow: none;
}`

// onDesktop is what the window takes on from a Linux desktop once Wails has an application, and before that has a window: it
// is started in between.
type onDesktop struct{ d *desktop }

func (d *desktop) takeOn() []application.Service {
	return []application.Service{application.NewService(&onDesktop{d})}
}

func (o *onDesktop) ServiceStartup(context.Context, application.ServiceOptions) error {
	o.d.drawFrame()
	o.d.followDark()
	return nil
}

// drawFrame has GTK draw the edge of the window and the strip beside it that resizes it. It does that for a window that brings
// a title bar of its own, and this one brings an empty one: the page's header is the title bar. The title bar has to be there
// before the window is shown, and Wails makes and shows it in one go, so this waits for the word of a new window.
func (d *desktop) drawFrame() {
	var (
		theApp   func() uintptr
		connect  func(object uintptr, signal string, call, data, free uintptr, flags int32) uint64
		newBox   func(orientation, spacing int32) uintptr
		visible  func(widget uintptr, visible int32)
		setBar   func(window, bar uintptr)
		overflow func(widget uintptr, how int32)
		addClass func(widget uintptr, class string)
		hasClass func(widget uintptr, class string) int32
		soon     func(priority int32, call, data, free uintptr) uint32
	)
	if !fromGTK(map[any]string{&theApp: "g_application_get_default", &connect: "g_signal_connect_data", &newBox: "gtk_box_new",
		&visible: "gtk_widget_set_visible", &setBar: "gtk_window_set_titlebar", &overflow: "gtk_widget_set_overflow",
		&addClass: "gtk_widget_add_css_class", &hasClass: "gtk_widget_has_css_class", &soon: "g_idle_add_full"}) {
		return
	}
	const (
		hidden = 1    // GTK_OVERFLOW_HIDDEN: the page ends where the corner does
		first  = -100 // G_PRIORITY_HIGH: before anything is drawn
	)
	centre := purego.NewCallback(func(uintptr) uintptr { d.centre(); return 0 })
	added := purego.NewCallback(func(_, window, _ uintptr) uintptr {
		bar := newBox(0, 0)
		visible(bar, 0)
		setBar(window, bar)
		addClass(window, frameClass)
		if hasClass(window, "csd") != 0 {
			overflow(window, hidden)
			d.framed.Store(true)
			soon(first, centre, 0, 0)
		}
		return 0
	})
	if app := theApp(); app != 0 {
		connect(app, "window-added", added, 0, 0, 0)
	}
}

// centre puts the window in the middle of the screen, once Wails has shown it. Wails does so too, but with the shadow, which is
// part of the window for the system. Only X11 lets a program say where its window stands. To be called from the main thread.
func (d *desktop) centre() {
	var place func(window uintptr, left, top *float64)
	window := uintptr(d.win.NativeWindow())
	if window == 0 || !fromGTK(map[any]string{&place: "gtk_native_get_surface_transform"}) || d.win.IsMaximised() {
		return
	}
	screen, err := d.win.GetScreen()
	if err != nil {
		return
	}
	var left, top float64
	place(window, &left, &top)
	width, height := d.win.Size()
	area := screen.WorkArea
	d.win.SetPosition(area.X+(area.Width-width)/2-int(left), area.Y+(area.Height-height)/2-int(top))
}
