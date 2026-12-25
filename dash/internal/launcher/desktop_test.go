package launcher

import (
	"bufio"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/browser"
)

// fakeWindow stands in for forge-dash-window (the test binary started with FORGE_DASH_FAKE_WINDOW): it
// writes the arguments and the line it was given to FORGE_DASH_FAKE_WINDOW_SAW, then, by mode, says it
// is up (ready), fails with a word of its own (fail), or says nothing (hang).
func fakeWindow(mode string) int {
	if mode == "icon" {
		return fakeIcon()
	}
	line, _ := bufio.NewReader(os.Stdin).ReadString('\n')
	saw := map[string]any{"args": os.Args[1:], "stdin": strings.TrimRight(line, "\n")}
	for _, name := range []string{"PROGRAM", "VERSION", "FORGE", "PORT", "READONLY"} {
		saw[name] = os.Getenv("FORGE_DASH_" + name)
	}
	if data, err := json.Marshal(saw); err == nil {
		_ = os.WriteFile(os.Getenv("FORGE_DASH_FAKE_WINDOW_SAW"), data, 0o600)
	}
	ready := ""
	for i, arg := range os.Args {
		if arg == "--ready-file" && i+1 < len(os.Args) {
			ready = os.Args[i+1]
		}
	}
	switch mode {
	case "ready":
		fmt.Fprintln(os.Stderr, "forge-dash-window: the app is up")
		_ = os.WriteFile(ready, []byte(fmt.Sprintf(`{"pid":%d}`, os.Getpid())), 0o600)
		return 0
	case "fail":
		fmt.Fprintln(os.Stderr, "**** FATAL ****")
		fmt.Fprintln(os.Stderr, "forge-dash-window: the window needs GTK 4 and WebKitGTK 6.0")
		fmt.Fprintln(os.Stderr, "****")
		return 1
	}
	time.Sleep(time.Minute)
	return 0
}

type windowTry struct {
	said    string
	saw     map[string]any // what the window was given; nil when it was not started
	started []string       // what was started after it (a browser)
	state   string
}

const link = "http://127.0.0.1:8766/?token=secret-token-value#/runs/0123456789ab"

// tryWindow runs show with the test binary as the app's window, in mode, and a machine that starts no
// browser but notes the try.
func tryWindow(t *testing.T, mode string, o Options) windowTry {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	saw := filepath.Join(t.TempDir(), "saw.json")
	t.Setenv("FORGE_DASH_WINDOW", self)
	t.Setenv("FORGE_DASH_FAKE_WINDOW", mode)
	t.Setenv("FORGE_DASH_FAKE_WINDOW_SAW", saw)
	t.Setenv("FORGE_DASH_CHROME", "")
	wait := browser.DesktopWait
	browser.DesktopWait = 2 * time.Second
	t.Cleanup(func() { browser.DesktopWait = wait })

	var try windowTry
	machine := browser.This(runtime.GOOS)
	machine.Start = func(argv []string, _ bool) error {
		try.started = append(try.started, strings.Join(argv, " "))
		return nil
	}
	var said strings.Builder
	o.StateDir = t.TempDir()
	o.Stderr = &said
	o.Machine = &machine
	o.show(link)
	try.said = said.String()
	try.state = o.StateDir
	if data, err := os.ReadFile(saw); err == nil {
		if err := json.Unmarshal(data, &try.saw); err != nil {
			t.Fatal(err)
		}
	}
	return try
}

// The app opens in its own window first. The window gets the link on its standard input: a command line
// can be read by every user of the machine.
func TestOpenShowsTheAppInItsOwnWindow(t *testing.T) {
	try := tryWindow(t, "ready", Options{})
	if try.saw == nil {
		t.Fatal("the window was not started")
	}
	if try.saw["stdin"] != link {
		t.Errorf("the window read %q, want the link", try.saw["stdin"])
	}
	args := fmt.Sprint(try.saw["args"])
	if strings.Contains(args, "secret-token-value") {
		t.Errorf("the token is on the command line: %s", args)
	}
	if !strings.Contains(args, "--state "+try.state) || !strings.Contains(args, "--ready-file") {
		t.Errorf("the window was given %s", args)
	}
	if len(try.started) > 0 || try.said != "" {
		t.Errorf("a browser was started too (%q), or the launcher said %q", try.started, try.said)
	}
	if matches, _ := filepath.Glob(filepath.Join(try.state, "window-*.ready")); len(matches) > 0 {
		t.Errorf("the ready file was left: %q", matches)
	}
	if info, err := os.Stat(filepath.Join(try.state, browser.WindowLog)); err != nil || info.Mode().Perm()&0o077 != 0 && runtime.GOOS != "windows" {
		t.Errorf("the window's log: %v %v", info, err)
	}
}

