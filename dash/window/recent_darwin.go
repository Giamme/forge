package main

import "github.com/ebitengine/purego/objc"

const keepsRecent = true

// The system's list of what a program had open last. The caller is on the main thread.

func recentDocuments() objc.ID {
	return send(class("NSDocumentController"), "sharedDocumentController")
}

func knownRecent() (roots []string) {
	known := send(recentDocuments(), "recentDocumentURLs")
	for i := range objc.Send[int](known, objc.RegisterName("count")) {
		roots = append(roots, goString(send(send(known, "objectAtIndex:", i), "path")))
	}
	return roots
}

func forgetRecent() { send(recentDocuments(), "clearRecentDocuments:", objc.ID(0)) }

func noteRecent(root string) {
	send(recentDocuments(), "noteNewRecentDocumentURL:", send(class("NSURL"), "fileURLWithPath:isDirectory:", nsString(root), true))
}
