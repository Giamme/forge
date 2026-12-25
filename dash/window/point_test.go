package main

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestAFileIsShownWhereItLies(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	name := "50% off: it's mine.svg"
	if os.PathSeparator == '\\' {
		name = "50% off, it's mine.svg" // Windows has no colon in a name
	}
	logo := filepath.Join(home, name)
	if err := os.WriteFile(logo, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name, message, shows, answers string
		fails                         error
	}{
		{"a file", `forge:show:KEY7:3:` + logo, logo, `{"kind":"shown","id":"3"}`, nil},
		{"in the home folder", `forge:show:KEY7:4:~/` + name, logo, `{"kind":"shown","id":"4"}`, nil},
		{"the home folder", `forge:show:KEY7:5:~`, home, `{"kind":"shown","id":"5"}`, nil},
		{"one that went", `forge:show:KEY7:6:` + filepath.Join(home, "gone.svg"), "", `{"kind":"shown","id":"6","why":"gone"}`, nil},
		{"one that is nowhere", `forge:show:KEY7:7:` + name, "", `{"kind":"shown","id":"7","why":"gone"}`, nil},
		{"somebody else's home", `forge:show:KEY7:8:~ada/x`, "", `{"kind":"shown","id":"8","why":"gone"}`, nil},
		{"with nobody to show it", `forge:show:KEY7:9:` + logo, logo, `{"kind":"shown","id":"9","why":"none"}`, errors.New("no file manager")},
	} {
		w := tryDesktop("darwin")
		w.key = "KEY7"
		shown := ""
		w.point = func(path string) error { shown = path; return c.fails }
		w.hear(c.message, pageItself)
		if did := w.done(); did != answersPage+c.answers+`);` {
			t.Errorf("%s: %s", c.name, did)
		}
		if shown != c.shows {
			t.Errorf("%s: shows %q, want %q", c.name, shown, c.shows)
		}
	}
}

func TestOnlyThePageHasAFileShown(t *testing.T) {
	w := tryDesktop("darwin")
	w.key = "KEY7"
	w.point = func(path string) error { t.Errorf("somebody else has %s shown", path); return nil }
	here := t.TempDir()
	w.hear(`forge:show:KEY8:1:`+here, pageItself)
	w.hear(`forge:show:1:`+here, pageItself)
	w.hear(`forge:show:KEY7:1:`+here, nil) // a frame, on a Mac
	w.hear(`forge:show:KEY7:`+here[:1], pageItself)
	w.key = ""
	w.hear(`forge:show::1:`+here, pageItself)
	if did := w.done(); did != "" {
		t.Errorf("an answer: %s", did)
	}
}
