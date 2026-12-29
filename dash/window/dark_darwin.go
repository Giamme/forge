package main

import "github.com/ebitengine/purego"

// systemDark says whether the system is dark. Wails knows it only once the app runs, and the window has
// its colour before that. The setting is there only while the system is dark.
func systemDark() (dark, known bool) {
	_, _ = purego.Dlopen("/System/Library/Frameworks/Foundation.framework/Foundation", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	settings := send(class("NSUserDefaults"), "standardUserDefaults")
	return goString(send(settings, "stringForKey:", nsString("AppleInterfaceStyle"))) == "Dark", true
}
