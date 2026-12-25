package main

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestReadLinkTakesTheLaunchersLink(t *testing.T) {
	for _, raw := range []string{
		"http://127.0.0.1:8766/?token=abc_DEF-123\n",
		"http://127.0.0.1:41234/?token=abc#/runs/forge-x-1\r\n",
		"http://127.0.0.1:8766/?token=abc&extensions=off#/extensions/manage\n",
		"http://127.0.0.1:8766/?token=abc", // no newline: the pipe closed after it
	} {
		link, err := readLink(strings.NewReader(raw))
		if err != nil {
			t.Fatalf("%q: %v", raw, err)
		}
		if got := origin(link); !strings.HasPrefix(got, "http://127.0.0.1:") || strings.Contains(got, "token") {
			t.Errorf("%q: origin %q", raw, got)
		}
	}
}

func TestReadLinkRefusesAnyOtherAddress(t *testing.T) {
	for _, raw := range []string{
		"",
		"\n",
		"https://127.0.0.1:8766/?token=abc",     // the app serves plain http on loopback
		"http://localhost:8766/?token=abc",      // the launcher writes the address
		"http://127.0.0.2:8766/?token=abc",      // not this machine's loopback the app listens on
		"http://example.com/?token=abc",         // another site
		"http://127.0.0.1/?token=abc",           // no port
		"http://127.0.0.1:0/?token=abc",         // no port
		"http://127.0.0.1:70000/?token=abc",     // no port
		"http://127.0.0.1:8766/",                // no token
		"http://127.0.0.1:8766/?token=",         // no token
		"http://127.0.0.1:8766/app?token=abc",   // not the app's page
		"http://u:p@127.0.0.1:8766/?token=abc",  // a user name
		"http://127.0.0.1:8766/?token=a b",      // a space
		"javascript:alert(1)//127.0.0.1:8766/?", // not http
		"file:///tmp/open.html",
	} {
		if _, err := readLink(strings.NewReader(raw)); err == nil {
			t.Errorf("%q: read as the app's link", raw)
		}
	}
	long := "http://127.0.0.1:8766/?token=" + strings.Repeat("a", maxLink)
	if _, err := readLink(strings.NewReader(long)); err == nil {
		t.Error("a link longer than maxLink was read")
	}
}

func TestReadLinkReadsOneLine(t *testing.T) {
	link, err := readLink(strings.NewReader("http://127.0.0.1:8766/?token=abc\nhttp://example.com/\n"))
	if err != nil || link.Host != "127.0.0.1:8766" {
		t.Fatalf("got %v, %v", link, err)
	}
}

