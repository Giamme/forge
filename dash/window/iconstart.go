//go:build darwin || windows

package main

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// A window that was opened by its icon, in the Dock or in the taskbar, has no terminal to say something in.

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
