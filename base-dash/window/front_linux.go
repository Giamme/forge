package main

import (
	"sync"

	"github.com/ebitengine/purego"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// watchFront calls behind each time another window comes to the front, and when this one is back. GTK says of a window whether
// it is active; the events that Wails has for its focus do not come with GTK 4.
func watchFront(win *application.WebviewWindow, behind func(bool)) {
	var (
		active  func(window uintptr) int32
		connect func(object uintptr, signal string, call, data, free uintptr, flags int32) uint64
	)
	window := uintptr(win.NativeWindow())
	if window == 0 || !fromGTK(map[any]string{&active: "gtk_window_is_active", &connect: "g_signal_connect_data"}) {
		return
	}
	// Who asks last says last.
	var one sync.Mutex
	ask := func() {
		one.Lock()
		defer one.Unlock()
		in := false
		application.InvokeSync(func() { in = active(window) != 0 })
		behind(!in)
	}
	changed := purego.NewCallback(func(_, _, _ uintptr) uintptr { go ask(); return 0 })
	application.InvokeSync(func() { connect(window, "notify::is-active", changed, 0, 0, 0) })
	go ask()
}
