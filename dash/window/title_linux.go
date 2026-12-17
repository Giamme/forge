package main

import (
	"github.com/ebitengine/purego"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// nameWindow gives the window its title for the system's window lists (a task bar, the overview):
// Wails leaves a window with no frame untitled on Linux. GTK is loaded already, as Wails loads it.
func nameWindow(win *application.WebviewWindow, title string) {
	gtk, err := purego.Dlopen("libgtk-4.so.1", purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil {
		return
	}
	var setTitle func(window uintptr, title string)
	purego.RegisterLibFunc(&setTitle, gtk, "gtk_window_set_title")
	application.InvokeSync(func() {
		if window := win.NativeWindow(); window != nil {
			setTitle(uintptr(window), title)
		}
	})
}
