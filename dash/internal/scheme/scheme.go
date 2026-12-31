// Package scheme writes a page or a stylesheet as somebody sees it who prefers the dark, or the light.
package scheme

import (
	"bytes"
	"regexp"
)

var (
	prefers    = regexp.MustCompile(`(?i)prefers-color-scheme\s*:\s*(dark|light)`)
	usesScheme = regexp.MustCompile(`(?i)\bcolor-scheme\s*:\s*(?:(?:only|dark|light)\s+)*(?:only|dark|light)\b`)
	metaScheme = regexp.MustCompile(`(?i)<meta\b[^>]*\bcolor-scheme\b[^>]*>`)
	itsContent = regexp.MustCompile(`(?i)\bcontent\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)`)
)

// In writes a page or a stylesheet for one scheme: the questions it asks about it are answered (by one
// that always holds, or never), and where it can be shown in both, it is shown in this one.
func In(data []byte, scheme string) []byte {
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
