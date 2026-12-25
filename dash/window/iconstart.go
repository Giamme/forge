package main

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// A window that was opened by its icon has no terminal to say something in.

// openByIcon opens Forge for whoever pressed its icon, among their programs or in a taskbar. (A Mac starts the bundle:
// openByBundle.)
func openByIcon(stateDir string) int {
	stderr, done := ownLog(stateDir)
	defer done()
	s, err := readStarter(filepath.Join(stateDir, startFile))
	if err != nil {
		didNotStart(stderr, err)
		return exitWindow
	}
	return openNow(options{stateDir: stateDir, smokeFile: os.Getenv(smokeVariable)}, s, stderr)
}

// openNow opens the window at once, with the app starting behind it. A window that is there already comes forward, and where none
// can be shown `forge dash open` knows another way.
func openNow(o options, s starter, stderr io.Writer) int {
	if !isOpen(o.stateDir) && canShow() == nil {
		return show(o, nil, s, stderr)
	}
	if err := s.openWindow(stderr); err != nil {
		didNotStart(stderr, err)
		return exitWindow
	}
	return exitOK
}

// ownLog is the window's log, to be written to until done.
func ownLog(stateDir string) (log io.Writer, done func()) {
	file, err := os.OpenFile(filepath.Join(stateDir, logFile), os.O_WRONLY|os.O_CREATE|os.O_APPEND, 0o600)
	if err != nil {
		return io.Discard, func() {}
	}
	return file, func() { _ = file.Close() }
}

// didNotStart tells the person why nothing opens.
func didNotStart(stderr io.Writer, err error) {
	fmt.Fprintf(stderr, "forge-dash-window: %v\n", err)
	alert(title+" did not start", upperFirst(err.Error())+"\n\nRun “forge dash open” in a terminal to open it.")
}

func upperFirst(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}
