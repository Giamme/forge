package main

import (
	"github.com/ebitengine/purego"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// The buttons of a mouse, as GTK counts them. Of the last two WebKit knows nothing: it takes them for the left one.
const (
	leftButton  = 1
	rightButton = 3
)

var sideButtons = map[uint32]string{8: backCommand, 9: forwardCommand}

// edges are the window's, by the names that the page has for them (eventResize), as GDK counts them.
var edges = map[string]int32{"nw": 0, "n": 1, "ne": 2, "w": 3, "e": 4, "sw": 5, "s": 6, "se": 7}

// takeMouse looks at each press of the mouse before the page has it. The side buttons go back and forward, as in a browser, and
// what is under the pointer hears nothing of them. The other presses are for the page, which says what one was for: a drag
// of its header, a pull at an edge, the menu of the title bar. The desktop then does it by itself, from the press on, so the
// press is kept until then. Two fingers that pinch on a touchpad come by here too (takePinch).
//
// Wails has words for a drag and for an edge, and keeps a press by a gesture of GTK's. That one waits for the button to come up,
// which the desktop kept to itself for the drag before: it took the place of that press, and the window jumped.
func (d *desktop) takeMouse() {
	var (
		newWatch func() uintptr
		setPhase func(controller uintptr, phase int32)
		add      func(widget, controller uintptr)
		connect  func(object uintptr, signal string, call, data, free uintptr, flags int32) uint64
		kindOf   func(event uintptr) int32
		buttonOf func(event uintptr) uint32
		placeOf  func(event uintptr, x, y *float64) int32
		timeOf   func(event uintptr) uint32
		deviceOf func(event uintptr) uintptr
		keep     func(event uintptr) uintptr
		drop     func(event uintptr)
		surface  func(window uintptr) uintptr
		move     func(surface, device uintptr, button int32, x, y float64, at uint32)
		resize   func(surface uintptr, edge int32, device uintptr, button int32, x, y float64, at uint32)
		showMenu func(surface, press uintptr) int32
	)
	window := uintptr(d.win.NativeWindow())
	if window == 0 || !fromGTK(map[any]string{&newWatch: "gtk_event_controller_legacy_new",
		&setPhase: "gtk_event_controller_set_propagation_phase", &add: "gtk_widget_add_controller", &connect: "g_signal_connect_data",
		&kindOf: "gdk_event_get_event_type", &buttonOf: "gdk_button_event_get_button", &placeOf: "gdk_event_get_position",
		&timeOf: "gdk_event_get_time", &deviceOf: "gdk_event_get_device", &keep: "gdk_event_ref", &drop: "gdk_event_unref",
		&surface: "gtk_native_get_surface", &move: "gdk_toplevel_begin_move", &resize: "gdk_toplevel_begin_resize",
		&showMenu: "gdk_toplevel_show_window_menu"}) {
		return
	}
	const (
		pressed  = 2 // GDK_BUTTON_PRESS
		released = 3 // GDK_BUTTON_RELEASE
		capture  = 1 // GTK_PHASE_CAPTURE: before what is in the window
		theRest  = 0 // nobody has taken the event
		taken    = 1
	)
	d.keepSize()
	isPinch := d.takePinch(window)
	kept := map[uint32]uintptr{} // the press of each button that the page may speak of, on the main thread alone
	forget := func(button uint32) {
		if kept[button] != 0 {
			drop(kept[button])
			delete(kept, button)
		}
	}
	look := purego.NewCallback(func(_, event, _ uintptr) uintptr {
		kind := kindOf(event)
		if isPinch(event, kind) {
			return taken
		}
		if kind != pressed && kind != released {
			return theRest
		}
		button := buttonOf(event)
		if command, side := sideButtons[button]; side {
			if kind == pressed {
				go d.command([]byte(command))
			}
			return taken
		}
		switch {
		case kind == pressed && (button == leftButton || button == rightButton):
			forget(button)
			kept[button] = keep(event)
		case button == leftButton:
			forget(button) // a drag that begins now would hang on the pointer with no button held
		}
		return theRest
	})
	application.InvokeSync(func() {
		watch := newWatch()
		setPhase(watch, capture)
		connect(watch, "event", look, 0, 0, 0)
		add(window, watch)
	})

	// from has the desktop do something from the press of button on, once.
	from := func(button uint32, do func(surface, press uintptr)) func(*application.CustomEvent) {
		return func(*application.CustomEvent) {
			application.InvokeSync(func() {
				if press := kept[button]; press != 0 {
					do(surface(window), press)
				}
				forget(button)
			})
		}
	}
	d.app.Event.On(eventMove, from(leftButton, func(surface, press uintptr) {
		var x, y float64
		placeOf(press, &x, &y)
		move(surface, deviceOf(press), leftButton, x, y, timeOf(press))
	}))
	for name, edge := range edges {
		d.app.Event.On(eventResize+name, from(leftButton, func(surface, press uintptr) {
			var x, y float64
			placeOf(press, &x, &y)
			resize(surface, edge, deviceOf(press), leftButton, x, y, timeOf(press))
		}))
	}
	d.app.Event.On(eventMenu, from(rightButton, func(surface, press uintptr) { showMenu(surface, press) }))
}
