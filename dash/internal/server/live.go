package server

import (
	"bytes"
	_ "embed"
	"regexp"
	"slices"
)

// A page of the project that a frame shows (~project-dark/ and ~project-light/) is out of its extension's sight:
// the frame's origin is opaque, so the page around it cannot see where a link in it went. The script in live.js
// has the page tell it, with window.parent.postMessage:
//
//	{forge: 'page', path, title}   the page that shows now, by its path in the project's folders
//	{forge: 'away', href}          a link out of them was pressed; it is not followed
//	{forge: 'press'}               a press on nothing that answers
//	{forge: 'escape'}              Escape, which the page had no use for
//	{forge: 'go', path, way, …}    a link that says how it goes was pressed, and it is not followed: see 'moves'
//
// and takes from it
//
//	{forge: 'links'}               to show for a moment where its links are
//	{forge: 'wear', words}         what the root of the page wears, [{name, value}]: a class or a data- attribute, as a
//	                               script of the product sets one for the dark. A frame that is called "wears " and that
//	                               list as JSON has it from its first picture on
//	{forge: 'moves', all}          to leave the links that say how they go (data-motion and the like, or all of
//	                               them) to the page around it: before it is told so, it follows them itself
//	{forge: 'scroll', x, y}        to be scrolled that far
//	{forge: 'from', boxes, time, ease}  to have what was on the page before move from its box there
//
// What such a page says is as little to be trusted as the page.

//go:embed live.js
var liveScript string

// withLive puts the script at the head of a page.
func withLive(page []byte) []byte { return atHead(page, "<script>"+liveScript+"</script>") }

// atHead puts script elements at the head of a page, before any script of the page's own.
func atHead(page []byte, scripts string) []byte {
	at := headAt(page)
	return slices.Concat(page[:at], []byte(scripts), page[at:])
}

// headAt is where the head of a page begins: after its spaces, comments and doctype, and the tags of <html> and <head>.
// It reads them as browsers do, or a page could hide a script of its own there, which a browser runs first. So it goes
// no further than what everybody reads alike: a tag with an odd attribute comes after the scripts, and a browser gives
// the attributes of <html> to the page all the same.
func headAt(page []byte) int {
	at := 0
	if mark := []byte("\uFEFF"); bytes.HasPrefix(page, mark) {
		at = len(mark)
	}
	for {
		more := len(pageStart.Find(page[at:])) + comment(page[at:])
		if more == 0 {
			return at
		}
		at += more
	}
}

// pageStart is one of them. A doctype ends at its first ">", whatever stands in it.
var pageStart = regexp.MustCompile(`(?i)^(?:\s+|<!doctype[^>]*>|<(?:html|head)(?:\s+[a-z][a-z0-9:_-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=\x60]+))?)*\s*>)`)

// comment is the length of the comment that page begins with, 0 when it begins with none or with one that never ends. The
// first "-->" ends it, also one that shares its dashes with the start (<!-->), and so does "--!>".
func comment(page []byte) int {
	if !bytes.HasPrefix(page, []byte("<!--")) {
		return 0
	}
	length := 0
	for end, from := range map[string]int{"-->": len("<!"), "--!>": len("<!--")} {
		if i := bytes.Index(page[from:], []byte(end)); i >= 0 && (length == 0 || from+i+len(end) < length) {
			length = from + i + len(end)
		}
	}
	return length
}
