package main

import "github.com/ebitengine/purego/objc"

// dropped are the files that were dragged last: the system keeps what a drag brought until the next one.
func (d *desktop) dropped() []string {
	var paths []string
	d.onMain(func() {
		const drag = "Apple CFPasteboard drag" // NSPasteboardNameDrag
		board := send(class("NSPasteboard"), "pasteboardWithName:", nsString(drag))
		addresses := send(board, "readObjectsForClasses:options:", send(class("NSArray"), "arrayWithObject:", class("NSURL")), objc.ID(0))
		for i := range objc.Send[uint](addresses, objc.RegisterName("count")) {
			address := send(addresses, "objectAtIndex:", i)
			if !objc.Send[bool](address, objc.RegisterName("isFileURL")) {
				continue
			}
			// A drag can name a file by its number on the disk.
			if path := goString(send(send(address, "filePathURL"), "path")); path != "" {
				paths = append(paths, path)
			}
		}
	})
	return paths
}

// watchDrags is for Linux, where nothing is left of a drag once it is over.
func (d *desktop) watchDrags() {}
