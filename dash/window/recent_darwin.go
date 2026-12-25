package main

import (
	"slices"

	"github.com/ebitengine/purego/objc"
)

// keepRecent gives the system the folders that Forge had open last, the one of now first. The Dock lists them in the menu of
// Forge's icon. The caller is on the main thread.
func keepRecent(roots []string) {
	documents := send(class("NSDocumentController"), "sharedDocumentController")
	var known []string
	had := send(documents, "recentDocumentURLs")
	for i := range objc.Send[int](had, objc.RegisterName("count")) {
		known = append(known, goString(send(send(had, "objectAtIndex:", i), "path")))
	}
	if slices.Equal(known, roots) {
		return
	}
	send(documents, "clearRecentDocuments:", objc.ID(0)) // one that was taken off the list in the app goes here too
	for _, root := range slices.Backward(roots) {
		send(documents, "noteNewRecentDocumentURL:", send(class("NSURL"), "fileURLWithPath:isDirectory:", nsString(root), true))
	}
}
