package main

import (
	"slices"
	"testing"
)

// The names are those that WebView2 gave for a field, and for words that are marked.
func TestAMenuKeepsWhatIsDoneWithWords(t *testing.T) {
	line := offered{name: "other", line: true}
	names := func(names ...string) (items []offered) {
		for _, name := range names {
			if name == "" {
				items = append(items, line)
			} else {
				items = append(items, offered{name: name})
			}
		}
		return items
	}
	ofWords := func(name string) bool { return slices.Contains([]string{"undo", "cut", "copy", "paste"}, name) }
	for _, one := range []struct{ has, keeps []offered }{
		{names("print", "", "undo", "", "other", "", "cut", "copy", "print", "paste", "", "moreTools"), names("undo", "", "cut", "copy", "paste")},
		{names("copy", "copyLinkToHighlight", "print", "", "moreTools"), names("copy")},
		{names("", "copy", ""), names("copy")},
		{names("back", "reload", "", "saveAs"), nil},
		{nil, nil},
	} {
		var kept []offered
		for i, stay := range stays(one.has, ofWords) {
			if stay {
				kept = append(kept, one.has[i])
			}
		}
		if !slices.Equal(kept, one.keeps) {
			t.Errorf("%v keeps %v, not %v", one.has, kept, one.keeps)
		}
	}
}
