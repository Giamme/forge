package main

import (
	"fmt"

	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// ofBrowsers are the items that go, by the names that WebKit has for them (WKMenuItemIdentifiers.mm). The others are those of
// any field and any words on a Mac: Look Up, Translate, Share, Spelling and Grammar, Services.
var ofBrowsers = map[string]bool{
	"WKMenuItemIdentifierGoBack": true, "WKMenuItemIdentifierGoForward": true, "WKMenuItemIdentifierReload": true,
	"WKMenuItemIdentifierOpenLink": true, "WKMenuItemIdentifierOpenLinkInNewWindow": true,
	"WKMenuItemIdentifierOpenFrameInNewWindow": true, "WKMenuItemIdentifierOpenImageInNewWindow": true,
	"WKMenuItemIdentifierDownloadLinkedFile": true, "WKMenuItemIdentifierCopyLink": true,
	"WKMenuItemIdentifierCopyLinkWithHighlight": true, "WKMenuItemIdentifierInspectElement": true,
}

// trimMenu has the webview look over its menu before it opens. AppKit asks a view for that, and WebKit's says nothing to it.
func (d *desktop) trimMenu() {
	application.InvokeSync(func() {
		d.trims.Store(objc.GetClass("WKWebView").AddMethod(objc.RegisterName("willOpenMenu:withEvent:"), objc.NewIMP(func(_ objc.ID, _ objc.SEL, menu, _ objc.ID) {
			trim(menu)
		}), "v@:@@"))
	})
	if !d.trims.Load() {
		fmt.Fprintf(d.stderr, "forge-dash-window: marked words have the whole menu of a browser\n")
	}
}

// trim takes out of a menu what does not stay.
func trim(menu objc.ID) {
	items := make([]offered, objc.Send[int](menu, objc.RegisterName("numberOfItems")))
	for i := range items {
		item := send(menu, "itemAtIndex:", i)
		items[i] = offered{name: goString(send(item, "identifier")), line: objc.Send[bool](item, objc.RegisterName("isSeparatorItem"))}
	}
	for i := range items {
		println("menu item", i, items[i].name, goString(send(send(menu, "itemAtIndex:", i), "title")), items[i].line)
	}
	left := 0
	for _, stay := range stays(items, func(name string) bool { return !ofBrowsers[name] }) {
		if stay {
			left++
		} else {
			send(menu, "removeItemAtIndex:", left)
		}
	}
}
