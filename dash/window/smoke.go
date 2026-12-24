package main

import (
	"fmt"
	"math"
	"time"
)

// corner is how far the three buttons that a Mac draws over the page reach from its top left corner. The page keeps clear
// of them (--corner and --corner-height in dash/web/src/index.css).
type corner struct {
	Right  float64 `json:"right"`
	Bottom float64 `json:"bottom"`
}

// macReport is what the smoke run finds of what only a Mac has.
type macReport struct {
	Corner *corner  `json:"corner"`
	Name   string   `json:"name"`   // what the system calls the program
	Known  bool     `json:"known"`  // the system has the bundle on its list of programs
	Menus  []string `json:"menus"`  // the titles in the menu bar
	Picked bool     `json:"picked"` // an item picked there reached the page
	Closed bool     `json:"closed"` // the window closed and the program went on
	Back   bool     `json:"back"`   // opened again, as by its icon in the Dock, it had its window back
}

// taskbarReport is what the window has told the taskbar of Windows (known_windows.go).
type taskbarReport struct {
	Name  string `json:"name"`
	Icon  string `json:"icon"`
	Opens string `json:"opens"` // the command that a pinned button runs
	ID    string `json:"id"`
}

// smokeReport is the smoke run's result: CI opens the window on each system through `forge dash open`
// and checks it (.github/workflows/dash.yml).
type smokeReport struct {
	OS string `json:"os"`
	// Seconds from the window's start to the page's word that it found the window.
	Seconds float64 `json:"seconds"`
	// Page: the page found the window: its header drags it and, but on macOS, carries its buttons.
	Page bool `json:"page"`
	// Popovers: the page can open one.
	Popovers bool `json:"popovers"`
	// Search: the page's own search, which the window has in place of a browser's, found a word in it.
	Search bool `json:"search"`
	// Trims: the menu of a field is without what is a browser's (not on Linux, where the webview puts nothing of that in it).
	Trims *bool `json:"trims,omitempty"`
	// Ground: the colour of the page's ground, which the page tells the window to open in next time.
	Ground  string         `json:"ground"`
	Mac     *macReport     `json:"mac,omitempty"`
	Taskbar *taskbarReport `json:"taskbar,omitempty"`
	// Start: the window's size and state before the maximise check.
	Start struct {
		Width     int  `json:"width"`
		Height    int  `json:"height"`
		Maximised bool `json:"maximised"`
	} `json:"start"`
	// Size: it opened in the size that it was to open in. One that is a point off is kept so, and is off by one more each time.
	Size bool `json:"size"`
	// Maximise and Restore: the page's maximise button (on macOS a double click on the header)
	// maximised the window, and restored it.
	Maximise bool `json:"maximise"`
	Restore  bool `json:"restore"`
	// Minimise: the page's minimise button minimised it (not on macOS, where the buttons are the
	// system's).
	Minimise *bool  `json:"minimise,omitempty"`
	Error    string `json:"error,omitempty"`
}

// smokeWait is how long each step may take; smokeHold, how long the window stays open after the run
// (for a screenshot).
const (
	smokeWait = 10 * time.Second
	smokeHold = 8 * time.Second
)

// smoke checks the window the way a person would use it, through the page, writes the report and
// closes the window.
func (d *desktop) smoke() {
	report := smokeReport{OS: d.goos, Seconds: math.Round(time.Since(d.start).Seconds()*100) / 100}
	defer func() {
		if err := writeJSON(d.o.smokeFile, report); err != nil {
			fmt.Fprintf(d.stderr, "forge-dash-window: %v\n", err)
		}
		d.win.Focus()
		time.Sleep(smokeHold)
		d.end()
	}()
	time.Sleep(time.Second) // the page settles: its first layout, the window's state
	d.win.ExecJS(pageCheckScript(d.goos))
	answer := d.answered()
	if answer == "" {
		report.Error = "the page did not answer"
		return
	}
	report.Page, report.Popovers = answer != eventPageBad, answer == eventPageOK
	d.win.ExecJS(searchScript(d.goos))
	report.Search = d.answered() == eventFound
	waitFor(func() bool { report.Ground = d.heard(); return report.Ground != "" })
	// The button (or on macOS the double click) toggles: a window that opens as large as the screen
	// (a small one, as a CI machine's may be) counts as maximised from the start.
	before := d.win.IsMaximised()
	report.Start.Width, report.Start.Height = d.win.Size()
	report.Start.Maximised = before
	report.Size = report.Start.Width == d.opens.Width && report.Start.Height == d.opens.Height
	d.win.ExecJS(maximiseScript(d.goos))
	report.Maximise = waitFor(func() bool { return d.win.IsMaximised() != before })
	time.Sleep(time.Second) // the system's animation ends: macOS takes a second zoom only after it
	d.win.ExecJS(maximiseScript(d.goos))
	report.Restore = waitFor(func() bool { return d.win.IsMaximised() == before })
	if d.goos != "darwin" {
		d.win.ExecJS(minimiseScript)
		minimised := waitFor(d.win.IsMinimised)
		report.Minimise = &minimised
		d.win.UnMinimise()
		waitFor(func() bool { return !d.win.IsMinimised() })
	}
	if d.goos != "linux" {
		trims := d.trims.Load()
		report.Trims = &trims
	}
	report.Mac, report.Taskbar = d.smokeOnMac(), d.inTaskbar()
}

// waitFor is whether done turns true within smokeWait.
func waitFor(done func() bool) bool {
	deadline := time.Now().Add(smokeWait)
	for !done() {
		if time.Now().After(deadline) {
			return false
		}
		time.Sleep(100 * time.Millisecond)
	}
	return true
}
