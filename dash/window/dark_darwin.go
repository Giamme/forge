package main

import (
	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
)

// systemDark says whether the system is dark. Wails knows it only once the app runs, and the window has
// its colour before that. The setting is there only while the system is dark.
func systemDark() (dark, known bool) {
	_, _ = purego.Dlopen("/System/Library/Frameworks/Foundation.framework/Foundation", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	settings := send(class("NSUserDefaults"), "standardUserDefaults")
	return goString(send(settings, "stringForKey:", nsString("AppleInterfaceStyle"))) == "Dark", true
}

// turnSide has the system draw its own parts of the window in the light or the dark of the page: the three buttons, its dialogs,
// the menu over a text. A theme that goes with the system leaves them to it. To be called from the main thread.
func (d *desktop) turnSide(g ground) {
	var look objc.ID
	if !g.System {
		name := "NSAppearanceNameAqua"
		if g.dark() {
			name = "NSAppearanceNameDarkAqua"
		}
		look = send(class("NSAppearance"), "appearanceNamed:", nsString(name))
	}
	send(nsApp(), "setAppearance:", look)
}
