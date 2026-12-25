package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestTheEntryNamesTheProgramAndHowItStarts(t *testing.T) {
	got := string(entry("/opt/forge/forge-dash-window", "/home/ada/.local/state/forge/dash", "/home/ada/.local/state/forge/dash/forge.png", false))
	want := `[Desktop Entry]
Type=Application
Name=Forge
Comment=Your AI agents at work: plan, watch, review
Icon=/home/ada/.local/state/forge/dash/forge.png
TryExec=/opt/forge/forge-dash-window
Exec="/opt/forge/forge-dash-window" --state "/home/ada/.local/state/forge/dash" --start %F
StartupWMClass=forge-dash
StartupNotify=true
SingleMainWindow=true
Categories=Development;
Keywords=agent;ai;claude;codex;run;terminal;
NoDisplay=true
`
	if got != want {
		t.Errorf("got\n%s", got)
	}
	// A path can have anything in it. What is quoted is read twice: as the entry's value, and then as a word of a command.
	got = string(entry("/a b/$HOME/`x`/50%/\"q\"/back\\slash/window", "/two\nlines", "/x\\y.png", true))
	for _, line := range []string{
		`Exec="/a b/\\$HOME/\\` + "`x\\\\`" + `/50%%/\\"q\\"/back\\\\slash/window" --state "/two\nlines" --start %F`,
		`TryExec=/a b/$HOME/` + "`x`" + `/50%/"q"/back\\slash/window`,
		`Icon=/x\\y.png`,
	} {
		if !strings.Contains(got, "\n"+line+"\n") {
			t.Errorf("no line %s in\n%s", line, got)
		}
	}
}

func TestTheEntryStandsAmongThePersonsOwn(t *testing.T) {
	env := map[string]string{"HOME": "/home/ada"}
	getenv := func(name string) string { return env[name] }
	if got := dataFolder(getenv); got != "/home/ada/.local/share" {
		t.Error(got)
	}
	env["XDG_DATA_HOME"] = "data" // no whole path: the specification has it ignored
	if got := dataFolder(getenv); got != "/home/ada/.local/share" {
		t.Error(got)
	}
	env["XDG_DATA_HOME"] = "/data"
	if got := dataFolder(getenv); got != "/data" {
		t.Error(got)
	}
}

func TestTheEntryIsWrittenOnceWithWhatItLeadsTo(t *testing.T) {
	state, data := t.TempDir(), t.TempDir()
	t.Setenv("XDG_DATA_HOME", data)
	w := tryDesktop("linux")
	w.o.stateDir, w.starter = state, starter{Program: "/opt/forge/forge-dash"}
	w.goByName()
	at := filepath.Join(data, "applications", "io.github.giamme.forge.desktop")
	written, err := os.ReadFile(at)
	if err != nil || !strings.Contains(string(written), ` --state "`+state+`" --start %F`) {
		t.Fatalf("%v\n%s", err, written)
	}
	if picture, err := os.ReadFile(filepath.Join(state, "forge.png")); err != nil || len(picture) != len(icon) {
		t.Errorf("the icon: %v", err)
	}
	if s, err := readStarter(filepath.Join(state, startFile)); err != nil || s.Program != "/opt/forge/forge-dash" {
		t.Errorf("how it starts: %+v, %v", s, err)
	}

	// A desktop reads all entries anew when one of them changes, so the next window leaves it as it is.
	before := time.Now().Add(-time.Hour).Truncate(time.Second)
	_ = os.Chtimes(at, before, before)
	w.goByName()
	if info, err := os.Stat(at); err != nil || !info.ModTime().Equal(before) {
		t.Errorf("it was written again: %v", err)
	}
	if left, _ := filepath.Glob(filepath.Join(data, "applications", "*")); len(left) != 1 {
		t.Errorf("it left behind %v", left)
	}

	// Once the person wants it on the list of programs, the windows that follow leave it there.
	if err := addIcon(state, w.starter); err != nil || iconAt(state) != at {
		t.Fatalf("it is listed at %q, %v", iconAt(state), err)
	}
	w.goByName()
	if iconAt(state) != at {
		t.Error("the next window took it off the list")
	}
	if err := removeIcon(state); err != nil || iconAt(state) != "" {
		t.Errorf("it is still listed at %q, %v", iconAt(state), err)
	}
	if now, _ := os.ReadFile(at); string(now) != string(written) {
		t.Errorf("a window without it on the list has\n%s", now)
	}
}
