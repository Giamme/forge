package main

import "github.com/ebitengine/purego/objc"

// rect is AppKit's NSRect: a place counted from the bottom left.
type rect struct{ X, Y, Width, Height float64 }

// down is r as Wails counts places: from the top of the first screen, which is this high.
func (r rect) down(high float64) area {
	return area{int(r.X), int(high - r.Y - r.Height), int(r.Width), int(r.Height)}
}

// screens are the Mac's, the one with the menu bar first. Wails knows them only once it runs, and the window is made before.
func (d *desktop) screens() []screen {
	var all []screen
	d.onMain(func() {
		list := send(class("NSScreen"), "screens")
		var high float64
		for i := range objc.Send[uint](list, objc.RegisterName("count")) {
			one := send(list, "objectAtIndex:", i)
			whole, free := objc.Send[rect](one, objc.RegisterName("frame")), objc.Send[rect](one, objc.RegisterName("visibleFrame"))
			if i == 0 {
				high = whole.Height
			}
			all = append(all, screen{whole.down(high), free.down(high)})
		}
	})
	return all
}
