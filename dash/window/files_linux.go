package main

import (
	"unsafe"

	"github.com/ebitengine/purego"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// dropped are the files that were dragged over the window last (watchDrags).
func (d *desktop) dropped() []string {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.dragged
}

// watchDrags reads which files a drag has as it comes over the window. What becomes of them is the page's: this only looks on.
// Once they are let go of it would be too late, as the program that they come from takes them back when the page is done.
func (d *desktop) watchDrags() {
	var (
		newWatch  func() uintptr
		setPhase  func(controller uintptr, phase int32)
		add       func(widget, controller uintptr)
		connect   func(object uintptr, signal string, call, data, free uintptr, flags int32) uint64
		dragOf    func(controller uintptr) uintptr
		formats   func(drop uintptr) uintptr
		has       func(formats uintptr, kind string) int32
		filesType func() uintptr
		read      func(drop, kind uintptr, priority int32, cancel, call, data uintptr)
		finish    func(drop, result uintptr, wrong *uintptr) uintptr
		freeError func(wrong uintptr)
		boxed     func(value uintptr) uintptr
		filesOf   func(files uintptr) uintptr
		length    func(list uintptr) uint32
		nth       func(list uintptr, n uint32) uintptr
		freeList  func(list uintptr)
		pathOf    func(file uintptr) *byte
		freeText  func(text *byte)
	)
	window := uintptr(d.win.NativeWindow())
	if window == 0 || !fromGTK(map[any]string{&newWatch: "gtk_drop_controller_motion_new",
		&setPhase: "gtk_event_controller_set_propagation_phase", &add: "gtk_widget_add_controller", &connect: "g_signal_connect_data",
		&dragOf: "gtk_drop_controller_motion_get_drop", &formats: "gdk_drop_get_formats",
		&has: "gdk_content_formats_contain_mime_type", &filesType: "gdk_file_list_get_type", &read: "gdk_drop_read_value_async",
		&finish: "gdk_drop_read_value_finish", &freeError: "g_error_free", &boxed: "g_value_get_boxed",
		&filesOf: "gdk_file_list_get_files", &length: "g_slist_length", &nth: "g_slist_nth_data", &freeList: "g_slist_free",
		&pathOf: "g_file_get_path", &freeText: "g_free"}) {
		return
	}
	const (
		capture  = 1 // GTK_PHASE_CAPTURE: before the page has it
		ordinary = 0 // G_PRIORITY_DEFAULT
	)
	come := purego.NewCallback(func(drop, result, _ uintptr) uintptr {
		var wrong uintptr
		value := finish(drop, result, &wrong)
		if value == 0 {
			if wrong != 0 {
				freeError(wrong)
			}
			return 0
		}
		var paths []string
		list := filesOf(boxed(value))
		for i := range length(list) {
			if path := pathOf(nth(list, i)); path != nil { // one that is on another computer has none
				paths = append(paths, textAt(path))
				freeText(path)
			}
		}
		freeList(list)
		d.mu.Lock()
		d.dragged = paths
		d.mu.Unlock()
		return 0
	})
	enters := purego.NewCallback(func(watch uintptr, _, _ float64, _ uintptr) uintptr {
		d.mu.Lock()
		d.dragged = nil
		d.mu.Unlock()
		if drop := dragOf(watch); drop != 0 && has(formats(drop), "text/uri-list") != 0 {
			read(drop, filesType(), ordinary, 0, come, 0)
		}
		return 0
	})
	application.InvokeSync(func() {
		watch := newWatch()
		setPhase(watch, capture)
		connect(watch, "enter", enters, 0, 0, 0)
		add(window, watch)
	})
}

// textAt is a copy of a text of C's.
func textAt(start *byte) string {
	n := 0
	for *(*byte)(unsafe.Add(unsafe.Pointer(start), n)) != 0 {
		n++
	}
	return string(unsafe.Slice(start, n))
}
