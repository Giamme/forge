package main

import (
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"time"
)

// A window that is open while Forge is updated, or built anew, goes on as the program from before, and on a Mac that has its
// window in the Dock it does so for weeks. It makes room for the new one as soon as the app starts again: the app's page is
// loaded anew then anyway, so what the person was at loses nothing by coming up in another window.

// installed is the file that the window's program came from, as it was when the window opened.
type installed struct {
	path string
	was  os.FileInfo
}

func installedAt(path string) installed {
	was, err := os.Stat(path) // nothing is known of a file that cannot be read, and then it never changed
	if err == nil {
		// Which file it is, Windows would otherwise be asked when two are compared, and then of the one that has the path by then.
		os.SameFile(was, was)
	}
	return installed{path, was}
}

// ownFile is the file of this program. A Mac's bundle has a copy of it, and keeps where it came from.
func ownFile(stateDir string) string {
	self, err := os.Executable()
	if err != nil {
		return ""
	}
	if _, ok := bundleOf(self); !ok {
		return self
	}
	kept, _ := readStarter(filepath.Join(stateDir, startFile))
	return kept.Window
}

// changed says whether another program has taken its place since.
func (i installed) changed() bool {
	if i.was == nil {
		return false
	}
	now, err := os.Stat(i.path)
	return err == nil && (!os.SameFile(now, i.was) || now.Size() != i.was.Size() || !now.ModTime().Equal(i.was.ModTime()))
}

// bring loads the app's page at link, in this window or in that of the program which has taken the place of this one. That one
// takes a moment, and whoever asked is not kept waiting (listen).
func (d *desktop) bring(link *url.URL) {
	if !d.superseded() {
		d.load(link)
		return
	}
	go func() {
		if !d.handOver(link) {
			d.load(link)
		}
	}()
}

func (d *desktop) superseded() bool {
	d.mu.Lock()
	own := d.own
	d.mu.Unlock()
	return own.changed()
}

// handOver leaves the app, at link or wherever it was, to the program that has taken the place of this one, and says whether there
// is one and it came. An app that has ended is started by that one, and not by a window that is about to end itself.
func (d *desktop) handOver(link *url.URL) bool {
	if !d.superseded() {
		return false
	}
	if !d.moving.TryLock() {
		return true // it is on its way, and the app with it
	}
	defer d.moving.Unlock()
	return d.makeRoom(link)
}

// makeRoom has the new program open its window, and ends this one once that is there. When it does not come this window goes on,
// until yet another program takes its place.
func (d *desktop) makeRoom(link *url.URL) bool {
	d.stopListening() // the new window would leave the page to this one (openInOther)
	d.leavePlace()    // and it comes up where this one stands
	// A Mac's Dock has an icon for each program that runs, and keeps the one of a program that has ended beside those of late: with
	// both of them there at once, Forge would stand in it twice from now on.
	d.onMain(func() { d.inDock(false) })
	if err := d.openNew(); err != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: the window stays as it was before the update: %v\n", err)
		d.mu.Lock()
		d.own = installedAt(d.own.path)
		d.mu.Unlock()
		d.saveSize()
		d.onMain(func() { d.inDock(true) })
		d.startListening()
		return false
	}
	if folders := d.takeFolders(); len(folders) > 0 {
		openInOther(d.o.stateDir, nil, folders)
	}
	if link != nil && link.Fragment != "" {
		openInOther(d.o.stateDir, link, nil)
	}
	d.end()
	return true
}

// asByIcon are the arguments of a window that opens as by the icon, and writes the file ready once it is there. Cocoa reads the
// arguments of a program too, an option and its value at a time, and opens what is left over as a file. --start has no value, so
// it comes last.
func asByIcon(stateDir, ready string) []string {
	return []string{"--state", stateDir, "--ready-file", ready, "--start"}
}

// comesUp has start open another window of the app, which is to write the file ready once it is on the screen, and waits for that.
func comesUp(stateDir string, wait time.Duration, start func(ready string) error) error {
	ready := filepath.Join(stateDir, fmt.Sprintf("window-%d.ready", os.Getpid()))
	_ = os.Remove(ready)
	defer os.Remove(ready)
	if err := start(ready); err != nil {
		return err
	}
	for end := time.Now().Add(wait); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if _, err := os.Stat(ready); err == nil {
			return nil
		}
	}
	return fmt.Errorf("its window did not come for %s", wait)
}

// startListening has the window take every other open, and stopListening leaves them to the next window.
func (d *desktop) startListening() {
	stop, err := d.listen()
	if err != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: a second open will open a second window: %v\n", err)
	}
	d.mu.Lock()
	d.unlisten = stop
	d.mu.Unlock()
}

func (d *desktop) stopListening() {
	d.mu.Lock()
	stop := d.unlisten
	d.unlisten = nil
	d.mu.Unlock()
	if stop != nil {
		stop()
	}
}
