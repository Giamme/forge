package main

import (
	"os"
	"os/exec"

	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// smokeOnMac checks what only a Mac has: the program by its name, its menu bar, and its place in the Dock.
func (d *desktop) smokeOnMac() *macReport {
	r := &macReport{Corner: systemCorner(d.win), Name: systemName(), Known: systemKnows(), Menus: barTitles("")}
	waitFor(func() bool { return d.pageCan("page") })
	pick("Go", "Runs")
	r.Picked = waitFor(func() bool { return d.pageCan("back") })
	application.InvokeSync(func() { send(objc.ID(uintptr(d.win.NativeWindow())), "performClose:", objc.ID(0)) }) // the red button
	r.Closed = waitFor(func() bool { return d.isClosed() && !d.win.IsVisible() })
	// The system finds the program by its bundle and tells it what it tells on a press on the icon.
	if program, err := os.Executable(); err == nil {
		if app, ok := bundleOf(program); ok && exec.Command("/usr/bin/open", app).Run() == nil {
			r.Back = waitFor(func() bool { return !d.isClosed() && d.win.IsVisible() })
		}
	}
	return r
}

// barTitles are the titles of the menu bar as the system has them. Of a menu inside, its items' titles.
func barTitles(inside string) []string {
	var titles []string
	application.InvokeSync(func() {
		menu := send(nsApp(), "mainMenu")
		if inside != "" {
			menu = send(send(menu, "itemWithTitle:", nsString(inside)), "submenu")
		}
		for i := range objc.Send[int](menu, objc.RegisterName("numberOfItems")) {
			titles = append(titles, goString(send(send(menu, "itemAtIndex:", i), "title")))
		}
	})
	return titles
}

// pick picks an item of the menu bar as a click on it does.
func pick(menu, title string) {
	application.InvokeSync(func() {
		inside := send(send(send(nsApp(), "mainMenu"), "itemWithTitle:", nsString(menu)), "submenu")
		at := objc.Send[int](inside, objc.RegisterName("indexOfItemWithTitle:"), nsString(title))
		if at >= 0 {
			send(inside, "performActionForItemAtIndex:", at)
		}
	})
}

// systemName is what the system calls this program, in the Dock and in the menu bar.
func systemName() string {
	return goString(send(send(class("NSRunningApplication"), "currentApplication"), "localizedName"))
}

// systemKnows says whether this bundle is on the system's list of programs (makeKnown), by which it knows who notifies.
func systemKnows() bool {
	own, _ := ownBundle()
	here, err := os.Stat(own)
	if err != nil {
		return false
	}
	listed := send(send(class("NSWorkspace"), "sharedWorkspace"), "URLForApplicationWithBundleIdentifier:", nsString(bundleID))
	there, err := os.Stat(goString(send(listed, "path")))
	return err == nil && os.SameFile(here, there)
}

// rect is AppKit's NSRect: a place counted from the bottom left.
type rect struct{ X, Y, Width, Height float64 }

// systemCorner asks the window for the place of its three buttons.
func systemCorner(win *application.WebviewWindow) *corner {
	var c corner
	application.InvokeSync(func() {
		window := objc.ID(uintptr(win.NativeWindow()))
		if window == 0 {
			return
		}
		height := objc.Send[rect](window, objc.RegisterName("frame")).Height
		for kind := range 3 { // close, minimise, zoom, as AppKit counts them
			button := window.Send(objc.RegisterName("standardWindowButton:"), kind)
			if button == 0 {
				continue
			}
			bounds := objc.Send[rect](button, objc.RegisterName("bounds"))
			place := objc.Send[rect](button, objc.RegisterName("convertRect:toView:"), bounds, objc.ID(0))
			c.Right = max(c.Right, place.X+place.Width)
			c.Bottom = max(c.Bottom, height-place.Y)
		}
	})
	return &c
}
