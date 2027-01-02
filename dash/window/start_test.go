package main

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

// fakeVariable has the test binary stand in for forge-dash: it says what `forge dash open` says in that case.
const fakeVariable = "FORGE_DASH_WINDOW_FAKE"

// fakes are what it stands in for on one system alone, by the value of fakeVariable.
var fakes = map[string]func(){}

func TestMain(m *testing.M) {
	switch os.Getenv(fakeVariable) {
	case "":
		os.Exit(m.Run())
	case "opens":
		if strings.Join(os.Args[1:], " ") == "--version" {
			fmt.Println("forge-dash 0.24 (commit 0dc45de3)")
			return
		}
		link := "http://127.0.0.1:8766/?token=abc_DEF-123"
		if folder := filepath.Base(os.Args[len(os.Args)-1]); len(os.Args) == 5 {
			if folder == "ada" {
				fmt.Fprintln(os.Stderr, "forge dash: error: /home/ada holds all that is yours")
				os.Exit(3)
			}
			link += "#/projects/" + strings.ReplaceAll(folder, " ", "-")
		}
		fmt.Println("Welcome to this shell")
		fmt.Println("forge dash: " + link)
	case "refuses":
		fmt.Fprintln(os.Stderr, "forge dash: something before it")
		fmt.Fprintln(os.Stderr, "forge dash: error: the running app has 2 terminals open")
		os.Exit(3)
	case "says nothing":
		os.Exit(1)
	case "looks at its display":
		fmt.Println(canShow())
	case "hangs":
		time.Sleep(time.Minute)
	default:
		fakes[os.Getenv(fakeVariable)]()
	}
}

func fakeStarter(t *testing.T, does string) starter {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv(fakeVariable, does)
	return starter{Program: self}
}

func TestTheAppIsStartedForItsLink(t *testing.T) {
	link, err := fakeStarter(t, "opens").open(os.Stderr)
	if err != nil || link.String() != "http://127.0.0.1:8766/?token=abc_DEF-123" {
		t.Fatalf("got %v, %v", link, err)
	}
	if got := versionOf(fakeStarter(t, "opens").Program); got != "0.24" {
		t.Errorf("its version: %q", got)
	}
	if got := versionOf(filepath.Join(t.TempDir(), "gone")); got != "" {
		t.Errorf("the version of nothing: %q", got)
	}
}

func TestAnAppThatDoesNotStartSaysWhy(t *testing.T) {
	for does, want := range map[string]string{
		"refuses":      "the running app has 2 terminals open",
		"says nothing": "it ended with exit status 1",
	} {
		if _, err := fakeStarter(t, does).open(os.Stderr); err == nil || err.Error() != want {
			t.Errorf("%s: %v", does, err)
		}
	}
	if _, err := (starter{}).open(os.Stderr); err == nil {
		t.Error("an app that nobody named was started")
	}
	gone := filepath.Join(t.TempDir(), "forge-dash")
	if _, err := (starter{Program: gone, bare: true}).open(os.Stderr); err == nil || err.Error() != "it is no longer at "+gone {
		t.Errorf("gone: %v", err)
	}
	s := fakeStarter(t, "hangs")
	if _, err := runOpen([]string{s.Program}, os.Environ(), 200*time.Millisecond); err == nil || err.Error() != "it gave no answer for 200ms" {
		t.Errorf("hangs: %v", err)
	}
}

// What opens the window by its icon finds how in what the last `forge dash open` left.
func TestTheStarterIsKept(t *testing.T) {
	path := filepath.Join(t.TempDir(), startFile)
	if s, err := readStarter(path); err == nil {
		t.Errorf("read from nothing: %+v", s)
	}
	want := starter{Program: "/f/forge-dash", Env: map[string]string{"PATH": "/usr/bin"}}
	if err := writeJSON(path, want); err != nil {
		t.Fatal(err)
	}
	want.bare = true
	if got, err := readStarter(path); err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, %v", got, err)
	}
	for _, kept := range []string{`{}`, `[]`, `{"program": ""}`, `not json`} {
		if err := os.WriteFile(path, []byte(kept), 0o600); err != nil {
			t.Fatal(err)
		}
		if s, err := readStarter(path); err == nil {
			t.Errorf("%s: read as %+v", kept, s)
		}
	}
}

// What is let go of on the icon opens in the app: as it starts, in one that runs, and of several the last one shows. One that
// the app does not take is told of, and the app opens all the same.
func TestFoldersAreOpenedWithTheApp(t *testing.T) {
	refused := "The folder was not opened: /home/ada holds all that is yours. | "
	app := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	defer app.Close()
	for _, one := range []struct {
		folders       []string
		starts, there string
	}{
		{[]string{"/work/shop"}, "load 127.0.0.1:8766#/projects/shop", "load 127.0.0.1:8766#/projects/shop"},
		{[]string{"/work/shop", "/home/ada", "/work/my notes"}, refused + "load 127.0.0.1:8766#/projects/my-notes", refused + "load 127.0.0.1:8766#/projects/my-notes"},
		{[]string{"/home/ada"}, refused + "load 127.0.0.1:8766", strings.TrimSuffix(refused, " | ")},
	} {
		w := tryDesktop("linux")
		w.starter = fakeStarter(t, "opens")
		w.openFolders(one.folders)
		if got := w.done(); got != one.starts {
			t.Errorf("%q, with no app: did %q", one.folders, got)
		}
		w.link, _ = url.Parse(app.URL + "/?token=new")
		w.openFolders(one.folders)
		if got := w.done(); got != one.there {
			t.Errorf("%q, with an app that runs: did %q", one.folders, got)
		}
	}

	// They wait for an app that does not start until it does.
	w := tryDesktop("linux")
	w.starter = fakeStarter(t, "refuses")
	w.openFolders([]string{"/work/shop"})
	w.done()
	w.starter = fakeStarter(t, "opens")
	w.startAgain()
	if got := w.done(); !strings.HasSuffix(got, "load 127.0.0.1:8766#/projects/shop") {
		t.Errorf("once it starts: did %q", got)
	}
}

