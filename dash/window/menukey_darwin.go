package main

import (
	"fmt"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// passMenuKey has Control Return open the menu over a text, as in every program since macOS 15. The system does so with a key that
// nobody wanted, neither the page nor what is in it, and that is one that comes to the window itself. There Wails keeps each key to
// itself, for the system's answer to one that means nothing is a beep.
func (d *desktop) passMenuKey() {
	const (
		enter   = 36                    // kVK_Return
		control = 1 << 18               // NSEventModifierFlagControl
		others  = 1<<17 | 1<<19 | 1<<20 // Shift, Option, Command
	)
	runtime, err := purego.Dlopen("/usr/lib/libobjc.A.dylib", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	kind := objc.GetClass("WailsWebviewNSWindow")
	if err != nil || kind == 0 {
		fmt.Fprintf(d.stderr, "forge-dash-window: Control Return opens no menu over a text\n")
		return
	}
	var instead func(of objc.Class, name objc.SEL, does objc.IMP, types string) objc.IMP
	purego.RegisterLibFunc(&instead, runtime, "class_replaceMethod")
	keyCode, modifiers := objc.RegisterName("keyCode"), objc.RegisterName("modifierFlags")
	application.InvokeSync(func() {
		var was objc.IMP
		was = instead(kind, objc.RegisterName("keyDown:"), objc.NewIMP(func(window objc.ID, name objc.SEL, event objc.ID) {
			switch {
			case objc.Send[uint16](event, keyCode) == enter && objc.Send[uint](event, modifiers)&(control|others) == control:
				send(nsApp(), "sendAction:to:from:", objc.RegisterName("showContextMenuForSelection:"), objc.ID(0), window)
			case was != 0:
				_, _, _ = purego.SyscallN(uintptr(was), uintptr(window), uintptr(name), uintptr(event))
			}
		}), "v@:@")
	})
}
