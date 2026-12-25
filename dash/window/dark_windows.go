package main

import (
	"errors"
	"fmt"
	"syscall"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/w32"
)

// systemDark says whether the system is dark, as Wails reads it.
func systemDark() (dark, known bool) {
	return w32.IsCurrentlyDarkMode(), true
}

// The webview's own parts, such as the menu over a text, and what a page finds the system to be (prefers-color-scheme):
// https://learn.microsoft.com/microsoft-edge/webview2/reference/win32/icorewebview2profile#put_preferredcolorscheme
const (
	profileOf = onMenu + 5 // ICoreWebView2_13: get_Profile, after two more of ICoreWebView2_11 and the three of ICoreWebView2_12
	putScheme = 9          // ICoreWebView2Profile: put_PreferredColorScheme

	schemeAsSystem, schemeLight, schemeDark = 0, 1, 2
)

// ICoreWebView2_13
var withProfile = syscall.GUID{Data1: 0xf75f09a8, Data2: 0x667e, Data3: 0x4983, Data4: [8]byte{0x88, 0xd6, 0xc8, 0x77, 0x3f, 0x31, 0x5e, 0x84}}

// turnSide has Windows draw the window's edge and its own menu in the light or the dark of the page, and the webview the menu over
// a text. A theme that goes with the system leaves them to it. Windows' dialogs hear of no program: they stay as Windows is. To be
// called from the main thread.
func (d *desktop) turnSide(g ground) {
	menus, scheme := w32.PreferredAppModeAllowDark, uintptr(schemeAsSystem)
	switch {
	case g.System:
	case g.dark():
		menus, scheme = w32.PreferredAppModeForceDark, schemeDark
	default:
		menus, scheme = w32.PreferredAppModeForceLight, schemeLight
	}
	if w32.SetPreferredAppMode != nil { // a Windows from before 2018 has no dark side
		w32.SetPreferredAppMode(menus)
	}
	if !w32.IsCurrentlyHighContrastMode() {
		w32.SetTheme(uintptr(d.win.NativeWindow()), g.dark())
	}
	if err := setScheme(webviewOf(d.win), scheme); err != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: the menus over a text go with the system, not with the theme: %v\n", err)
	}
}

func setScheme(view *comObject, scheme uintptr) error {
	if view == nil {
		return errors.New("this Wails keeps its webview elsewhere")
	}
	var more, profile *comObject
	if err := view.call(queryInterface, uintptr(unsafe.Pointer(&withProfile)), uintptr(unsafe.Pointer(&more))); err != nil {
		return err // a WebView2 from before 2022
	}
	defer more.call(release)
	if err := more.call(profileOf, uintptr(unsafe.Pointer(&profile))); err != nil {
		return err
	}
	defer profile.call(release)
	return profile.call(putScheme, scheme)
}
