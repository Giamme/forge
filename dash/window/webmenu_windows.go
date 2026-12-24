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

// ofWords are the items that stay, by the names that WebView2 has for them. The others are Edge's, and some have no name:
// https://learn.microsoft.com/microsoft-edge/webview2/how-to/context-menus
var ofWords = map[string]bool{
	"undo": true, "redo": true, "cut": true, "copy": true, "paste": true, "pasteAndMatchStyle": true, "selectAll": true,
	"emoji": true, "spellCheck": true,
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
	queryInterface, release = 0, 2

	// ICoreWebView2_11: add_ContextMenuRequested, after those of ICoreWebView2 to ICoreWebView2_10 and one of its own.
	onMenu = 3 + (58 + 7 + 5 + 4 + 2 + 1 + 1 + 7 + 9 + 2) + 1

	itemsOfMenu = 3 // ICoreWebView2ContextMenuRequestedEventArgs: get_MenuItems
	menuIsOurs  = 8 // put_Handled

	count, itemAt, removeAt = 3, 4, 5 // ICoreWebView2ContextMenuItemCollection

	nameOf, kindOf = 3, 8 // ICoreWebView2ContextMenuItem
	aLine          = 3    // COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR
)

var (
	// ICoreWebView2_11
	withMenu = syscall.GUID{Data1: 0x0be78e56, Data2: 0xc193, Data3: 0x4051, Data4: [8]byte{0xb9, 0x43, 0x23, 0xb4, 0x60, 0xc0, 0x8b, 0xdb}}
	// IUnknown
	anyObject = syscall.GUID{Data4: [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}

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
	if d.trims.Store(err == nil); err != nil {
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

// trim takes out of a menu what does not stay. One that has nothing left does not open.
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
	for _, stay := range stays(items, func(name string) bool { return ofWords[name] }) {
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

func itemOf(menu *comObject, i int) (is offered) {
	var item *comObject
	if menu.call(itemAt, uintptr(i), uintptr(unsafe.Pointer(&item))) != nil {
		return is
	}
	defer item.call(release)
	var kind uint32
	_ = item.call(kindOf, uintptr(unsafe.Pointer(&kind)))
	is.line = kind == aLine
	var name *uint16
	if item.call(nameOf, uintptr(unsafe.Pointer(&name))) == nil && name != nil {
		is.name = w32.UTF16PtrToString(name)
		_, _, _ = freeText.Call(uintptr(unsafe.Pointer(name)))
	}
	return is
}
