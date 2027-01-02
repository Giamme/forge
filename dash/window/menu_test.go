package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/url"
	"os"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// tried is a window on goos that is not there: what is done to it is noted.
type tried struct {
	*desktop
	mu     sync.Mutex
	did    []string
	screen view
}

func (w *tried) note(what string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.did = append(w.did, what)
}

// done is what was done to it since the last look.
func (w *tried) done() string {
	w.mu.Lock()
	defer w.mu.Unlock()
	did := strings.Join(w.did, " | ")
	w.did = nil
	return did
}

func tryDesktop(goos string) *tried {
	gone := &url.URL{Scheme: "http", Host: "127.0.0.1:1", RawQuery: "token=old"} // nothing answers there
	w := &tried{desktop: &desktop{goos: goos, link: gone, stderr: io.Discard, took: make(chan struct{}, 1), up: make(chan struct{})},
		screen: view{width: 1200, height: 800}}
	close(w.up)
	w.load = func(link *url.URL) {
		at := *link
		at.Scheme, at.Path, at.RawQuery = "", "", "" // the token is in no word of a test
		w.note("load " + strings.TrimPrefix(at.String(), "//"))
	}
	w.warn = func(what, why string) { w.note(what + ": " + why) }
	w.forward = func() {
		w.note("forward")
		w.desktop.mu.Lock()
		w.closed = false
		w.desktop.mu.Unlock()
	}
	w.allow = func(token string) {
		if token != "" {
			w.note("let forward by " + token)
		}
	}
	w.tell = func(script string) { w.note(script) }
	w.hide = func() {
		w.note("hide")
		w.desktop.mu.Lock()
		w.closed = true
		w.desktop.mu.Unlock()
	}
	w.end = func() { w.note("end") }
	w.look = func() view { return w.screen }
	w.onMain = func(do func()) { do() }
	w.paint = func(g ground) { w.note("paint " + g.Colour) }
	w.turn = func(g ground) {
		w.note(map[bool]string{true: "dark", false: "light"}[g.dark()] + map[bool]string{true: " as the system"}[g.System])
	}
	w.inDock = func(stands bool) {
		if w.goos == "darwin" {
			w.note(map[bool]string{true: "in the Dock", false: "out of the Dock"}[stands])
		}
	}
	w.ready.Do(func() {}) // the launcher knows already that the window is up
	return w
}

const (
	pageState = `forge:menu:{"can":["app","page","sidebar"],"shown":["sidebar"],"waiting":2}`
	askedQuit = `window.__forgeCommand && window.__forgeCommand({"kind":"quit"});`
	tellsPage = `location.href.startsWith("http://127.0.0.1:1/") && window.__forgeWindowState && window.__forgeWindowState(`
)

var pageItself = &application.OriginInfo{Origin: "http://127.0.0.1:8766/", IsMainFrame: true}

func TestEachItemOfTheMenuBarDoesOneThing(t *testing.T) {
	keys, titles := map[string]string{}, map[string]bool{}
	var walk func(menu string, items []menuEntry)
	walk = func(menu string, items []menuEntry) {
		for i, entry := range items {
			if entry.Title == "" {
				if i == 0 || i == len(items)-1 || items[i-1].Title == "" {
					t.Errorf("%s: a line at %d divides nothing", menu, i)
				}
				continue
			}
			does := 0
			for _, one := range []bool{entry.Role != "", entry.Command != nil, entry.Open != ""} {
				if one {
					does++
				}
			}
			if does != 1 {
				t.Errorf("%s, %s: does %d things", menu, entry.Title, does)
			}
			if _, known := roles[entry.Role]; entry.Role != "" && entry.Role != "about" && entry.Role != "recent" && !known {
				t.Errorf("%s, %s: no role %q", menu, entry.Title, entry.Role)
			}
			if entry.Open != "" && !strings.HasPrefix(entry.Open, "https://") {
				t.Errorf("%s, %s: opens %q", menu, entry.Title, entry.Open)
			}
			if other, taken := keys[entry.Keys]; entry.Keys != "" && taken {
				t.Errorf("%s has the keys of %s", entry.Title, other)
			}
			keys[entry.Keys] = entry.Title
			if titles[entry.Title] {
				t.Errorf("%s stands there twice", entry.Title)
			}
			titles[entry.Title] = true
		}
	}
	for _, menu := range menuEntries() {
		walk(menu.Title, menu.Items)
	}
	if len(keys) < 25 {
		t.Errorf("only %d keys", len(keys))
	}
}

// The library takes the keys as they are written, and an item waits for the page before it can be picked.
func TestTheMenuBarIsBuilt(t *testing.T) {
	w := tryDesktop("darwin")
	bar := w.menuBar()
	for _, menu := range menuEntries() {
		inside := bar.FindByLabel(menu.Title).GetSubmenu()
		for _, entry := range menu.Items {
			if entry.Title == "" || entry.Role == "services" {
				continue
			}
			item := inside.FindByLabel(entry.Title)
			if item == nil {
				t.Fatalf("%s has no %s", menu.Title, entry.Title)
			}
			if (item.GetAccelerator() == "") != (entry.Keys == "") {
				t.Errorf("%s: the keys %q came out as %q", entry.Title, entry.Keys, item.GetAccelerator())
			}
			if item.Enabled() != (entry.Command == nil && entry.Role != "recent") {
				t.Errorf("%s: enabled %v before the page is there", entry.Title, item.Enabled())
			}
		}
	}
}

