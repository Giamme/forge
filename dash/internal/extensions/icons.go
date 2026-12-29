package extensions

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"regexp"
	"slices"
	"strings"
)

// iconsJSON are the names of the app's own icons, written from the page's (web/src/lib/bridge-api.test.ts).
//
//go:embed icons.json
var iconsJSON []byte

// IconNames are the names of the kit's icons (kit/icons.js), which a manifest, a menu, a header's key and a
// page's <fd-icon> take.
var IconNames = kitIcons()

func kitIcons() []string {
	text, err := fs.ReadFile(Kit, "icons.js")
	if err != nil {
		panic(err)
	}
	var names []string
	for _, m := range regexp.MustCompile(`(?m)^  '([a-z0-9-]+)': '`).FindAllSubmatch(text, -1) {
		names = append(names, string(m[1]))
	}
	slices.Sort(names)
	return names
}

// knownIcon says whether the app draws an icon by that name: one of the kit's, or one of its own, which are
// the names a manifest had before the kit brought icons.
func knownIcon(name string) bool {
	if _, found := slices.BinarySearch(IconNames, name); found {
		return true
	}
	var own []string
	_ = json.Unmarshal(iconsJSON, &own)
	return slices.Contains(own, name)
}

// iconWarnings are the icons the manifest names that the app has none for: it draws a puzzle piece there.
func iconWarnings(m *Manifest) []Problem {
	var out []Problem
	look := func(at, name string) {
		if name == "" || strings.HasSuffix(name, ".svg") || knownIcon(name) {
			return
		}
		fix := "forge dash ext schema lists the names, under icons; the name of an .svg file in the folder works too"
		if near := nearIcons(name); len(near) > 0 {
			fix = fmt.Sprintf("there is %s; %s", strings.Join(near, ", "), fix)
		}
		out = append(out, Problem{File: ManifestName, Field: at + "/icon", Problem: fmt.Sprintf("there is no icon named %q", name), Fix: fix})
	}
	if m.App != nil {
		look("/app", m.App.Icon)
	}
	for i, p := range m.Panels {
		look(pointer("/panels", i), p.Icon)
	}
	for i, c := range m.Chats {
		look(pointer("/chats", i), c.Icon)
	}
	for i, p := range m.Pieces {
		look(pointer("/pieces", i), p.Icon)
	}
	return out
}

// nearIcons are up to five names that share a word with one that is not there, those that begin with it first.
func nearIcons(name string) []string {
	var first, after []string
	for _, word := range strings.Split(name, "-") {
		if len(word) < 3 {
			continue
		}
		for _, icon := range IconNames {
			switch words := strings.Split(icon, "-"); {
			case slices.Contains(first, icon) || slices.Contains(after, icon):
			case words[0] == word:
				first = append(first, icon)
			case slices.Contains(words, word):
				after = append(after, icon)
			}
		}
	}
	near := append(first, after...)
	return near[:min(5, len(near))]
}
