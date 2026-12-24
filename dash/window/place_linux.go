package main

import (
	"unsafe"

	"github.com/ebitengine/purego"
)

// onX11 are the calls that say and set where a window stands. Only X11 has them: with Wayland a program is not told where its
// window is, and the desktop alone places it.
type onX11 struct {
	display  func() uintptr
	itsType  func() uintptr
	isA      func(object, kind uintptr) int32
	monitors func(display uintptr) uintptr
	count    func(list uintptr) uint32
	item     func(list uintptr, at uint32) uintptr
	first    func(display uintptr) uintptr
	whole    func(monitor uintptr, area unsafe.Pointer)
	free     func(monitor uintptr, area unsafe.Pointer)
	unref    func(object uintptr)
	surface  func(window uintptr) uintptr
	scale    func(surface uintptr) int32
	shadow   func(window uintptr, left, top *float64)
}

// x11 are those calls, or nothing on a desktop of another kind. To be called from the main thread, as all of them.
func x11() *onX11 {
	gtk, err := purego.Dlopen("libgtk-4.so.1", purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil {
		return nil
	}
	if _, err := purego.Dlsym(gtk, "gdk_x11_monitor_get_workarea"); err != nil {
		return nil // a GTK that was built without X11
	}
	var x onX11
	if !fromGTK(map[any]string{&x.display: "gdk_display_get_default", &x.itsType: "gdk_x11_display_get_type",
		&x.isA: "g_type_check_instance_is_a", &x.monitors: "gdk_display_get_monitors", &x.count: "g_list_model_get_n_items",
		&x.item: "g_list_model_get_item", &x.first: "gdk_x11_display_get_primary_monitor", &x.whole: "gdk_monitor_get_geometry",
		&x.free: "gdk_x11_monitor_get_workarea", &x.unref: "g_object_unref", &x.surface: "gtk_native_get_surface",
		&x.scale: "gdk_surface_get_scale_factor", &x.shadow: "gtk_native_get_surface_transform"}) {
		return nil
	}
	if display := x.display(); display == 0 || x.isA(display, x.itsType()) == 0 {
		return nil
	}
	return &x
}

// screens are the computer's, the first one first; none where the desktop places the window.
func (d *desktop) screens() []screen {
	var first, others []screen
	d.onMain(func() {
		x := x11()
		if x == nil {
			return
		}
		display := x.display()
		list, main := x.monitors(display), x.first(display)
		for i := range x.count(list) {
			one := x.item(list, i)
			var whole, free [4]int32
			x.whole(one, unsafe.Pointer(&whole))
			x.free(one, unsafe.Pointer(&free))
			s := screen{areaOf(whole), areaOf(free)}
			if one == main {
				first = append(first, s)
			} else {
				others = append(others, s)
			}
			x.unref(one)
		}
	})
	return append(first, others...)
}

// areaOf is a GdkRectangle.
func areaOf(r [4]int32) area { return area{int(r[0]), int(r[1]), int(r[2]), int(r[3])} }

// edge is how far the page is from the edge of what X11 takes for the window, which has the shadow in it, and how many of the
// screen's own dots make a point.
func (d *desktop) edge(x *onX11) (left, top, scale int) {
	window := uintptr(d.win.NativeWindow())
	if window == 0 {
		return 0, 0, 0
	}
	surface := x.surface(window)
	if surface == 0 {
		return 0, 0, 0
	}
	var fromLeft, fromTop float64
	x.shadow(window, &fromLeft, &fromTop)
	return int(fromLeft), int(fromTop), int(x.scale(surface))
}

// corner is the upper left corner of what a person sees of the window.
func (d *desktop) corner() (x, y int, ok bool) {
	d.onMain(func() {
		on := x11()
		if on == nil {
			return
		}
		left, top, scale := d.edge(on)
		if scale == 0 {
			return
		}
		dotX, dotY := d.win.Position()
		x, y, ok = dotX/scale+left, dotY/scale+top, true
	})
	return x, y, ok
}

// putInPlace puts the window where it opens. Wails has shown it, the shadow taken for a part of it, and nothing is painted yet.
// To be called from the main thread.
func (d *desktop) putInPlace() {
	x := x11()
	if x == nil || d.opens == (area{}) {
		return
	}
	if left, top, scale := d.edge(x); scale > 0 {
		d.win.SetPosition((d.opens.X-left)*scale, (d.opens.Y-top)*scale)
	}
	if d.grows.Swap(false) {
		d.win.Maximise()
	}
}