func TestTheMenuBarGoesWithThePage(t *testing.T) {
	w := tryDesktop("darwin")
	bar := w.menuBar()
	stands := func(title string) string {
		for _, m := range w.items {
			if m.Title == title {
				state := "grey"
				if m.item.Enabled() {
					state = "on"
				}
				return m.item.Label() + ", " + state
			}
		}
		return "none"
	}
	expect := func(when string, want map[string]string) {
		t.Helper()
		for title, state := range want {
			if got := stands(title); got != state {
				t.Errorf("%s: %s, want %s", when, got, state)
			}
		}
	}
	if bar.FindByLabel("View") == nil {
		t.Fatal("no menu View")
	}
	expect("before the page is there", map[string]string{"New Chat": "New Chat, grey", "Show Sidebar": "Show Sidebar, grey", "Close Window": "Close Window, on"})

	w.hear(pageState, pageItself)
	expect("with the page", map[string]string{"New Chat": "New Chat, on", "Show Sidebar": "Hide Sidebar, on", "Show Drawer": "Show Drawer, grey",
		"What Waits for You": "What Waits for You, grey", "Enter Full Screen": "Enter Full Screen, on"})

	w.screen = view{fullscreen: true}
	w.track()
	expect("full screen", map[string]string{"Enter Full Screen": "Exit Full Screen, on"})
	w.screen = view{width: 1200, height: 800}
	w.track()
	expect("no more", map[string]string{"Enter Full Screen": "Enter Full Screen, on"})

	if w.mayClose() {
		t.Error("the window closes, although the app goes on")
	}
	w.showMenu()
	expect("with the window closed", map[string]string{"New Chat": "New Chat, on", "Home": "Home, on", "Settings…": "Settings…, on",
		"Show Sidebar": "Hide Sidebar, grey", "Close": "Close, grey", "Minimize": "Minimize, grey", "Close Window": "Close Window, grey",
		"Enter Full Screen": "Enter Full Screen, grey", "Zoom In": "Zoom In, grey"})

	w.setMenu(menuState{Can: []string{"app"}})
	expect("with the app's first steps in the window", map[string]string{"New Chat": "New Chat, grey", "Keyboard Shortcuts": "Keyboard Shortcuts, grey"})
	w.setMenu(menuState{})
	expect("while another page loads", map[string]string{"New Chat": "New Chat, grey"})
}

// Only the page itself says what becomes of the program and what the menu bar shows, which only a Mac has.
func TestAFrameSaysNothingForThePage(t *testing.T) {
	for _, c := range []struct {
		name, goos, message string
		from                *application.OriginInfo
	}{
		{"an extension's frame", "darwin", pageState, &application.OriginInfo{Origin: "http://sketch.localhost:8766/"}},
		{"nobody", "darwin", pageState, nil},
		{"on Linux", "linux", pageState, pageItself},
		{"not JSON", "darwin", "forge:menu:page", pageItself},
		{"fewer than nothing", "darwin", `forge:menu:{"can":["app"],"waiting":-1}`, pageItself},
		{"too long", "darwin", `forge:menu:{"can":["app"],"shown":["` + strings.Repeat("a", maxMenuMessage) + `"]}`, pageItself},
	} {
		w := tryDesktop(c.goos)
		w.hear(c.message, c.from)
		if w.there() {
			t.Errorf("%s was heard", c.name)
		}
	}

	frame := &application.OriginInfo{Origin: "http://sketch.localhost:8766/"}
	for word, does := range map[string]string{wordFront: "forward", wordQuit: "end", wordTook: "", wordStart: ""} {
		w := tryDesktop("darwin")
		w.starter = starter{Program: "/no/forge-dash"}
		w.hear(word, frame)
		if got := w.done(); got != "" || len(w.took) != 0 {
			t.Errorf("%s of an extension's frame did %q", word, got)
		}
		w.hear(word, pageItself)
		if word == wordTook && len(w.took) != 1 {
			t.Error("the page took Quit, and nobody heard it")
		}
		if got := w.done(); word != wordStart && got != does || word == wordStart && got == "" {
			t.Errorf("%s of the page did %q", word, got)
		}
	}
	w := tryDesktop("windows") // where nobody says which frame it was
	w.hear(wordQuit, nil)
	if got := w.done(); got != "end" {
		t.Errorf("Quit on Windows did %q", got)
	}
}

