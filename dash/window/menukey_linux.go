package main

import "github.com/ebitengine/purego"

// restMenuKey keeps a menu away that belongs to nothing. For each key WebKitGTK asks a text widget of GTK's, which nobody sees,
// what the key does in a text. At the menu key (or Shift F10) that widget opens its own menu, in the corner of the window: Cut and
// Paste for a text that is not there. The page hears the key too, and opens the menu of what has the keyboard
// (web/src/lib/menu-key.ts). It has to come before the web view is made, which makes the widget.
func restMenuKey() {
	var (
		textView func() uintptr
		class    func(kind uintptr) uintptr
		install  func(class uintptr, action string, takes, does uintptr)
	)
	if !fromGTK(map[any]string{&textView: "gtk_text_view_get_type", &class: "g_type_class_ref", &install: "gtk_widget_class_install_action"}) {
		return
	}
	// Of two actions with one name the last that came is the one that is done.
	install(class(textView()), "menu.popup", 0, purego.NewCallback(func(_, _, _ uintptr) uintptr { return 0 }))
}
