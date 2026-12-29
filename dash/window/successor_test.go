package main

import (
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strings"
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
	own = installedAt(path)
	put(t, path, "six")
	if err := os.Chtimes(path, time.Time{}, own.was.ModTime()); err != nil {
		t.Fatal(err)
	}
	if !own.changed() {
		t.Error("one of the same size and from the same moment is not seen")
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
		w.goos, w.size, w.told = "darwin", windowSize{Width: 1111, Height: 777}, &windowState{Fullscreen: true}
		one.open(w)
		w.waitFor(t, "out of the Dock", "end")
		if openInOther(w.o.stateDir, nil, nil) {
			t.Errorf("%s: the next open comes to the window that ends", name)
		}
		next := tryDesktop("darwin")
		next.o.stateDir = w.o.stateDir
		next.takeSize()
		if next.size.Width != 1111 || next.size.Height != 777 || !next.fills.Load() {
			t.Errorf("%s: the new one opens at %+v, in full screen: %v", name, next.size, next.fills.Load())
		}
		next.saveSize() // and the one that a person opens after that is a window
		if size := loadSize(w.o.stateDir); size.Fullscreen {
			t.Errorf("%s: the one after the new one opens in full screen too", name)
		}
	}
}

// What was let go of on the icon of an app that had ended is opened by the new window, which starts the app.
func TestTheNewWindowOpensTheFoldersThatWait(t *testing.T) {
	w := tryDesktop("darwin")
	w.o.stateDir, w.starter = t.TempDir(), fakeStarter(t, "opens")
	put(t, filepath.Join(w.o.stateDir, "window"), "the old one")
	w.own = installedAt(filepath.Join(w.o.stateDir, "window"))
	put(t, w.own.path, "the new one")

	next := tryDesktop("darwin")
	next.o.stateDir, next.starter = w.o.stateDir, w.starter
	t.Cleanup(next.stopListening)
	w.inDock = func(stands bool) {
		if !stands {
			next.startListening()
		}
	}
	w.openFolders([]string{"/work/shop"})
	w.waitFor(t, "end")
	next.waitFor(t, "forward", "load 127.0.0.1:8766#/projects/shop")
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
	w.goos, w.told = "darwin", &windowState{Fullscreen: true}
	w.goTo(link)
	w.waitFor(t, "out of the Dock", "in the Dock", "load 127.0.0.1:8766")
	if loadSize(w.o.stateDir).Fullscreen {
		t.Error("it left its place all the same")
	}
	w.goTo(link) // it is not asked again, until yet another one comes
	w.waitFor(t, "load 127.0.0.1:8766")
	put(t, path, "a better one")
	w.goTo(link)
	w.waitFor(t, "out of the Dock", "in the Dock", "load 127.0.0.1:8766")
	w.starter = starter{}
	if !openInOther(w.o.stateDir, nil, nil) {
		t.Error("the next open does not find it")
	}
	w.waitFor(t, "forward")
}

// Cocoa takes the arguments of a program by twos, an option and its value, and opens what is left over. With the ready file left
// over, each update of a Mac ended in a box about a folder that is not there.
func TestAMacFindsNoFileAmongTheArgumentsOfTheNewWindow(t *testing.T) {
	args := asByIcon("/state", "/state/window-7.ready")
	for i := 0; i < len(args); i += 2 {
		if !strings.HasPrefix(args[i], "-") {
			t.Fatalf("of %q it would open %s", args, args[i])
		}
	}
}

func TestAnotherWindowIsWaitedFor(t *testing.T) {
	dir := t.TempDir()
	var asked string
	for name, one := range map[string]struct {
		start func(ready string) error
		want  string
	}{
		"it comes": {func(ready string) error {
			go func() { time.Sleep(50 * time.Millisecond); options{readyFile: ready}.sayUp(os.Stderr) }()
			return nil
		}, ""},
		"it does not":       {func(string) error { return nil }, "its window did not come for 200ms"},
		"it does not start": {func(string) error { return errors.New("the bundle is gone") }, "the bundle is gone"},
	} {
		why := ""
		if err := comesUp(dir, 200*time.Millisecond, func(ready string) error { asked = ready; return one.start(ready) }); err != nil {
			why = err.Error()
		}
		if why != one.want {
			t.Errorf("%s: %q", name, why)
		}
		if _, err := os.Stat(asked); filepath.Dir(asked) != dir || !errors.Is(err, os.ErrNotExist) {
			t.Errorf("%s: %s is still there, %v", name, asked, err)
		}
	}
}
