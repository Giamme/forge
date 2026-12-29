package main

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// A window that was opened by its icon has no terminal to say something in.

// openByIcon opens Forge for whoever pressed its icon, among their programs or in a taskbar, or let go of folders on it. (A Mac
// starts the bundle: openByBundle.)
func openByIcon(o options) int {
	stderr, done := ownLog(o.stateDir)
	defer done()
	s, err := readStarter(filepath.Join(o.stateDir, startFile))
	if err != nil {
		didNotStart(stderr, err)
		return exitWindow
	}
	return show(o, nil, s, stderr)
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
	alert(title+" did not start", upperFirst(err.Error())+"\n\nRun “"+opensBy(runtime.GOOS)+"” in a terminal to open it.")
}

// opensBy is what a person types to open the app. The PowerShell of Windows refuses the script that npm puts there for `forge`
// alone, and every terminal of Windows runs its .cmd (dash/web/src/lib/typed.ts).
func opensBy(goos string) string {
	if goos == "windows" {
		return "forge.cmd dash open"
	}
	return "forge dash open"
}

func upperFirst(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}
