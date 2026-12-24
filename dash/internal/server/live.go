package server

import (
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
//
// and takes {forge: 'links'} from it, to show for a moment where its links are. What such a page says is as
// little to be trusted as the page.

//go:embed live.js
var liveScript string

// pageStart is what a page may begin with before its first element that says something: what goes after it is
// in the head, before any script of the page's own.
var pageStart = regexp.MustCompile(`(?is)^\x{FEFF}?(?:\s+|<!--.*?-->|<!doctype\b[^>]*>|<(?:html|head)\b(?:"[^"]*"|'[^']*'|[^'">])*>)*`)

// withLive puts the script at the head of a page.
func withLive(page []byte) []byte { return atHead(page, "<script>"+liveScript+"</script>") }

// atHead puts script elements at the head of a page.
func atHead(page []byte, scripts string) []byte {
	at := len(pageStart.Find(page))
	return slices.Concat(page[:at], []byte(scripts), page[at:])
}
