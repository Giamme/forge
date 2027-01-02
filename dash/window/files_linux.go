package main

import (
	"fmt"
	"regexp"
	"strings"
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

// addressList is what a drag calls the addresses that it brings, one a line: those of the files, or of a link.
const addressList = "text/uri-list"

// watchDrags looks at each drag that comes over the window, before the page has it.
//
// Of one from another program it reads the files. What becomes of them is the page's: this only looks on. Once they are let go
// of it would be too late, as the program that they come from takes them back when the page is done.
//
// It tells that program that they have arrived, too. WebKit means to, but GTK does not take its word where the drag could have
// become more than one thing, a copy or a move, and a file from GNOME's Files always could. The picture of the file stayed on
// the screen, and stood in the way of the next one.
//
// One that began in the window never brings a file. A page writes into a drag of its own what it likes, the address of any file
// of the person's too, and there were WebKits that handed it the file when the person let go (CVE-2025-13947). So the window
// keeps such a drop from the page, whichever WebKit there is.
func (d *desktop) watchDrags() {
	var (
		newTarget  func(formats uintptr, actions int32) uintptr
		setPhase   func(controller uintptr, phase int32)
		add        func(widget, controller uintptr)
		connect    func(object uintptr, signal string, call, data, free uintptr, flags int32) uint64
		ownDrag    func(drop uintptr) uintptr
		formats    func(drop uintptr) uintptr
		has        func(formats uintptr, kind string) int32
		filesType  func() uintptr
		read       func(drop, kind uintptr, priority int32, cancel, call, data uintptr)
		finish     func(drop, result uintptr, wrong *uintptr) uintptr
		freeError  func(wrong uintptr)
		boxed      func(value uintptr) uintptr
		filesOf    func(files uintptr) uintptr
		length     func(list uintptr) uint32
		nth        func(list uintptr, n uint32) uintptr
		freeList   func(list uintptr)
		pathOf     func(file uintptr) *byte
		freeText   func(text *byte)
		open       func(drop uintptr, kinds **byte, priority int32, cancel, call, data uintptr)
		opened     func(drop, result uintptr, kind, wrong *uintptr) uintptr
		newMemory  func() uintptr
		pour       func(memory, stream uintptr, flags, priority int32, cancel, call, data uintptr)
		poured     func(memory, result uintptr, wrong *uintptr) int
		memoryAt   func(memory uintptr) *byte
		memorySize func(memory uintptr) uint
		keep       func(object uintptr) uintptr
		letGo      func(object uintptr)
		actionsOf  func(drop uintptr) int32
		end        func(drop uintptr, action int32)
		soon       func(priority int32, call, data, free uintptr) uint32
	)
	window := uintptr(d.win.NativeWindow())
	if window == 0 || !fromGTK(map[any]string{&newTarget: "gtk_drop_target_async_new",
		&setPhase: "gtk_event_controller_set_propagation_phase", &add: "gtk_widget_add_controller", &connect: "g_signal_connect_data",
		&ownDrag: "gdk_drop_get_drag", &formats: "gdk_drop_get_formats", &has: "gdk_content_formats_contain_mime_type",
		&filesType: "gdk_file_list_get_type", &read: "gdk_drop_read_value_async", &finish: "gdk_drop_read_value_finish",
		&freeError: "g_error_free", &boxed: "g_value_get_boxed", &filesOf: "gdk_file_list_get_files", &length: "g_slist_length",
		&nth: "g_slist_nth_data", &freeList: "g_slist_free", &pathOf: "g_file_get_path", &freeText: "g_free",
		&open: "gdk_drop_read_async", &opened: "gdk_drop_read_finish", &newMemory: "g_memory_output_stream_new_resizable",
		&pour: "g_output_stream_splice_async", &poured: "g_output_stream_splice_finish", &memoryAt: "g_memory_output_stream_get_data",
		&memorySize: "g_memory_output_stream_get_data_size", &keep: "g_object_ref", &letGo: "g_object_unref",
		&actionsOf: "gdk_drop_get_actions", &end: "gdk_drop_finish", &soon: "g_idle_add_full"}) {
		return
	}
	const (
		capture    = 1     // GTK_PHASE_CAPTURE: before the page has it
		ordinary   = 0     // G_PRIORITY_DEFAULT
		allKinds   = 0     // no formats: whatever a drag has
		noAction   = 0     // the window does nothing with it. What the page would do, the page says.
		copied     = 1     // GDK_ACTION_COPY
		closesBoth = 1 | 2 // G_OUTPUT_STREAM_SPLICE_CLOSE_SOURCE and …_TARGET
		no, yes    = 0, 1
	)
	var (
		visit uintptr // counts the drags that came over the window
		clean uintptr // the last of them that began here and is known to have the address of no file
	)
	readFiles := purego.NewCallback(func(drop, result, _ uintptr) uintptr {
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
	// What the page's own drag has is looked at as it is written, and not as GTK reads it: WebKit reads it in a way of its own.
	readAddresses := purego.NewCallback(func(memory, result, of uintptr) uintptr {
		if poured(memory, result, nil) >= 0 {
			if size := memorySize(memory); size == 0 || !namesFile(unsafe.Slice(memoryAt(memory), size)) {
				clean = of
			}
		}
		letGo(memory)
		return 0
	})
	openAddresses := purego.NewCallback(func(drop, result, of uintptr) uintptr {
		if stream := opened(drop, result, nil, nil); stream != 0 {
			pour(newMemory(), stream, closesBoth, ordinary, 0, readAddresses, of)
			letGo(stream)
		}
		return 0
	})
	kinds := []*byte{&append([]byte(addressList), 0)[0], nil}
	each := purego.NewCallback(func(_, _, _ uintptr) uintptr { return yes })
	enters := purego.NewCallback(func(_, drop uintptr, _, _ float64, _ uintptr) uintptr {
		visit++
		d.mu.Lock()
		d.dragged = nil
		d.mu.Unlock()
		switch {
		case has(formats(drop), addressList) == 0:
		case ownDrag(drop) != 0:
			open(drop, &kinds[0], ordinary, 0, openAddresses, visit)
		default:
			read(drop, filesType(), ordinary, 0, readFiles, 0)
		}
		return noAction
	})
	moves := purego.NewCallback(func(_, _ uintptr, _, _ float64, _ uintptr) uintptr { return noAction })
	arrived := purego.NewCallback(func(drop uintptr) uintptr {
		end(drop, copied)
		letGo(drop)
		return no // and is not called again
	})
	drops := purego.NewCallback(func(_, drop uintptr, _, _ float64, _ uintptr) uintptr {
		if ownDrag(drop) != 0 && has(formats(drop), addressList) != 0 && clean != visit {
			end(drop, noAction)
			return yes
		}
		if actions := actionsOf(drop); actions&(actions-1) != 0 { // more than one
			soon(ordinary, arrived, keep(drop), 0) // when WebKit is done with it
		}
		return no // it is not taken here, and goes on to the page
	})
	application.InvokeSync(func() {
		target := newTarget(allKinds, noAction)
		setPhase(target, capture)
		connect(target, "accept", each, 0, 0, 0)
		connect(target, "drag-enter", enters, 0, 0, 0)
		connect(target, "drag-motion", moves, 0, 0, 0)
		connect(target, "drop", drops, 0, 0, 0)
		add(window, target)
	})
}

// fileAddress is the address of a file at the head of a line. What stands before its letters may be anything: which of it is
// blank, and so left out, is for each program to say.
var fileAddress = regexp.MustCompile(`(?im)^[^a-z\n]*file:`)

// namesFile is whether a list of addresses has one of a file.
func namesFile(list []byte) bool { return fileAddress.Match(list) }

// keepPage has the app's page stay in the window.
//
// The window opens no file in its place. The page refuses one that is let go of where nothing takes it (dropped-files.ts), but
// WebKit does not hear it at the moment that a drag goes from an extension's page to the app's: the app was loaded anew then,
// and what was being written was gone.
//
// And a page whose process has ended, as when an extension took all the memory there was, is loaded again. Without that it
// stands there as it was drawn last, and answers nothing, not even the button that closes the window. On a Mac and on Windows
// Wails sees to it. When it ends again and again, the page itself knows (dash/web/src/lib/page-ended.ts), or the graphics card does
// not draw it (cardFails). To be called from the main thread, before any page is there.
func (d *desktop) keepPage() {
	var (
		connect   func(object uintptr, signal string, call, data, free uintptr, flags int32) uint64
		actionOf  func(decision uintptr) uintptr
		requestOf func(action uintptr) uintptr
		addressOf func(request uintptr) string
		ignore    func(decision uintptr)
		loadAgain func(view uintptr)
	)
	if !fromGTK(map[any]string{&connect: "g_signal_connect_data"}) ||
		!fromWebKit(map[any]string{&actionOf: "webkit_navigation_policy_decision_get_navigation_action",
			&requestOf: "webkit_navigation_action_get_request", &addressOf: "webkit_uri_request_get_uri",
			&ignore: "webkit_policy_decision_ignore", &loadAgain: "webkit_web_view_reload"}) {
		return
	}
	decide := purego.NewCallback(func(_, decision, kind, _ uintptr) uintptr {
		const navigation = 0 // WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION
		if uint32(kind) != navigation || !strings.HasPrefix(addressOf(requestOf(actionOf(decision))), "file:") {
			return 0
		}
		ignore(decision)
		return 1
	})
	ended := purego.NewCallback(func(view, reason, _ uintptr) uintptr {
		const crashed = 0 // WEBKIT_WEB_PROCESS_CRASHED, and not that it took too much memory, or was told to end
		if uint32(reason) == crashed && d.cardFails() {
			return 0
		}
		fmt.Fprintf(d.stderr, "forge-dash-window: the page ended by itself (%d): loading it again\n", uint32(reason))
		loadAgain(view)
		return 0
	})
	d.inWebView(func(view uintptr) {
		connect(view, "decide-policy", decide, 0, 0, 0)
		connect(view, "web-process-terminated", ended, 0, 0, 0)
	})
}

// inWebView does something with the web view in the window, on the main thread.
func (d *desktop) inWebView(do func(view uintptr)) {
	var (
		first    func(widget uintptr) uintptr
		next     func(widget uintptr) uintptr
		isA      func(object, kind uintptr) int32
		viewType func() uintptr
	)
	window := uintptr(d.win.NativeWindow())
	if window == 0 || !fromGTK(map[any]string{&first: "gtk_widget_get_first_child", &next: "gtk_widget_get_next_sibling",
		&isA: "g_type_check_instance_is_a"}) || !fromWebKit(map[any]string{&viewType: "webkit_web_view_get_type"}) {
		return
	}
	var look func(widget uintptr)
	look = func(widget uintptr) {
		if isA(widget, viewType()) != 0 {
			do(widget)
			return
		}
		for child := first(widget); child != 0; child = next(child) {
			look(child)
		}
	}
	application.InvokeSync(func() { look(window) })
}

// textAt is a copy of a text of C's.
func textAt(start *byte) string {
	n := 0
	for *(*byte)(unsafe.Add(unsafe.Pointer(start), n)) != 0 {
		n++
	}
	return string(unsafe.Slice(start, n))
}
