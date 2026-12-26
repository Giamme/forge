package main

import "encoding/json"

// takePinch is what looks at each event of the window first, and says whether it was two fingers that pinch on a touchpad.
// WebKitGTK makes the whole page larger for those, with its title bar, and the page hears nothing of it, as it does from the
// web views of the other systems. The window keeps them from it and tells the page, where a canvas goes nearer or farther by
// them (web/src/lib/pinches.ts).
func (d *desktop) takePinch(window uintptr) func(event uintptr, kind int32) bool {
	var (
		phaseOf  func(event uintptr) int32
		apartOf  func(event uintptr) float64
		placeOf  func(event uintptr, x, y *float64) int32
		edgeOf   func(window uintptr, x, y *float64)
		widthOf  func(widget uintptr) int32
		heightOf func(widget uintptr) int32
	)
	if !fromGTK(map[any]string{&phaseOf: "gdk_touchpad_event_get_gesture_phase", &apartOf: "gdk_touchpad_event_get_pinch_scale",
		&placeOf: "gdk_event_get_position", &edgeOf: "gtk_native_get_surface_transform", &widthOf: "gtk_widget_get_width",
		&heightOf: "gtk_widget_get_height"}) {
		return func(uintptr, int32) bool { return false }
	}
	const (
		pinched = 22 // GDK_TOUCHPAD_PINCH
		begins  = 0  // GDK_TOUCHPAD_GESTURE_PHASE_BEGIN
		goesOn  = 1  // GDK_TOUCHPAD_GESTURE_PHASE_UPDATE
	)
	apart := 1.0 // the fingers, as the last event had them
	return func(event uintptr, kind int32) bool {
		if kind != pinched {
			return false
		}
		switch phaseOf(event) {
		case begins:
			apart = 1
		case goesOn:
			var x, y, left, top float64
			placeOf(event, &x, &y)
			edgeOf(window, &left, &top) // the shadow, which is a part of the surface
			now := apartOf(event)
			if words := pinchCommand(now/apart, (x-left)/float64(widthOf(window)), (y-top)/float64(heightOf(window))); words != nil {
				go d.command(words)
				apart = now
			}
		}
		return true
	}
}

// restZoom has the web view leave the page as large as it is, for fingers on a screen too: the page hears those itself, as
// pointers.
func (d *desktop) restZoom() {
	var (
		watchers func(widget uintptr) uintptr
		many     func(list uintptr) uint32
		one      func(list uintptr, at uint32) uintptr
		zoomType func() uintptr
		isA      func(object, kind uintptr) int32
		setPhase func(controller uintptr, phase int32)
		drop     func(object uintptr)
	)
	if !fromGTK(map[any]string{&watchers: "gtk_widget_observe_controllers", &many: "g_list_model_get_n_items",
		&one: "g_list_model_get_item", &zoomType: "gtk_gesture_zoom_get_type", &isA: "g_type_check_instance_is_a",
		&setPhase: "gtk_event_controller_set_propagation_phase", &drop: "g_object_unref"}) {
		return
	}
	const never = 0 // GTK_PHASE_NONE
	d.inWebView(func(view uintptr) {
		list := watchers(view)
		for at := range many(list) {
			watcher := one(list, at)
			if isA(watcher, zoomType()) != 0 {
				setPhase(watcher, never)
			}
			drop(watcher)
		}
		drop(list)
	})
}

// pinchCommand tells the page how much farther the fingers are apart than the last time, and where the pointer is, as parts of
// the page's width and height: it may count them otherwise. What is no number tells nothing.
func pinchCommand(times, x, y float64) []byte {
	words, err := json.Marshal(struct {
		Kind  string  `json:"kind"`
		Times float64 `json:"times"`
		X     float64 `json:"x"`
		Y     float64 `json:"y"`
	}{"pinch", times, x, y})
	if err != nil || times <= 0 || times == 1 {
		return nil
	}
	return words
}
