package main

import (
	"fmt"
	"net/url"
	"os"
	"path/filepath"
)

// A window that is open while Forge is updated, or built anew, goes on as the program from before, and on a Mac that has its
// window in the Dock it does so for weeks. It makes room for the new one as soon as the app has started again: the app's page is
// loaded anew then anyway, so what the person was at loses nothing by coming up in another window.

// installed is the file that the window's program came from, as it was when the window opened.
type installed struct {
	path string
	was  os.FileInfo
}

func installedAt(path string) installed {
	was, _ := os.Stat(path) // nothing is known of a file that cannot be read, and then it never changed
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
	if !d.own.changed() {
		d.load(link)
		return
	}
	go func() {
		if !d.moving.TryLock() {
			return // it is on its way, and the app with it
		}
		defer d.moving.Unlock()
		if !d.makeRoom(link) {
			d.load(link)
		}
	}()
}

// makeRoom has the new program open the app at link, and ends this one once that has its page. When it does not come, this window
// goes on, and makeRoom says so.
func (d *desktop) makeRoom(link *url.URL) bool {
	d.stopListening() // the new window would leave the page to this one (openInOther)
	// A Mac's Dock has an icon for each program that runs, and keeps the one of a program that has ended beside those of late: with
	// both of them there at once, Forge would stand in it twice from now on.
	d.onMain(func() { d.inDock(false) })
	if err := d.starter.openWindow(d.stderr); err != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: the window stays as it was before the update: %v\n", err)
		d.onMain(func() { d.inDock(true) })
		d.startListening()
		return false
	}
	if link.Fragment != "" {
		openInOther(d.o.stateDir, link, nil)
	}
	d.end()
	return true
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
