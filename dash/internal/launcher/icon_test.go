package launcher

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/browser"
)

// fakeIcon does with --icon as the app's window does. The icon is a file in the state folder.
func fakeIcon() int {
	at, what := filepath.Join(os.Args[2], "Forge.app"), os.Args[4]
	switch what {
	case "add":
		if os.Getenv("FORGE_DASH_FAKE_ICON_WHY") != "" {
			os.Stderr.WriteString("forge-dash-window: " + os.Getenv("FORGE_DASH_FAKE_ICON_WHY") + "\n")
			return 1
		}
		_ = os.WriteFile(at, []byte(os.Getenv("FORGE_DASH_PROGRAM")+" "+os.Getenv("FORGE_DASH_VERSION")), 0o600)
	case "remove":
		_ = os.Remove(at)
	}
	if !exists(at) {
		at = ""
	}
	_ = json.NewEncoder(os.Stdout).Encode(map[string]string{"at": at})
	return 0
}

// iconTry is a computer whose window of the app is fakeIcon.
func iconTry(t *testing.T) (o Options, icon string, said *bytes.Buffer) {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("FORGE_DASH_WINDOW", self)
	t.Setenv("FORGE_DASH_FAKE_WINDOW", "icon")
	said = &bytes.Buffer{}
	state := t.TempDir()
	return Options{StateDir: state, Self: "/opt/forge/forge-dash", Version: "0.25", Stdout: said, Stderr: said}, filepath.Join(state, "Forge.app"), said
}

func TestTheIconIsAddedAndTakenAway(t *testing.T) {
	o, at, said := iconTry(t)
	if code := PutIcon(o); code != ExitOK || !strings.Contains(said.String(), "and opens by its icon: "+at) {
		t.Fatalf("exit %d, %s", code, said)
	}
	// What it opens is this program, as `forge dash open` would.
	if kept, _ := os.ReadFile(at); string(kept) != "/opt/forge/forge-dash 0.25" {
		t.Errorf("it opens %q", kept)
	}
	if icon, err := FindIcon(t.Context(), o); err != nil || icon != (Icon{At: at, OS: runtime.GOOS}) {
		t.Errorf("it is at %+v, %v", icon, err)
	}
	said.Reset()
	o.Remove = true
	if code := PutIcon(o); code != ExitOK || !strings.Contains(said.String(), "any more") {
		t.Fatalf("exit %d, %s", code, said)
	}
	said.Reset()
	o.JSON = true
	if code := PutIcon(o); code != ExitOK || said.String() != `{"at":"","os":"`+runtime.GOOS+`"}`+"\n" {
		t.Errorf("exit %d, %s", code, said)
	}
}

// `forge dash install` comes again with every update. Who took the icon away in between has said what they want.
func TestAnIconThatWasTakenAwayStaysAway(t *testing.T) {
	o, at, said := iconTry(t)
	o.Once = true
	if code := PutIcon(o); code != ExitOK || !exists(at) || said.Len() == 0 {
		t.Fatalf("exit %d, %s", code, said)
	}
	said.Reset()
	o.Version = "0.26"
	if code := PutIcon(o); code != ExitOK || said.Len() > 0 {
		t.Errorf("exit %d, %s", code, said)
	}
	if kept, _ := os.ReadFile(at); string(kept) != "/opt/forge/forge-dash 0.26" {
		t.Errorf("the update left it at %q", kept)
	}
	_ = os.Remove(at)
	if code := PutIcon(o); code != ExitOK || exists(at) || said.Len() > 0 {
		t.Errorf("exit %d, it is back: %v, %s", code, exists(at), said)
	}
	o.Once = false
	if code := PutIcon(o); code != ExitOK || !exists(at) {
		t.Errorf("asked for, it did not come: exit %d, %s", code, said)
	}
}

func TestWhyThereIsNoIcon(t *testing.T) {
	o, _, said := iconTry(t)
	t.Setenv("FORGE_DASH_FAKE_ICON_WHY", "there is another Forge in /Applications")
	if code := PutIcon(o); code != ExitState || !strings.Contains(said.String(), "error: there is another Forge in /Applications") {
		t.Errorf("exit %d, %s", code, said)
	}
	if exists(filepath.Join(o.StateDir, iconRecord)) {
		t.Error("one that did not come is on record")
	}

	// Without the window, or without a desktop, there is nothing to open: a word for who asks, and none for the installer.
	for why, env := range map[string]map[string]string{
		"`forge dash install` fetches it": {"DISPLAY": ":0"},
		"there is no desktop here":        {},
	} {
		machine := browser.This("linux")
		machine.Getenv = func(name string) string { return env[name] }
		o.Machine, o.Once = &machine, false
		said.Reset()
		if code := PutIcon(o); code != ExitState || !strings.Contains(said.String(), why) {
			t.Errorf("exit %d, %s", code, said)
		}
		if icon, err := FindIcon(t.Context(), o); err != nil || icon.At != "" || icon.OS != "linux" || !strings.Contains(icon.None, why) {
			t.Errorf("Settings hear %+v, %v", icon, err)
		}
		said.Reset()
		o.Once = true
		if code := PutIcon(o); code != ExitOK || said.Len() > 0 {
			t.Errorf("exit %d, %s", code, said)
		}
	}
}
