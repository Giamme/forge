//go:build !linux

package main

import (
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// watchFront calls behind each time another window comes to the front, and when this one is back. On a Mac this one stays the
// program's main window, and in front, beside the box about Forge. On Windows the page takes the keyboard from the window
// itself, so there its being active counts and not its having the focus.
func watchFront(win *application.WebviewWindow, behind func(bool)) {
	front, gone := []events.WindowEventType{events.Mac.WindowDidBecomeMain}, events.Mac.WindowDidResignMain
	if runtime.GOOS == "windows" {
		front, gone = []events.WindowEventType{events.Windows.WindowActive, events.Windows.WindowClickActive}, events.Windows.WindowInactive
	}
	for _, event := range front {
		win.OnWindowEvent(event, func(*application.WindowEvent) { behind(false) })
	}
	win.OnWindowEvent(gone, func(*application.WindowEvent) { behind(true) })
}
