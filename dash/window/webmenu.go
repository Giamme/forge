package main

// The page lets its webview open a menu in a field and on words that are marked (dash/web/src/lib/own-mouse.ts). On a Mac and
// on Windows that is the menu of a browser: it offers to copy a link that leads back to the marked words, at an address that
// only this computer knows, to print the page, to import passwords. trimMenu takes out what is a browser's.

// offered is an item of the menu, by the name that the webview has for it, or the line between two groups of items.
type offered struct {
	name string
	line bool
}

// stays says of each item whether it stays, given which names do. Two groups of what stays keep one line between them.
func stays(items []offered, may func(name string) bool) []bool {
	stay := make([]bool, len(items))
	line, any := -1, false // the last line since something stayed, and whether anything has
	for i, item := range items {
		switch {
		case item.line:
			line = i
		case may(item.name):
			if any && line >= 0 {
				stay[line] = true
			}
			stay[i], line, any = true, -1, true
		}
	}
	return stay
}
