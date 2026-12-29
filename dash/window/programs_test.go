package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// tryIcon has the program do what with the icon of state's app, and answers where it is then.
func tryIcon(t *testing.T, what, state string) string {
	t.Helper()
	var said, wrong bytes.Buffer
	if code := runIcon(what, state, starter{Program: "/f/forge-dash", Version: "0.24"}, &said, &wrong); code != exitOK {
		t.Fatalf("%s: exit %d, %s", what, code, wrong.String())
	}
	var answer struct {
		At *string `json:"at"`
	}
	if err := json.Unmarshal(said.Bytes(), &answer); err != nil || answer.At == nil {
		t.Fatalf("%s: %q, %v", what, said.String(), err)
	}
	return *answer.At
}

func TestTheIconComesAndGoes(t *testing.T) {
	state, folder := t.TempDir(), t.TempDir()
	t.Setenv(applicationsVariable, folder)
	t.Setenv("XDG_DATA_HOME", folder)
	if at := tryIcon(t, iconWhere, state); at != "" {
		t.Errorf("before anybody added it, it is at %s", at)
	}
	added := tryIcon(t, iconAdd, state)
	if _, err := os.Stat(added); err != nil || !strings.HasPrefix(added, folder) {
		t.Fatalf("it is at %q, %v", added, err)
	}
	// The app that it opens is started as whoever added it says, and an update of this program is seen.
	self, _ := os.Executable()
	if s, err := readStarter(filepath.Join(state, startFile)); err != nil || s.Program != "/f/forge-dash" || s.Window != self {
		t.Errorf("it starts %+v, %v", s, err)
	}
	for _, what := range []string{iconWhere, iconAdd} {
		if at := tryIcon(t, what, state); at != added {
			t.Errorf("%s: it is at %q now", what, at)
		}
	}
	// A desktop on Linux has one entry for each name, whatever it starts.
	if runtime.GOOS != "linux" {
		if at := tryIcon(t, iconWhere, t.TempDir()); at != "" {
			t.Errorf("the icon of another app is %s", at)
		}
	}
	for range 2 {
		if at := tryIcon(t, iconRemove, state); at != "" {
			t.Errorf("taken out, it is at %s", at)
		}
	}
	if at := tryIcon(t, iconAdd, state); at != added {
		t.Errorf("added again, it is at %q", at)
	}
}

func TestTheIconKeepsHowTheAppWasStartedLast(t *testing.T) {
	state := t.TempDir()
	path := filepath.Join(state, startFile)
	last := starter{Program: "/f/forge-dash", Env: map[string]string{"FORGE_DASH_PORT": "9000"}}
	if err := writeJSON(path, last); err != nil {
		t.Fatal(err)
	}
	// `forge dash icon` knows less of it than the `forge dash open` before, but where the window is.
	for _, window := range []string{"", "/f/forge-dash-window"} {
		if err := keepStarter(state, starter{Program: "/f/forge-dash", Window: window}); err != nil {
			t.Fatal(err)
		}
		if s, err := readStarter(path); err != nil || s.Env["FORGE_DASH_PORT"] != "9000" || s.Window != window {
			t.Errorf("%+v, %v", s, err)
		}
	}
	if err := keepStarter(state, starter{Program: "/new/forge-dash"}); err != nil {
		t.Fatal(err)
	}
	if s, err := readStarter(path); err != nil || s.Program != "/new/forge-dash" {
		t.Errorf("%+v, %v", s, err)
	}
}

func TestTheIconTakesOneOfThreeWords(t *testing.T) {
	var said, wrong bytes.Buffer
	if code := runIcon("away", t.TempDir(), starter{}, &said, &wrong); code != exitUsage || !strings.Contains(wrong.String(), "add, remove or where") {
		t.Errorf("exit %d, %s", code, wrong.String())
	}
}
