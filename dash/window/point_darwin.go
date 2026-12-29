package main

import "github.com/wailsapp/wails/v3/pkg/application"

// pointAt has the Finder show it. The Finder says nothing of what became of it.
func (d *desktop) pointAt(path string) error {
	application.InvokeSync(func() {
		at := send(class("NSArray"), "arrayWithObject:", send(class("NSURL"), "fileURLWithPath:", nsString(path)))
		send(send(class("NSWorkspace"), "sharedWorkspace"), "activateFileViewerSelectingURLs:", at)
	})
	return nil
}
