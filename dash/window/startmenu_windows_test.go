package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// readShortcut reads a shortcut as the scripts of Windows do.
func readShortcut(t *testing.T, at string) []string {
	t.Helper()
	cmd := exec.Command("powershell", "-NoProfile", "-Command",
		"$l = (New-Object -ComObject WScript.Shell).CreateShortcut($env:SHORTCUT); $l.TargetPath; $l.Arguments; $l.IconLocation; $l.Description")
	cmd.Env = append(os.Environ(), "SHORTCUT="+at)
	out, err := cmd.Output()
	if err != nil {
		t.Fatal(err)
	}
	return strings.Split(strings.TrimSpace(strings.ReplaceAll(string(out), "\r", "")), "\n")
}

func TestTheShortcutOpensTheApp(t *testing.T) {
	state, folder := filepath.Join(t.TempDir(), "with a space"), t.TempDir()
	t.Setenv(applicationsVariable, folder)
	if err := addIcon(state, starter{}); err != nil {
		t.Fatal(err)
	}
	at := filepath.Join(folder, "Forge.lnk")
	if got := iconAt(state); got != at {
		t.Fatalf("it is at %q", got)
	}
	program, _ := os.Executable()
	got := readShortcut(t, at)
	want := []string{program, `--state "` + state + `" --start`, program + ",-3", tagline}
	if len(got) != len(want) || !strings.EqualFold(got[0], want[0]) || got[1] != want[1] || got[2] != want[2] || got[3] != want[3] {
		t.Errorf("it has %q, not %q", got, want)
	}

	// The same again leaves it as it is, and an app from elsewhere gets a shortcut of its own.
	before, _ := os.Stat(at)
	if err := addIcon(state, starter{}); err != nil {
		t.Fatal(err)
	}
	if after, _ := os.Stat(at); !after.ModTime().Equal(before.ModTime()) {
		t.Error("it was written again")
	}
	other := t.TempDir()
	if err := addIcon(other, starter{}); err != nil {
		t.Fatal(err)
	}
	if got := iconAt(other); got != filepath.Join(folder, "Forge Dashboard.lnk") {
		t.Errorf("the other one is at %q", got)
	}
	if err := addIcon(t.TempDir(), starter{}); err == nil {
		t.Error("a third one took the place of another")
	}
	if err := removeIcon(state); err != nil || iconAt(state) != "" || iconAt(other) == "" {
		t.Errorf("one was taken out: %q, %q, %v", iconAt(state), iconAt(other), err)
	}
}
