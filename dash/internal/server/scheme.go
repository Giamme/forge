package server

import (
	"bytes"
	"regexp"
)

// A frame shows a project's page in the dark or in the light by its address: ~project-dark/ and
// ~project-light/ serve the files of ~project/ as a browser that prefers that scheme takes them. The
// browser itself has no such switch for a sandboxed frame: the page in it follows the system's setting,
// whatever the frame around it says. What a page links by a relative address comes the same way.

// mostSchemed is the most a file may weigh to be read for its scheme.
const mostSchemed = 4 << 20

var schemed = map[string]bool{".html": true, ".css": true, ".svg": true, ".js": true, ".mjs": true}

var (
	prefers    = regexp.MustCompile(`(?i)prefers-color-scheme\s*:\s*(dark|light)`)
	usesScheme = regexp.MustCompile(`(?i)\bcolor-scheme\s*:\s*(?:(?:only|dark|light)\s+)*(?:only|dark|light)\b`)
	metaScheme = regexp.MustCompile(`(?i)<meta\b[^>]*\bcolor-scheme\b[^>]*>`)
	itsContent = regexp.MustCompile(`(?i)\bcontent\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)`)
)

// inScheme writes a page or a stylesheet for one scheme: the questions it asks about it are answered (by one
// that always holds, or never), and where it can be shown in both, it is shown in this one.
func inScheme(data []byte, scheme string) []byte {
	data = prefers.ReplaceAllFunc(data, func(m []byte) []byte {
		if bytes.EqualFold(prefers.FindSubmatch(m)[1], []byte(scheme)) {
			return []byte("min-width:0")
		}
		return []byte("max-width:0")
	})
	one := func(m []byte) bool { return bytes.Contains(bytes.ToLower(m), []byte(scheme)) }
	data = usesScheme.ReplaceAllFunc(data, func(m []byte) []byte {
		if !one(m) {
			return m
		}
		return []byte("color-scheme:only " + scheme)
	})
	return metaScheme.ReplaceAllFunc(data, func(m []byte) []byte {
		if said := itsContent.Find(m); said == nil || !one(said) {
			return m
		}
		return itsContent.ReplaceAll(m, []byte(`content="only `+scheme+`"`))
	})
}
