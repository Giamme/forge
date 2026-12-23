package main

import (
	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
)

func send(to objc.ID, message string, args ...any) objc.ID {
	return to.Send(objc.RegisterName(message), args...)
}

func class(name string) objc.ID { return objc.ID(objc.GetClass(name)) }

func nsString(text string) objc.ID {
	return send(class("NSString"), "stringWithUTF8String:", text)
}

// goString is the text of an NSString, "" of none.
func goString(text objc.ID) string {
	if text == 0 {
		return ""
	}
	return objc.Send[string](text, objc.RegisterName("UTF8String"))
}

func nsApp() objc.ID { return send(class("NSApplication"), "sharedApplication") }

// badge writes text on the icon in the Dock, or takes it off. It is called on the main thread.
func badge(text string) {
	var label objc.ID
	if text != "" {
		label = nsString(text)
	}
	send(send(nsApp(), "dockTile"), "setBadgeLabel:", label)
}

// about shows the system's own box with the name, the version, the icon and the copyright of the bundle. The version is said
// here, as the bundle may be of a start before the last update. It is called on the main thread.
func about(version string) {
	said := send(class("NSMutableDictionary"), "dictionary")
	if version != "" {
		send(said, "setObject:forKey:", nsString(version), nsString("ApplicationVersion"))
	}
	send(said, "setObject:forKey:", nsString(""), nsString("Version")) // the number of a build, which would stand in brackets
	send(nsApp(), "activateIgnoringOtherApps:", true)
	send(nsApp(), "orderFrontStandardAboutPanelWithOptions:", said)
}

// reasonKey is kEventParamReason, 'why?': the system says with it why it asks a program to quit. Nobody else does.
const reasonKey = uint32('w')<<24 | uint32('h')<<16 | uint32('y')<<8 | uint32('?')

// systemQuits says whether it is the system that asks the program to quit, as the person logs out, restarts or shuts down.
func systemQuits() bool {
	event := send(send(class("NSAppleEventManager"), "sharedAppleEventManager"), "currentAppleEvent")
	return event != 0 && send(event, "attributeDescriptorForKeyword:", reasonKey) != 0
}

// barTitles are the titles of the menu bar as the system has them, for the smoke run. Of a menu inside, its items' titles.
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

// pick picks an item of the menu bar as a click on it does, for the smoke run.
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