func TestThePinnedButtonOpensTheApp(t *testing.T) {
	if err := fakeStarter(t, "opens").openWindow(io.Discard); err != nil {
		t.Errorf("it did not open: %v", err)
	}
	if err := fakeStarter(t, "refuses").openWindow(io.Discard); err == nil || err.Error() != "the running app has 2 terminals open" {
		t.Errorf("refused: %v", err)
	}
	if err := (starter{Program: filepath.Join(t.TempDir(), "gone")}).openWindow(io.Discard); err == nil || !strings.HasPrefix(err.Error(), "it is no longer at ") {
		t.Errorf("gone: %v", err)
	}
}

// From the Dock the person's shell starts the app: a program there has none of its settings. A window from a terminal has them.
func TestTheShellStartsTheAppFromTheDock(t *testing.T) {
	zsh, app := "/bin/zsh", "/Users/ada/My Tools/forge-dash"
	if os.PathSeparator != '/' {
		zsh, app = `C:\zsh.exe`, "C:/forge-dash"
	}
	got := starter{Program: app, bare: true}.throughShell(zsh)
	if want := []string{zsh, "-l", "-i", "-c", "'" + app + "' open --no-browser --keep"}; !reflect.DeepEqual(got, want) {
		t.Errorf("got %q", got)
	}
	for name, got := range map[string][]string{
		"from a terminal": starter{Program: app}.throughShell(zsh),
		"no shell":        starter{Program: app, bare: true}.throughShell(""),
		"a quote in it":   starter{Program: "/x'; rm -rf y/forge-dash", bare: true}.throughShell(zsh),
		"a backslash":     starter{Program: `/x\y/forge-dash`, bare: true}.throughShell(zsh),
		"a shell's name":  starter{Program: app, bare: true}.throughShell("zsh"),
	} {
		if got != nil {
			t.Errorf("%s: %q", name, got)
		}
	}
}

func TestTheStarterIsWhatTheLauncherSays(t *testing.T) {
	env := map[string]string{"FORGE_DASH_PROGRAM": "/f/forge-dash", "FORGE_DASH_VERSION": "0.24", "FORGE_DASH_PORT": "9123", "PATH": "/usr/bin",
		"FORGE_DASH_TOKEN": "secret", "ANTHROPIC_API_KEY": "secret"}
	got := starterOf(func(name string) string { return env[name] })
	want := starter{Program: "/f/forge-dash", Version: "0.24", Env: map[string]string{"FORGE_DASH_PORT": "9123", "PATH": "/usr/bin"}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v", got)
	}
}

// The window brings a stopped app back, and the page hears why when that does not work.
func TestTheWindowStartsTheAppAgain(t *testing.T) {
	w := tryDesktop("linux")
	w.startAgain()
	if got := w.done(); got != "" {
		t.Errorf("a window that does not know the app's program did %q", got)
	}
	w.starter = fakeStarter(t, "opens")
	w.startAgain()
	if got := w.done(); got != "load 127.0.0.1:8766" {
		t.Errorf("did %q", got)
	}
	for range 2 { // the second time says it again: the page waits for a word
		w.starter = fakeStarter(t, "refuses")
		w.startAgain()
		if got := w.done(); !strings.HasSuffix(got, `"canStart":true,"notStarted":"the running app has 2 terminals open"});`) {
			t.Errorf("did %q", got)
		}
	}

	// An app that is back already, with the sign-in this window has, is left as it is. One with another sign-in is not: it
	// started anew, and gives this window its new link.
	app := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/app/health" || r.Header.Get("X-Forge-Dash-Token") != "new" {
			w.WriteHeader(http.StatusUnauthorized)
		}
	}))
	defer app.Close()
	w.starter = fakeStarter(t, "opens")
	for token, does := range map[string]bool{"new": false, "old": true} {
		w.link, _ = url.Parse(app.URL + "/?token=" + token)
		w.startAgain()
		if got := w.done(); strings.Contains(got, "load ") != does {
			t.Errorf("an app that runs, asked with the %s token: did %q", token, got)
		}
	}
	// One that was only slow to answer has the sign-in that it had: its page stays, with what the person is at in it.
	w.link, _ = url.Parse("http://127.0.0.1:8766/?token=abc_DEF-123")
	w.startAgain()
	if got := w.done(); strings.Contains(got, "load ") {
		t.Errorf("an app that was slow to answer: did %q", got)
	}
}

// A press on the icon while the program runs brings the window, and the app where that has stopped, also under a window that is there.
func TestThePressedIconBringsTheApp(t *testing.T) {
	app := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	defer app.Close()
	for _, one := range []struct {
		closed, stopped bool
		does            string
	}{
		{false, true, "load 127.0.0.1:8766"},
		{true, true, "forward | load 127.0.0.1:8766"},
		{true, false, "forward"},
		{false, false, ""},
	} {
		w := tryDesktop("darwin")
		w.closed, w.starter = one.closed, fakeStarter(t, "opens")
		if !one.stopped {
			w.link, _ = url.Parse(app.URL + "/?token=new")
		}
		w.reopened()
		if got := w.done(); got != one.does {
			t.Errorf("closed %v, stopped %v: did %q", one.closed, one.stopped, got)
		}
	}
}
