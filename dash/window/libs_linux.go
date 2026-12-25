package main

import (
	"errors"
	"os"

	"github.com/ebitengine/purego"
)

// errLibraries is the window's answer on a Linux without the webview it shows the app in. Wails would
// say it too, in a banner that asks for a bug report.
var errLibraries = errors.New("the window needs GTK 4 and WebKitGTK 6.0 " +
	"(Debian, Ubuntu: sudo apt install libgtk-4-1 libwebkitgtk-6.0-4; Fedora: sudo dnf install gtk4 webkitgtk6.0; " +
	"Arch: sudo pacman -S gtk4 webkitgtk-6.0)")

var errDisplay = errors.New("there is no display to show the window on (neither DISPLAY nor WAYLAND_DISPLAY is set)")

// errRefused is for a display that is another person's, as under sudo, or that is gone, as in a terminal from before. Wails
// goes on without one until GTK falls over it.
var errRefused = errors.New("the display does not answer, or does not let this program in")

// canShow says why the window cannot open here, before Wails tries: no display, one that it cannot use, or no GTK 4 and
// WebKitGTK 6.0 (Wails loads them when it starts; a library loaded twice is the same library).
func canShow() error {
	if os.Getenv("DISPLAY") == "" && os.Getenv("WAYLAND_DISPLAY") == "" {
		return errDisplay
	}
	for _, names := range [][]string{
		{"libgtk-4.so.1", "libgtk-4.so"},
		{"libwebkitgtk-6.0.so.4", "libwebkitgtk-6.0.so"},
	} {
		if !loads(names) {
			return errLibraries
		}
	}
	var start func() int32
	if fromGTK(map[any]string{&start: "gtk_init_check"}) && start() == 0 {
		return errRefused
	}
	return nil
}

func loads(names []string) bool {
	for _, name := range names {
		if handle, err := purego.Dlopen(name, purego.RTLD_NOW|purego.RTLD_GLOBAL); err == nil && handle != 0 {
			return true
		}
	}
	return false
}

// fromGTK points each of calls at the function of GTK's that has this name, and says whether GTK is there. Wails has it loaded
// already, as it has WebKitGTK (fromWebKit).
func fromGTK(calls map[any]string) bool { return fromLibrary("libgtk-4.so.1", calls) }

func fromWebKit(calls map[any]string) bool { return fromLibrary("libwebkitgtk-6.0.so.4", calls) }

func fromLibrary(name string, calls map[any]string) bool {
	library, err := purego.Dlopen(name, purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil {
		return false
	}
	for call, function := range calls {
		purego.RegisterLibFunc(call, library, function)
	}
	return true
}
