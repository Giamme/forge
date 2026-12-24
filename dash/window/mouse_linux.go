package main

import (
	"github.com/ebitengine/purego"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// onPress calls do on the main thread, with GTK's gesture, each time that this button of the mouse is pressed in the window:
// before what is in the window has it.
func onPress(win *application.WebviewWindow, button uint32, do func(gesture uintptr)) {
	var (
		newClick  func() uintptr
		setButton func(gesture uintptr, button uint32)
		setPhase  func(controller uintptr, phase int32)
		add       func(widget, controller uintptr)
		connect   func(object uintptr, signal string, call, data, free uintptr, flags int32) uint64
	)
	window := uintptr(win.NativeWindow())
	if window == 0 || !fromGTK(map[any]string{&newClick: "gtk_gesture_click_new", &setButton: "gtk_gesture_single_set_button",
		&setPhase: "gtk_event_controller_set_propagation_phase", &add: "gtk_widget_add_controller", &connect: "g_signal_connect_data"}) {
		return
	}
	const capture = 1 // GTK_PHASE_CAPTURE: before what is in the window
	application.InvokeSync(func() {
		click := newClick()
		setButton(click, button)
		setPhase(click, capture)
		// GTK hands over where it was pressed too, in registers that Go does not look at here.
		pressed := purego.NewCallback(func(gesture, _, _ uintptr) uintptr { do(gesture); return 0 })
		connect(click, "pressed", pressed, 0, 0, 0)
		add(window, click)
	})
}

// watchSideButtons calls press with the command of each side button of the mouse that is pressed: GTK counts them as 8 and 9.
// WebKit takes them for the left one, so the window has them first, and what is under the pointer hears nothing of them.
func watchSideButtons(win *application.WebviewWindow, press func(command string)) {
	var setState func(gesture uintptr, state int32) int32
	if !fromGTK(map[any]string{&setState: "gtk_gesture_set_state"}) {
		return
	}
	const claimed = 1 // GTK_EVENT_SEQUENCE_CLAIMED: nobody else has it
	for button, command := range map[uint32]string{8: backCommand, 9: forwardCommand} {
		onPress(win, button, func(gesture uintptr) {
			setState(gesture, claimed)
			go press(command)
		})
	}
}

// titleMenu answers what has the system show its menu of the window (Minimise, Always on Top, Close), as it does for the right
// button on a title bar of its own. It takes a press of the mouse for that, so the last one is kept until the page has said
// that it was on ours.
func titleMenu(win *application.WebviewWindow) func() {
	var (
		pressOf func(gesture uintptr) uintptr
		keep    func(press uintptr) uintptr
		drop    func(press uintptr)
		surface func(window uintptr) uintptr
		show    func(surface, press uintptr) int32
	)
	if !fromGTK(map[any]string{&pressOf: "gtk_event_controller_get_current_event", &keep: "gdk_event_ref", &drop: "gdk_event_unref",
		&surface: "gtk_native_get_surface", &show: "gdk_toplevel_show_window_menu"}) {
		return func() {}
	}
	var last uintptr // on the main thread alone
	forget := func() {
		if last != 0 {
			drop(last)
		}
		last = 0
	}
	onPress(win, 3, func(gesture uintptr) {
		forget()
		if press := pressOf(gesture); press != 0 {
			last = keep(press)
		}
	})
	return func() {
		application.InvokeSync(func() {
			if window := uintptr(win.NativeWindow()); window != 0 && last != 0 {
				show(surface(window), last)
			}
			forget()
		})
	}
}