func TestSizeKeepsWhatTheWindowClosedWith(t *testing.T) {
	dir := t.TempDir()
	if got := loadSize(dir); got != (windowSize{Width: defaultWidth, Height: defaultHeight}) {
		t.Fatalf("first size: %+v", got)
	}
	want := windowSize{Width: 1280, Height: 800, Maximised: true, Ground: ground{Colour: "#ebeeeb", System: true}}
	if err := want.save(dir); err != nil {
		t.Fatal(err)
	}
	if got := loadSize(dir); got != want {
		t.Fatalf("got %+v, want %+v", got, want)
	}
	info, err := os.Stat(filepath.Join(dir, sizeFile))
	if err != nil {
		t.Fatal(err)
	}
	if mode := info.Mode().Perm(); mode&0o077 != 0 && os.PathSeparator == '/' {
		t.Errorf("the size file is %v: others can read it", mode)
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 {
		t.Errorf("left behind: %v", entries)
	}
}

func TestSizeOutOfReachGivesWayToTheFirstSize(t *testing.T) {
	dir := t.TempDir()
	for _, data := range []string{`{"width": 10, "height": 20}`, `{"width": 99999, "height": 900}`, `{"ground": {"colour": "red"}}`, `not json`, `[]`} {
		if err := os.WriteFile(filepath.Join(dir, sizeFile), []byte(data), 0o600); err != nil {
			t.Fatal(err)
		}
		got := loadSize(dir)
		if got.Width < minWidth || got.Width > maxSide || got.Height < minHeight || got.Height > maxSide {
			t.Errorf("%s: %+v", data, got)
		}
		if got.Ground != (ground{}) {
			t.Errorf("%s: a ground that is no colour: %+v", data, got.Ground)
		}
	}
}

func TestLoadScriptKnowsTheAppsOrigin(t *testing.T) {
	script := loadScript(`http://127.0.0.1:8766`, true, "linux")
	for _, want := range []string{`location.origin !== "http://127.0.0.1:8766"`, `"linux" !== "darwin"`,
		"wails:event:emit:" + eventHome, "wails:event:emit:" + eventClose, "getElementById(\"root\")"} {
		if !strings.Contains(script, want) {
			t.Errorf("the load script has no %q:\n%s", want, script)
		}
	}
	if !strings.Contains(script, `"linux" === "linux" ? "wails:event:emit:`+eventMove+`" : "wails:drag"`) {
		t.Errorf("the strip does not move the window:\n%s", script)
	}
	if strings.Contains(script, "__APP__") || strings.Contains(script, "__OS__") {
		t.Errorf("a placeholder is left:\n%s", script)
	}
	// A value is a string literal, whatever it holds.
	if odd := loadScript(`http://x"</script>`, true, "linux"); !strings.Contains(odd, `"http://x\"\u003c/script\u003e"`) {
		t.Errorf("not escaped:\n%s", odd)
	}
}

func TestStateScriptTellsThePage(t *testing.T) {
	got := stateScript(windowState{Maximised: true}, "http://127.0.0.1:8765/")
	if got != `location.href.startsWith("http://127.0.0.1:8765/") && window.__forgeWindowState && window.__forgeWindowState({"maximised":true,"fullscreen":false});` {
		t.Errorf("got %s", got)
	}
}

// Where the desktop draws an edge beside the window, the page draws none in it.
func TestThePageHearsThatTheWindowHasAnEdge(t *testing.T) {
	w := tryDesktop("linux")
	w.framed.Store(true)
	w.track()
	if got := w.done(); got != tellsPage+`{"maximised":false,"fullscreen":false,"framed":true});` {
		t.Errorf("told %q", got)
	}
}

// A window that another one covers says so to the page once, and again when it is back.
func TestThePageHearsThatAnotherWindowIsInFront(t *testing.T) {
	w := tryDesktop("linux")
	w.track()
	w.done()
	for _, behind := range []bool{true, false} {
		w.setBehind(behind)
		want := ""
		if behind {
			want = `,"behind":true`
		}
		if got := w.done(); got != tellsPage+`{"maximised":false,"fullscreen":false`+want+`});` {
			t.Errorf("behind %v: told %q", behind, got)
		}
		w.setBehind(behind)
		if got := w.done(); got != "" {
			t.Errorf("behind %v: told twice: %q", behind, got)
		}
	}
}

func TestSmokeScriptsUseThePagesButtons(t *testing.T) {
	if !strings.Contains(pageCheckScript("windows"), `[data-window-control="close"]`) {
		t.Error("the page check on Windows does not look for the page's buttons")
	}
	if strings.Contains(pageCheckScript("darwin"), "data-window-control") {
		t.Error("the page check on macOS looks for buttons the page leaves to the system")
	}
	if !strings.Contains(maximiseScript("linux"), `[data-window-control="maximise"]`) ||
		!strings.Contains(maximiseScript("darwin"), "dblclick") {
		t.Error("the smoke run does not maximise the way a person would")
	}
	if !strings.Contains(searchScript("linux"), "ctrlKey: true") || !strings.Contains(searchScript("darwin"), "metaKey: true") {
		t.Error("the smoke run does not search by the key that the system has for it")
	}
}

func TestUsage(t *testing.T) {
	var stderr bytes.Buffer
	if code := run([]string{}, strings.NewReader(""), io.Discard, &stderr); code != exitUsage {
		t.Errorf("no --state: exit %d", code)
	}
	stderr.Reset()
	dir := t.TempDir()
	t.Setenv(bundledVariable, "1") // on a Mac this program would go on from a bundle, and it is the tests
	if code := run([]string{"--state", dir}, strings.NewReader("http://example.com/\n"), io.Discard, &stderr); code != exitUsage {
		t.Errorf("another site's link: exit %d", code)
	}
	if !strings.Contains(stderr.String(), "not one forge-dash makes") {
		t.Errorf("stderr: %s", stderr.String())
	}
}

func TestWriteJSONIsWhole(t *testing.T) {
	path := filepath.Join(t.TempDir(), "ready.json")
	if err := writeJSON(path, map[string]int{"pid": 42}); err != nil {
		t.Fatal(err)
	}
	var got map[string]int
	data, _ := os.ReadFile(path)
	if json.Unmarshal(data, &got) != nil || got["pid"] != 42 {
		t.Errorf("got %s", data)
	}
}

// macOS keeps its frame: a frameless macOS window has no close, minimise or zoom buttons, and the page draws its own only on
// Linux and Windows. And Linux has one that is an edge and nothing else (drawFrame).
func TestFramelessOnlyWhereTheSystemDrawsTheEdgeAnyway(t *testing.T) {
	for goos, want := range map[string]bool{"darwin": false, "linux": false, "windows": true} {
		if got := frameless(goos); got != want {
			t.Errorf("frameless(%q) = %v, want %v", goos, got, want)
		}
	}
}
