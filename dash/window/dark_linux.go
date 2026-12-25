package main

import (
	"context"
	"strings"
	"time"

	"github.com/godbus/dbus/v5"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// A Linux desktop says whether the person wants it dark by its portal, on the session's bus
// (https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.Settings.html). WebKitGTK does not ask there.
// It goes by GTK: a page is dark where GTK's theme is, or where the program has said that it prefers a dark one. So the window
// says that for the desktop, or a theme that goes with the system would be light on a dark desktop.
const (
	portalName  = "org.freedesktop.portal.Desktop"
	portalPath  = dbus.ObjectPath("/org/freedesktop/portal/desktop")
	portalRead  = "org.freedesktop.portal.Settings.Read"
	portalWait  = time.Second // before the window opens; the desktop may have to start its portal first
	prefersDark = uint32(1)   // 0: the person has not said it, 2: light
)

// portal answers what is asked of it, on the bus.
type portal interface {
	CallWithContext(ctx context.Context, method string, flags dbus.Flags, args ...any) *dbus.Call
}

// wantsDark says whether the person wants the desktop dark, and nothing of the kind where nobody answers within wait.
func wantsDark(at portal, wait time.Duration) bool {
	ctx, cancel := context.WithTimeout(context.Background(), wait)
	defer cancel()
	var said dbus.Variant
	if err := at.CallWithContext(ctx, portalRead, 0, "org.freedesktop.appearance", "color-scheme").Store(&said); err != nil {
		return false
	}
	if inner, ok := said.Value().(dbus.Variant); ok { // the first portals wrapped it twice, and do so still
		said = inner
	}
	return said.Value() == prefersDark
}

func desktopDark(wait time.Duration) bool {
	bus, err := sessionBus()
	if err != nil {
		return false
	}
	defer bus.Close()
	return wantsDark(bus.Object(portalName, portalPath), wait)
}

// systemDark says whether the page will find the system dark. To be called from the main thread.
func systemDark() (dark, known bool) {
	return preferDark(desktopDark(portalWait)), true
}

// followDark has the page go with the desktop when the person changes it, and once more now: the portal may have taken
// longer to start than the window waited.
func (d *desktop) followDark() {
	d.app.Event.OnApplicationEvent(events.Linux.SystemThemeChanged, func(*application.ApplicationEvent) { d.askDark() })
	go d.askDark()
}

// askDark has the page find what the desktop says of itself, for a theme that goes with it.
func (d *desktop) askDark() {
	dark := desktopDark(10 * portalWait)
	application.InvokeSync(func() {
		if d.goesWithSystem() {
			preferDark(dark)
		}
	})
}

// turnSide has GTK draw its own parts of the window, such as the menu over a text, in the light or the dark of the page. To be
// called from the main thread.
func (d *desktop) turnSide(g ground) {
	if g.System {
		go d.askDark()
	} else {
		preferDark(g.dark())
	}
}

// preferDark tells GTK whether the window prefers a dark theme, and answers whether a page in it is dark now: it is too where
// the person has a dark theme for GTK's programs alone.
func preferDark(dark bool) bool {
	var (
		start      func() int32
		settings   func() uintptr
		initValue  func(value *gValue, kind uintptr) uintptr
		setBoolean func(value *gValue, is int32)
		getString  func(value *gValue) string
		unset      func(value *gValue)
		set        func(object uintptr, name string, value *gValue)
		get        func(object uintptr, name string, value *gValue)
	)
	if !fromGTK(map[any]string{&start: "gtk_init_check", &settings: "gtk_settings_get_default", &initValue: "g_value_init",
		&setBoolean: "g_value_set_boolean", &getString: "g_value_get_string", &unset: "g_value_unset",
		&set: "g_object_set_property", &get: "g_object_get_property"}) || start() == 0 || settings() == 0 {
		return dark
	}
	const boolean, text = 5 << 2, 16 << 2 // G_TYPE_BOOLEAN, G_TYPE_STRING
	var is, name gValue
	initValue(&is, boolean)
	if dark {
		setBoolean(&is, 1)
	}
	set(settings(), "gtk-application-prefer-dark-theme", &is)
	initValue(&name, text)
	get(settings(), "gtk-theme-name", &name)
	theme := strings.ToLower(getString(&name))
	unset(&name)
	return dark || strings.HasSuffix(theme, "-dark")
}

// gValue has the size of GLib's: the kind of what it holds, and two words for it.
type gValue [3]uint64
