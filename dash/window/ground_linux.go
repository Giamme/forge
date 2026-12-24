package main

// gtkGround is the style sheet that gives GTK's part of the window its colour; 0 until paintGround made it.
var gtkGround uintptr

// paintGround gives GTK's part of the window the page's ground: GTK shows the window before WebKit has drawn
// anything in it, and in GTK's own theme it is white. Only the app's window has the class (Wails gives it to a
// window with no frame): a dialog of GTK's keeps the colours it is made in. To be called from the main thread.
func paintGround(g ground) {
	var (
		start      func() int32
		display    func() uintptr
		newSheet   func() uintptr
		load       func(sheet uintptr, css string, length int64)
		addToStyle func(display, sheet uintptr, priority uint32)
	)
	if !fromGTK(map[any]string{&start: "gtk_init_check", &display: "gdk_display_get_default", &newSheet: "gtk_css_provider_new",
		&load: "gtk_css_provider_load_from_data", &addToStyle: "gtk_style_context_add_provider_for_display"}) {
		return
	}
	if gtkGround == 0 {
		if start() == 0 || display() == 0 {
			return
		}
		gtkGround = newSheet()
		addToStyle(display(), gtkGround, 600) // GTK_STYLE_PROVIDER_PRIORITY_APPLICATION
	}
	load(gtkGround, "window.wails-frameless { background-color: "+g.Colour+"; }", -1)
}
