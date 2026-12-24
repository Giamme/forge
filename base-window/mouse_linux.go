package main

import (
	"github.com/ebitengine/purego"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// watchSideButtons calls press with the command of each side button of the mouse that is pressed: GTK counts them as 8 and 9.
// WebKit takes them for the left one, so the window has them first, and what is under the pointer hears nothing of them.
func watchSideButtons(win *application.WebviewWindow, press func(command string)) {
	gtk, err := purego.Dlopen("libgtk-4.so.1", purego.RTLD_NOW|purego.RTLD_GLOBAL)
	window := uintptr(win.NativeWindow())
	if err != nil || window == 0 {
		return
	}
	var (
		newClick  func() uintptr
		setButton func(gesture uintptr, button uint32)
		setPhase  func(controller uintptr, phase int32)
		setState  func(gesture uintptr, state int32) int32
		add       func(widget, controller uintptr)
		connect   func(object uintptr, signal string, call, data, free uintptr, flags int32) uint64
	)
	purego.RegisterLibFunc(&newClick, gtk, "gtk_gesture_click_new")
	purego.RegisterLibFunc(&setButton, gtk, "gtk_gesture_single_set_button")
	purego.RegisterLibFunc(&setPhase, gtk, "gtk_event_controller_set_propagation_phase")
	purego.RegisterLibFunc(&setState, gtk, "gtk_gesture_set_state")
	purego.RegisterLibFunc(&add, gtk, "gtk_widget_add_controller")
	purego.RegisterLibFunc(&connect, gtk, "g_signal_connect_data")
	const (
		capture = 1 // GTK_PHASE_CAPTURE: before what is in the window
		claimed = 1 // GTK_EVENT_SEQUENCE_CLAIMED: nobody else has it
	)
	application.InvokeSync(func() {
		for button, command := range map[uint32]string{8: backCommand, 9: forwardCommand} {
			click := newClick()
			setButton(click, button)
			setPhase(click, capture)
			// GTK hands over where it was pressed too, in registers that Go does not look at here.
			pressed := purego.NewCallback(func(gesture, _, _ uintptr) uintptr {
				setState(gesture, claimed)
				go press(command)
				return 0
			})
			connect(click, "pressed", pressed, 0, 0, 0)
			add(window, click)
		}
	})
}
