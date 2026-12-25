package main

import (
	"net/url"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// put has another file stand at path, as an update and a build do.
func put(t *testing.T, path, holds string) {
	t.Helper()
	if err := writeFile(path, []byte(holds), 0o755); err != nil {
		t.Fatal(err)
	}
}

func TestAnotherProgramInItsPlaceIsSeen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "forge-dash-window")
	if installedAt(path).changed() || installedAt("").changed() {
		t.Error("a file that nobody can read has changed")
	}
	put(t, path, "one")
	own := installedAt(path)
	if own.changed() {
		t.Error("it changed by itself")
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if own.changed() {
		t.Error("it changed while another one is on its way")
	}
	put(t, path, "two")
	if !own.changed() {
		t.Error("the new one is not seen")
	}
	own = installedAt(path)
	if err := os.Chtimes(path, time.Time{}, own.was.ModTime().Add(time.Second)); err != nil {
		t.Fatal(err)
	}
	if !own.changed() {
		t.Error("one that was written over it is not seen")
	}
}

// An update brings another program for the window. The window that is open goes on until the app starts again, and then the new
// one has its page, also where `forge dash open` opened a run.
func TestAnOpenWindowMakesRoomForTheNewProgram(t *testing.T) {
	run, _ := url.Parse("http://127.0.0.1:8766/?token=new#/runs/abc")
	for name, one := range map[string]struct {
		open func(*tried)
		new  string
	}{
		"another open": {func(w *tried) { w.goTo(run) }, "load 127.0.0.1:8766#/runs/abc"},
		"the page":     {func(w *tried) { w.startAgain() }, "load 127.0.0.1:8766"},
	} {
		window := func(does string) *tried {
			dir := t.TempDir()
			w := tryDesktop("linux")
			w.o.stateDir, w.starter = dir, fakeStarter(t, does)
			w.startListening()
			t.Cleanup(w.stopListening)
			put(t, filepath.Join(dir, "window"), "the old one")
			w.own = installedAt(filepath.Join(dir, "window"))
			return w
		}

		w := window("opens")
		one.open(w)
		w.waitFor(t, one.new)

		w = window("opens")
		put(t, w.own.path, "the new one")
		w.goos = "darwin"
		one.open(w)
		w.waitFor(t, "out of the Dock", "end")
		if openInOther(w.o.stateDir, nil, nil) {
			t.Errorf("%s: the next open comes to the window that ends", name)
		}
	}
}

// Where the new window does not come, the old one shows the app, and takes the next open.
func TestAWindowGoesOnWithoutTheNewOne(t *testing.T) {
	w := tryDesktop("linux")
	w.o.stateDir, w.starter = t.TempDir(), fakeStarter(t, "refuses")
	w.startListening()
	defer w.stopListening()
	path := filepath.Join(w.o.stateDir, "window")
	put(t, path, "the old one")
	w.own = installedAt(path)
	put(t, path, "one that does not open")
	link, _ := url.Parse("http://127.0.0.1:8766/?token=new")
	w.goos = "darwin"
	w.goTo(link)
	w.waitFor(t, "out of the Dock", "in the Dock", "load 127.0.0.1:8766")
	w.starter = starter{}
	if !openInOther(w.o.stateDir, nil, nil) {
		t.Error("the next open does not find it")
	}
	w.waitFor(t, "forward")
}
