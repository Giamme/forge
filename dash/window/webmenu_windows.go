package main

import (
	"errors"
	"fmt"
	"reflect"
	"syscall"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/w32"
)

// The page lets WebView2 open its menu in a field and on words that are marked (dash/web/src/lib/own-mouse.ts). It is Edge's:
// it offers to import passwords, to copy a link to the marked words, to print the page. What is done with words stays, and the
// rest goes: https://learn.microsoft.com/microsoft-edge/webview2/how-to/context-menus

// ofWords are the items that stay, by the names that WebView2 has for them.
var ofWords = map[string]bool{
	"undo": true, "redo": true, "cut": true, "copy": true, "paste": true, "pasteAndMatchStyle": true, "selectAll": true,
	"spellCheck": true, "addToDictionary": true, "emoji": true,
}

// offered is an item of the menu, or the line between two groups of them.
type offered struct {
	name string
	line bool
}

// stays says of each item whether it does, with one line between two groups of what does.
func stays(items []offered) []bool {
	stay := make([]bool, len(items))
	line := -1 // the last line, while nothing stays after it
	any := false
	for i, item := range items {
		if item.line {
			line = i
			continue
		}
		if !ofWords[item.name] {
			continue
		}
		if stay[i] = true; any && line >= 0 {
			stay[line] = true
		}
		any, line = true, -1
	}
	return stay
}

// comObject is an object of WebView2's: its first word points to the functions that it is called by, in the order of
// WebView2.idl.
type comObject struct{ calls *[200]uintptr }

//go:uintptrescapes
func (o *comObject) call(n int, args ...uintptr) error {
	if failed, _, _ := syscall.SyscallN(o.calls[n], append([]uintptr{uintptr(unsafe.Pointer(o))}, args...)...); failed != 0 {
		return syscall.Errno(failed)
	}
	return nil
}

// The functions that are called here, by their places. The first three are those of every object.
const (
	queryInterface, addRef, release = 0, 1, 2

	// ICoreWebView2_11: add_ContextMenuRequested, after one of its own and those of ICoreWebView2 to ICoreWebView2_10.
	onMenu = 3 + (58 + 7 + 5 + 4 + 2 + 1 + 1 + 7 + 9 + 2) + 1

	itemsOfMenu = 3 // ICoreWebView2ContextMenuRequestedEventArgs: get_MenuItems
	menuIsOurs  = 8 // put_Handled

	count, itemAt, removeAt = 3, 4, 5 // ICoreWebView2ContextMenuItemCollection

	nameOf, kindOf = 3, 8 // ICoreWebView2ContextMenuItem
	aLine          = 3    // COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR
)

var (
	withMenu  = syscall.GUID{Data1: 0x0be78e56, Data2: 0xc193, Data3: 0x4051, Data4: [8]byte{0xb9, 0x43, 0x23, 0xb4, 0x60, 0xc0, 0x8b, 0xdb}} // ICoreWebView2_11
	anyObject = syscall.GUID{Data4: [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}                                                                    // IUnknown

	freeText = syscall.NewLazyDLL("ole32.dll").NewProc("CoTaskMemFree")
)

// trimMenu has WebView2 ask before it opens a menu.
func (d *desktop) trimMenu() {
	err := application.InvokeSyncWithError(func() error {
		view := webviewOf(d.win)
		if view == nil {
			return errors.New("this Wails keeps its webview elsewhere")
		}
		var asks *comObject
		if err := view.call(queryInterface, uintptr(unsafe.Pointer(&withMenu)), uintptr(unsafe.Pointer(&asks))); err != nil {
			return err // a WebView2 from before 2022
		}
		defer asks.call(release)
		var token int64
		return asks.call(onMenu, uintptr(unsafe.Pointer(&trimmer)), uintptr(unsafe.Pointer(&token)))
	})
	if d.trims = err == nil; err != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: a field has the whole menu of a browser: %v\n", err)
	}
}

// webviewOf is the webview of a window. Wails has no call for it.
func webviewOf(window *application.WebviewWindow) *comObject {
	at := reflect.ValueOf(window)
	for _, field := range []string{"impl", "chromium", "webview"} {
		for at.Kind() == reflect.Interface || at.Kind() == reflect.Pointer {
			at = at.Elem()
		}
		if at.Kind() != reflect.Struct {
			return nil
		}
		at = at.FieldByName(field)
	}
	if at.Kind() != reflect.Pointer {
		return nil
	}
	return (*comObject)(at.UnsafePointer())
}

// trimmer is the object that WebView2 calls (ICoreWebView2ContextMenuRequestedEventHandler). It is there as long as the
// program, so nobody has to count who holds it.
var trimmer = struct{ calls *[4]uintptr }{&[4]uintptr{
	syscall.NewCallback(func(this *comObject, kind *syscall.GUID, into **comObject) uintptr {
		const isNone = 0x80004002 // E_NOINTERFACE
		println("asked for", kind.Data1, kind.Data2, kind.Data3)
		if *kind != anyObject {
			*into = nil
			return isNone
		}
		*into = this
		return 0
	}),
	syscall.NewCallback(func(*comObject) uintptr { return 1 }),
	syscall.NewCallback(func(*comObject) uintptr { return 1 }),
	syscall.NewCallback(func(_, _, asked *comObject) uintptr { trim(asked); return 0 }),
}}

// trim takes out of a menu what stays not. One that has nothing left does not open.
func trim(asked *comObject) {
	var menu *comObject
	if asked.call(itemsOfMenu, uintptr(unsafe.Pointer(&menu))) != nil {
		return
	}
	defer menu.call(release)
	var n uint32
	_ = menu.call(count, uintptr(unsafe.Pointer(&n)))
	items := make([]offered, n)
	for i := range items {
		items[i] = itemOf(menu, i)
	}
	for i := range items {
		println("menu item", i, items[i].name, items[i].line)
	}
	left := 0
	for _, stay := range stays(items) {
		if stay {
			left++
		} else {
			_ = menu.call(removeAt, uintptr(left))
		}
	}
	if left == 0 {
		_ = asked.call(menuIsOurs, 1)
	}
}

func itemOf(menu *comObject, i int) offered {
	var item *comObject
	if menu.call(itemAt, uintptr(i), uintptr(unsafe.Pointer(&item))) != nil {
		return offered{}
	}
	defer item.call(release)
	var name *uint16
	var kind uint32
	_ = item.call(kindOf, uintptr(unsafe.Pointer(&kind)))
	if item.call(nameOf, uintptr(unsafe.Pointer(&name))) != nil || name == nil {
		return offered{line: kind == aLine}
	}
	defer freeText.Call(uintptr(unsafe.Pointer(name)))
	return offered{name: w32.UTF16PtrToString(name), line: kind == aLine}
}
