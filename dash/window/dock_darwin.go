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

// unasked are what macOS does to the menus and the fields of every program, and what does no good here.
var unasked = []string{
	// macOS 26 draws a small picture beside the items of a menu that it knows: Close Window has one then and Close, right above
	// it, has none.
	"NSMenuEnableActionImages",
	// It makes one long dash of two and curly quotes of straight ones as a person types, which no command takes.
	"WebAutomaticDashSubstitutionEnabled",
	"WebAutomaticQuoteSubstitutionEnabled",
}

// keepPlain has macOS leave that. It holds where the person has said nothing: who set it for the whole Mac, or by the menu of a
// field, has what they set. WebKit reads it once, as it makes the first page.
func keepPlain() {
	no, defaults := send(class("NSNumber"), "numberWithBool:", false), send(class("NSUserDefaults"), "standardUserDefaults")
	for _, name := range unasked {
		send(defaults, "registerDefaults:", send(class("NSDictionary"), "dictionaryWithObject:forKey:", no, nsString(name)))
	}
}

func nsApp() objc.ID { return send(class("NSApplication"), "sharedApplication") }

// badge writes on the icon in the Dock how many things wait for the person, or takes it off. macOS shows it once the person lets Forge
// notify them, and nothing before; then it is there without being said again (seen on macOS 15 and 26). It is called on the main thread.
func badge(_ *application.WebviewWindow, waiting int) {
	var label objc.ID
	if text := badgeText(waiting); text != "" {
		label = nsString(text)
	}
	send(send(nsApp(), "dockTile"), "setBadgeLabel:", label)
}

// standInDock has the program stand in the Dock and have the menu bar, or takes both from it while its window stays where it is. It
// is called on the main thread.
func standInDock(win *application.WebviewWindow, stands bool) {
	policy := 0 // NSApplicationActivationPolicyRegular
	if !stands {
		policy = 1 // …Accessory
	}
	front := objc.Send[bool](nsApp(), objc.RegisterName("isActive"))
	// The system hides the windows of a program that leaves the Dock, but for one that does not let itself be hidden.
	send(objc.ID(uintptr(win.NativeWindow())), "setCanHide:", stands)
	send(nsApp(), "setActivationPolicy:", policy)
	if stands {
		// The icon comes back without its number, and to say the same one again does nothing.
		tile := send(nsApp(), "dockTile")
		number := goString(send(tile, "badgeLabel"))
		send(tile, "setBadgeLabel:", objc.ID(0))
		if number != "" {
			send(tile, "setBadgeLabel:", nsString(number))
		}
	}
	if front {
		send(nsApp(), "activateIgnoringOtherApps:", true)
	}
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

// closeBox closes the box about Forge when that has the keyboard and not win, and says whether it did. It is called on the main
// thread.
func closeBox(win *application.WebviewWindow) bool {
	front := send(nsApp(), "keyWindow")
	if front == 0 || front == objc.ID(uintptr(win.NativeWindow())) {
		return false
	}
	send(front, "performClose:", objc.ID(0))
	return true
}

// closeSheet closes the dialog of the system's that stands over win, as Cancel in it does. It is called on the main thread.
func closeSheet(win *application.WebviewWindow) {
	if sheet := send(objc.ID(uintptr(win.NativeWindow())), "attachedSheet"); sheet != 0 {
		send(sheet, "cancel:", objc.ID(0))
	}
}

// reasonKey is kEventParamReason, 'why?': the system says with it why it asks a program to quit. Nobody else does.
const reasonKey = uint32('w')<<24 | uint32('h')<<16 | uint32('y')<<8 | uint32('?')

// systemQuits says whether it is the system that asks the program to quit, as the person logs out, restarts or shuts down.
func systemQuits() bool {
	event := send(send(class("NSAppleEventManager"), "sharedAppleEventManager"), "currentAppleEvent")
	return event != 0 && send(event, "attributeDescriptorForKeyword:", reasonKey) != 0
}
