package extensions

import (
	"io/fs"
	"testing"
)

func TestTheBuiltInExtensionsPassTheCheckWithNoWarning(t *testing.T) {
	entries, err := fs.ReadDir(BuiltInFS(), ".")
	if err != nil || len(entries) == 0 {
		t.Fatalf("no built-in extension: %v", err)
	}
	for _, entry := range entries {
		sub, _ := fs.Sub(BuiltInFS(), entry.Name())
		m, problems := Check(sub, "")
		if m == nil || len(problems) > 0 {
			t.Errorf("%s: %v", entry.Name(), problems)
			continue
		}
		if m.ID != entry.Name() {
			t.Errorf("%s has the id %s", entry.Name(), m.ID)
		}
		if warnings := Warnings(sub, m); len(warnings) > 0 {
			t.Errorf("%s: %v", entry.Name(), warnings)
		}
		// Every action of a built-in one says rightly whether it changes something.
		for name, a := range m.Actions {
			if verdict, words := Judge(a.Run); (verdict == VerbChanges) != a.Changes || verdict == VerbUnknown {
				t.Errorf("%s: %s runs %q (%d), changes %v", entry.Name(), name, words, verdict, a.Changes)
			}
		}
	}
}
