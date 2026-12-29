package extensions

import (
	"fmt"
	"regexp"
	"unicode/utf8"
)

// What the app says of an extension stands among its own words: the question before a command runs, a note, a card. So
// the extension's part of it has no letter that nobody sees and that changes how the rest shows: none that steers a
// terminal, none that turns the order of the letters around it. The page's own rule (web/src/lib/hidden.ts) knows more
// letters that do not show, and writes their numbers where a text is read before it runs.
var turning = regexp.MustCompile(`[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\x{202a}-\x{202e}\x{2066}-\x{2069}]`)

// steady is a text without them.
func steady(text string) string { return turning.ReplaceAllString(text, "") }

// unsteady adds to problems each text in a manifest that has one.
func unsteady(value any, path string, problems *[]Problem) {
	switch v := value.(type) {
	case string:
		if found := turning.FindString(v); found != "" {
			letter, _ := utf8.DecodeRuneInString(found)
			*problems = append(*problems, Problem{File: ManifestName, Field: path,
				Problem: fmt.Sprintf("it has the letter %U, which does not show and changes how the words around it do", letter),
				Fix:     "take it out"})
		}
	case []any:
		for i, item := range v {
			unsteady(item, pointer(path, i), problems)
		}
	case map[string]any:
		for _, key := range sortedKeys(v) {
			unsteady(v[key], pointer(path, key), problems)
		}
	}
}
