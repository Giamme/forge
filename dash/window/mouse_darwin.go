package main

import (
	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// watchSideButtons calls press with the command of each side button of the mouse that is pressed in the window: AppKit counts
// them as 3 and 4. WebKit takes them for the middle one, so the window has them first, and the page hears nothing of them.
func watchSideButtons(win *application.WebviewWindow, press func(command string)) {
	const (
		down     = 25 // NSEventTypeOtherMouseDown
		downOrUp = 1<<down | 1<<(down+1)
	)
	window := objc.ID(uintptr(win.NativeWindow()))
	commands := map[int]string{3: backCommand, 4: forwardCommand}
	first := objc.NewBlock(func(_ objc.Block, event objc.ID) objc.ID {
		command, ours := commands[objc.Send[int](event, objc.RegisterName("buttonNumber"))]
		if !ours || send(event, "window") != window {
			return event
		}
		if objc.Send[uint](event, objc.RegisterName("type")) == down {
			go press(command)
		}
		return 0
	})
	application.InvokeSync(func() {
		send(class("NSEvent"), "addLocalMonitorForEventsMatchingMask:handler:", uint64(downOrUp), first)
	})
}