// The window hears how this launch starts the app: it brings the app back with it when it has stopped.
func TestTheWindowHearsHowTheAppIsStarted(t *testing.T) {
	for _, c := range []struct {
		o    Options
		want map[string]string
	}{
		{Options{Self: "/opt/forge/dash/bin/forge-dash", Version: "0.24"},
			map[string]string{"PROGRAM": "/opt/forge/dash/bin/forge-dash", "VERSION": "0.24", "FORGE": "", "PORT": "", "READONLY": ""}},
		{Options{Self: "/f/forge-dash", Version: "dev", Forge: "/f", Port: 9123, ReadOnly: true},
			map[string]string{"PROGRAM": "/f/forge-dash", "VERSION": "dev", "FORGE": "/f", "PORT": "9123", "READONLY": "1"}},
	} {
		t.Setenv("FORGE_DASH_FORGE", "")
		t.Setenv("FORGE_DASH_PORT", "")
		t.Setenv("FORGE_DASH_READONLY", "")
		try := tryWindow(t, "ready", c.o)
		for name, want := range c.want {
			if try.saw[name] != want {
				t.Errorf("FORGE_DASH_%s: %v, want %q", name, try.saw[name], want)
			}
		}
	}
}

// A window that fails says why, in its own words, and the app opens in a browser instead.
func TestAWindowThatFailsGivesWayToABrowser(t *testing.T) {
	try := tryWindow(t, "fail", Options{})
	want := "the app's window did not open (the window needs GTK 4 and WebKitGTK 6.0): opening a Chrome window instead"
	if !strings.Contains(try.said, want) {
		t.Errorf("said %q, want %q", try.said, want)
	}
	if len(try.started) == 0 {
		t.Error("no browser was started after it")
	}
}

// A window that says nothing is stopped, and the app opens in a browser instead.
func TestAWindowThatSaysNothingIsStopped(t *testing.T) {
	try := tryWindow(t, "hang", Options{})
	if !strings.Contains(try.said, "the app's window did not open (it did not show the app in 2s") {
		t.Errorf("said %q", try.said)
	}
	if len(try.started) == 0 {
		t.Error("no browser was started after it")
	}
}

// --tab, FORGE_DASH_BROWSER=tab and FORGE_DASH_BROWSER=chrome leave the app's window out.
func TestTheWindowIsLeftOutWhenABrowserIsAskedFor(t *testing.T) {
	for _, c := range []struct {
		name, setting string
		tab           bool
	}{{"--tab", "", true}, {"tab", "tab", false}, {"chrome", "Chrome", false}} {
		t.Run(c.name, func(t *testing.T) {
			t.Setenv("FORGE_DASH_BROWSER", c.setting)
			try := tryWindow(t, "ready", Options{Tab: c.tab || TabWanted(false)})
			if try.saw != nil {
				t.Errorf("the window was started")
			}
			if len(try.started) == 0 {
				t.Error("no browser was started")
			}
		})
	}
}

func TestTheWindowIsFoundBesideTheApp(t *testing.T) {
	dir := t.TempDir()
	self := filepath.Join(dir, "forge-dash")
	window := filepath.Join(dir, browser.WindowProgram(runtime.GOOS))
	machine := browser.This(runtime.GOOS)
	env := map[string]string{"DISPLAY": ":0"}
	machine.Getenv = func(name string) string { return env[name] }
	if found, err := machine.FindWindow(self); found != "" || err != nil {
		t.Fatalf("found %q (%v) with no window there", found, err)
	}
	if err := os.WriteFile(window, nil, 0o700); err != nil {
		t.Fatal(err)
	}
	if found, err := machine.FindWindow(self); found != window || err != nil {
		t.Fatalf("found %q (%v), want %q", found, err, window)
	}
	if runtime.GOOS == "linux" {
		delete(env, "DISPLAY")
		if found, _ := machine.FindWindow(self); found != "" {
			t.Errorf("found %q with no display", found)
		}
	}
	env["FORGE_DASH_WINDOW"] = filepath.Join(dir, "nowhere")
	if _, err := machine.FindWindow(self); err != browser.ErrNoWindow {
		t.Errorf("a FORGE_DASH_WINDOW that names nothing: %v", err)
	}
}
