package main

import (
	_ "embed"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Whoever presses Forge's icon has its window at once: it opens on a page of its own, with the mark on the ground of the app's
// page, while the app starts behind it. That takes a second or more where the person's shell says its settings first
// (throughShell). Then the app's page takes its place (startAgain) and goes on with the mark, or this one says why there is none,
// and tries again.

//go:embed opening.html
var openingHTML string

// emit begins an event for the window in the words of Wails.
const emit = "wails:event:emit:"

// openingPage is that page on the ground g.
func openingPage(g ground, goos string) string {
	return strings.NewReplacer("__OS__", goos, "__DARK__", strconv.FormatBool(g.dark()), "__GROUND__", g.Colour,
		"__START__", wordStart, "__MOVE__", emit+eventMove, "__EVENT__", emit+"forge:window:").Replace(openingHTML)
}

// serveOpening answers for the address of the window's own pages, which is all that Wails asks it about: the app has a server.
func (d *desktop) serveOpening(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		http.NotFound(w, r)
		return
	}
	d.mu.Lock()
	g := d.size.Ground
	d.mu.Unlock()
	d.since.Store(time.Now().UnixMilli())
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'")
	_, _ = w.Write([]byte(openingPage(g, d.goos)))
}

// opened is the window with that page: from now on a second press comes to it, and the page hears how the window stands.
func (d *desktop) opened() {
	d.takeOpens()
	d.mu.Lock()
	d.told = nil
	d.mu.Unlock()
	d.track()
}

// address is what the window opens on, or goes on to. The app's first page after the window's own hears since when that was there:
// it has the same mark at the same place until it is drawn itself, and goes on with it from where it was (dash/web/public/boot.js).
func (d *desktop) address() string {
	link := d.current()
	if link == nil {
		return ownAddress(d.goos)
	}
	since := d.since.Load()
	if since == 0 || d.was.Load() {
		return link.String()
	}
	at := *link
	asked := at.Query()
	asked.Set("opening", strconv.FormatInt(since, 10))
	at.RawQuery = asked.Encode()
	return at.String()
}

// ours begins the address of the page that the window talks to: the app's, or its own as long as there is none.
func (d *desktop) ours() string {
	if link := d.current(); link != nil {
		return origin(link) + "/"
	}
	return ownAddress(d.goos)
}

// openElsewhere is for a webview that turned out not to work: `forge dash open` has another way to show the app, in Chrome.
func (d *desktop) openElsewhere() {
	select {
	case <-d.up:
		return // it did work, and showed why whatever went wrong went wrong
	default:
	}
	if err := d.starter.openWindow(d.stderr); err != nil {
		didNotStart(d.stderr, err)
	}
}

// ownAddress is where Wails has the window's own pages on goos.
func ownAddress(goos string) string {
	if goos == "windows" {
		return "http://wails.localhost/"
	}
	return "wails://localhost/"
}