func TestACommandOfTheMenuBarRunsInThePage(t *testing.T) {
	w := tryDesktop("darwin")
	w.hear(pageState, pageItself)
	w.command(json.RawMessage(`{"kind":"new-chat"}`))
	const ran = `window.__forgeCommand && window.__forgeCommand({"kind":"new-chat"});`
	if got := w.done(); got != ran {
		t.Errorf("did %q", got)
	}
	w.mayClose()
	w.done()
	w.command(json.RawMessage(`{"kind":"new-chat"}`))
	if got := w.done(); got != "forward | "+ran {
		t.Errorf("with the window closed: did %q", got)
	}
}

func TestTheDockSaysHowManyWait(t *testing.T) {
	for n, want := range map[int]string{0: "", 1: "1", 99: "99", 100: "99+"} {
		if got := badgeText(n); got != want {
			t.Errorf("%d: %q", n, got)
		}
	}
	for n, want := range map[int]string{1: "1 thing waits for you", 12: "12 things wait for you"} {
		if got := waitingWords(n); got != want {
			t.Errorf("%d: %q", n, got)
		}
	}
	w := tryDesktop("windows") // where the button in the taskbar says it
	w.hear(`forge:menu:{"can":["app"],"waiting":3}`, nil)
	if w.menu.Waiting != 3 {
		t.Errorf("Windows was told that 3 wait, and has %d", w.menu.Waiting)
	}
}

// On a Mac the window closes alone, as long as there is an app that goes on behind it.
func TestAClosedWindowLeavesTheProgram(t *testing.T) {
	w := tryDesktop("darwin")
	w.hear(pageState, pageItself)
	if w.mayClose() || w.done() != "hide" {
		t.Error("the program did not go on without its window")
	}
	w.hear(`forge:menu:{"stopped":true}`, pageItself)
	if got := w.done(); got != "end" {
		t.Errorf("the app stopped behind a closed window: %q", got)
	}

	w = tryDesktop("darwin")
	w.hear(`forge:menu:{"stopped":true}`, pageItself)
	if got := w.done(); got != "" {
		t.Errorf("the app stopped behind an open window, which has something to say then: %q", got)
	}
	if w.mayClose() {
		t.Error("the window closed by itself: on a Mac the program would go on")
	}
	if !waitFor(func() bool { return w.done() == "end" }) {
		t.Error("with no app behind it, the program went on when its window closed")
	}

	for _, goos := range []string{"linux", "windows"} {
		w = tryDesktop(goos)
		if !w.mayClose() || w.done() != "" {
			t.Errorf("%s: the window does not close", goos)
		}
	}
}

// Quit is the page's to answer, on a Mac: it asks first when something runs. A page that says nothing does not keep the
// window open, and the second press of an impatient hand asks nothing twice.
func TestQuitAsksThePage(t *testing.T) {
	w := tryDesktop("darwin")
	w.hear(pageState, pageItself)
	if w.mayQuit() || w.mayQuit() {
		t.Fatal("the program ended without a word to the page")
	}
	if !waitFor(func() bool { return w.done() == askedQuit }) {
		t.Fatal("the page was not asked")
	}
	w.took <- struct{}{}
	if !waitFor(func() bool { return !w.asking.Load() }) {
		t.Fatal("it still asks")
	}
	if got := w.done(); got != "" {
		t.Errorf("the page took care of it, and yet: %q", got)
	}

	w.took <- struct{}{} // too late an answer to the question before
	w.askQuit(20 * time.Millisecond)
	if got := w.done(); got != askedQuit+" | end" {
		t.Errorf("a page that says nothing: %q", got)
	}

	if w = tryDesktop("darwin"); !w.mayQuit() {
		t.Error("the program waits for a page that is not there")
	}
	if w = tryDesktop("linux"); !w.mayQuit() {
		t.Error("the program waits, on Linux")
	}
	w = tryDesktop("darwin")
	w.hear(pageState, pageItself)
	w.leaving.Store(true)
	if !w.mayQuit() || !w.mayClose() {
		t.Error("it asks again on its way out")
	}
}

// A program that is told to end by a signal ends, and nobody is asked; the second signal waits for nothing.
func TestASignalEndsTheWindowWithoutAQuestion(t *testing.T) {
	w := tryDesktop("darwin")
	w.hear(pageState, pageItself)
	signals := make(chan os.Signal, 2)
	go w.heedSignals(signals, func() { w.note("at once") })
	for _, want := range []string{"end", "at once"} {
		signals <- syscall.SIGTERM
		if got := ""; !waitFor(func() bool { got += w.done(); return got == want }) {
			t.Errorf("after a signal: %q, not %q", got, want)
		}
	}
}

// The side buttons of a mouse do what Back and Forward of the menu bar do.
func TestSideButtonsAreTheMenusBackAndForward(t *testing.T) {
	commands := map[string]string{}
	for _, menu := range menuEntries() {
		for _, entry := range menu.Items {
			var command bytes.Buffer
			if entry.Command != nil && json.Compact(&command, entry.Command) == nil {
				commands[entry.Title] = command.String()
			}
		}
	}
	if commands["Back"] != backCommand || commands["Forward"] != forwardCommand {
		t.Errorf("the menu has %s and %s", commands["Back"], commands["Forward"])
	}
}
