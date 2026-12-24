package main

import (
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

// bundledVariable says to a program that it was started from its bundle a moment ago, whatever the system says of its path.
const bundledVariable = "FORGE_DASH_WINDOW_BUNDLED"

// goOnAsApp goes on from the bundle, with the same arguments, the same input and the same process, so that whoever waits for
// the window still does. When that does not work the window opens as it is, under the name of its file.
func goOnAsApp(stateDir string, s starter, stderr io.Writer) {
	bundled := os.Getenv(bundledVariable) != ""
	_ = os.Unsetenv(bundledVariable) // it is for this one, and not for what the window starts
	program, err := os.Executable()
	if err != nil || bundled {
		return
	}
	if _, ok := bundleOf(program); ok {
		return
	}
	run, err := writeBundle(stateDir, program, s)
	if err == nil {
		err = syscall.Exec(run, append([]string{run}, os.Args[1:]...), append(os.Environ(), bundledVariable+"=1"))
	}
	fmt.Fprintf(stderr, "forge-dash-window: the window goes without a bundle: %v\n", err)
}

// ownBundle is the bundle that this program was started from.
func ownBundle() (string, bool) {
	program, err := os.Executable()
	if err != nil {
		return "", false
	}
	return bundleOf(program)
}

// alert says something in a box of the system's: a program from the Dock has no terminal to say it in, and no window yet.
func alert(what, why string) {
	_ = exec.Command("/usr/bin/osascript", "-e", "on run said", "-e", "activate",
		"-e", "display alert (item 1 of said) message (item 2 of said) as critical", "-e", "end run", what, why).Run()
}

// openFromDock opens the window for whoever pressed the icon of the bundle: it has the app started, as `forge dash open` does,
// and shows it.
func openFromDock(app string) int {
	o := options{stateDir: filepath.Dir(app)}
	var stderr io.Writer = io.Discard
	if log, err := os.OpenFile(filepath.Join(o.stateDir, logFile), os.O_WRONLY|os.O_CREATE|os.O_APPEND, 0o600); err == nil {
		defer log.Close()
		stderr = log
	}
	s, err := readStarter(app)
	if err == nil {
		s.Version = versionOf(s.Program)
		link, openErr := s.open(stderr)
		if openErr == nil {
			return show(o, link, s, stderr)
		}
		err = openErr
	}
	fmt.Fprintf(stderr, "forge-dash-window: %v\n", err)
	alert(title+" did not start", upperFirst(err.Error())+"\n\nRun “forge dash open” in a terminal to open it.")
	return exitWindow
}

func upperFirst(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}
