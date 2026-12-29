package main

import (
	"io"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"
)

// The page that the window has while the app starts holds everything that it needs, and may ask for nothing.
func TestTheWindowsOwnPageKeepsToItself(t *testing.T) {
	opens := map[string]string{"darwin": "forge dash open", "linux": "forge dash open", "windows": "forge.cmd dash open"}
	for goos, moves := range map[string]string{"darwin": "wails:drag:doubleclick", "linux": eventMove, "windows": eventMaximise} {
		w := tryDesktop(goos)
		w.size.Ground = ground{Colour: "#101820"}
		answer := httptest.NewRecorder()
		w.serveOpening(answer, httptest.NewRequest("GET", ownAddress(goos), nil))
		page := answer.Body.String()
		for _, part := range []string{`data-os="` + goos + `"`, `data-dark="true"`, "--ground: #101820;", "<code>" + opens[goos] + "</code>", "say('" + wordStart + "')", strings.TrimSuffix(moves, "maximise")} {
			if !strings.Contains(page, part) {
				t.Errorf("%s: the page has no %q", goos, part)
			}
		}
		if left := regexp.MustCompile(`__[A-Z_]+__`).FindString(page); left != "" {
			t.Errorf("%s: %s is in the page as it is", goos, left)
		}
		if policy := answer.Header().Get("Content-Security-Policy"); !strings.HasPrefix(policy, "default-src 'none';") {
			t.Errorf("%s: the page may ask for something: %q", goos, policy)
		}
		if asked := regexp.MustCompile(`(?i)https?://|@import|url\(|\ssrc=|\shref=`).FindString(page); asked != "" {
			t.Errorf("%s: the page asks for something: %q", goos, asked)
		}
		answer = httptest.NewRecorder()
		w.serveOpening(answer, httptest.NewRequest("GET", ownAddress(goos)+"wails/runtime.js", nil))
		if answer.Code != 404 {
			t.Errorf("%s: another address was answered with %d", goos, answer.Code)
		}
	}
}

// The app's page hears since when the window has had the mark, once.
func TestTheAppsPageGoesOnWithTheMark(t *testing.T) {
	w := tryDesktop("linux")
	w.link, _ = url.Parse("http://127.0.0.1:8766/?token=abc&extensions=off#/runs/7")
	if got := w.address(); got != w.link.String() {
		t.Errorf("a window that opens on the app goes to %q", got)
	}
	before := time.Now().UnixMilli()
	w.serveOpening(httptest.NewRecorder(), httptest.NewRequest("GET", ownAddress("linux"), nil))
	at, err := url.Parse(w.address())
	if err != nil {
		t.Fatal(err)
	}
	since, _ := strconv.ParseInt(at.Query().Get("opening"), 10, 64)
	if since < before || since > time.Now().UnixMilli() {
		t.Errorf("since %d, and it was %d", since, before)
	}
	if at.Query().Get("token") != "abc" || at.Query().Get("extensions") != "off" || at.Fragment != "/runs/7" || at.Host != "127.0.0.1:8766" {
		t.Errorf("the link came out as %q", at)
	}
	if w.link.Query().Has("opening") {
		t.Error("the link that the window keeps has it too")
	}
	w.was.Store(true)
	if got := w.address(); got != w.link.String() {
		t.Errorf("a page after the first goes to %q", got)
	}
}

// Opened by its icon, the window is there before the app is.
func TestTheWindowIsThereBeforeTheApp(t *testing.T) {
	w := tryDesktop("linux")
	w.link = nil
	if got := w.address(); got != "wails://localhost/" {
		t.Errorf("it opens on %q", got)
	}
	w.starter = fakeStarter(t, "refuses")
	w.startAgain()
	const own = `location.href.startsWith("wails://localhost/") && `
	if got := w.done(); !strings.HasPrefix(got, own) || !strings.HasSuffix(got, `"canStart":true,"notStarted":"the running app has 2 terminals open"});`) {
		t.Errorf("the app does not start: did %q", got)
	}
	since := w.since.Load()
	if since == 0 {
		t.Error("its page does not begin anew with that word")
	}
	w.starter = fakeStarter(t, "opens") // the person presses Try again
	w.startAgain()
	if got := w.done(); !strings.HasPrefix(got, own) || strings.Contains(got, "notStarted") || !strings.HasSuffix(got, "load 127.0.0.1:8766") {
		t.Errorf("then it does: did %q", got)
	}

	// Only Linux has the window on the screen before its first page is up. And a second open may bring the app meanwhile.
	w = tryDesktop("darwin")
	w.link, w.up, w.starter = nil, make(chan struct{}), fakeStarter(t, "opens")
	over := make(chan struct{})
	go func() { w.startAgain(); close(over) }()
	select {
	case <-over:
		t.Errorf("it did not wait for the window: did %q", w.done())
	case <-time.After(300 * time.Millisecond):
	}
	w.desktop.mu.Lock()
	w.link = &url.URL{Scheme: "http", Host: "127.0.0.1:9000"}
	w.desktop.mu.Unlock()
	close(w.up)
	<-over
	if got := w.done(); got != "" {
		t.Errorf("a second open had brought the app: did %q", got)
	}
}

// A window that another one makes room for is up with its own page, whether the app starts or not. It says so once.
func TestTheWindowIsUpWithItsOwnPage(t *testing.T) {
	w := tryDesktop("darwin")
	w.link, w.o.readyFile = nil, filepath.Join(t.TempDir(), "ready")
	for i := range 2 {
		w.opened()
		if _, err := os.Stat(w.o.readyFile); (err == nil) != (i == 0) {
			t.Errorf("after its page %d: %v", i+1, err)
		}
		_ = os.Remove(w.o.readyFile)
	}
}

// A webview that does not work at all has shown nothing: the app opens as `forge dash open` opens it. One that did has said why.
func TestAWebviewThatDoesNotWorkLeavesTheAppToTheLauncher(t *testing.T) {
	heard := &strings.Builder{}
	w := tryDesktop("windows")
	w.stderr = heard
	w.starter = starter{Program: "gone"}
	w.gaveUp(nil) // it was up: nothing is asked of the program that is not there
	w.up = make(chan struct{})
	w.gaveUp(w.link) // the launcher sees to it
	if heard.Len() != 0 {
		t.Errorf("a window that was up, or came from the launcher, said %q", heard)
	}
	if got := openElsewhere(fakeStarter(t, "opens"), io.Discard); got != exitOK {
		t.Errorf("the app that opens elsewhere ended with %d", got)
	}
}
