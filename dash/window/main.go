// Command forge-dash-window shows the forge dashboard app in a window of its own with no title bar of
// the system's: the page's header is the window's title bar. It drags the window, a double click on it
// maximises the window, and it carries the window's buttons (on macOS it leaves room for the system's
// own). `forge dash open` starts it and hands it the app's link on standard input, so the link's token
// is on no command line, and the window says it is up by writing --ready-file once the page has
// loaded.
//
// The window is Wails (https://wails.io) on the system's own webview: WebKitGTK 6.0 on Linux, WKWebView
// on macOS, WebView2 on Windows. It is a Go module of its own so that forge-dash carries no webview, and
// it is built without cgo (-tags purego on Linux and macOS) so that one machine builds it for every
// system, as it does forge-dash. -tags production leaves the webview's developer tools out.
//
//	echo "$link" | forge-dash-window --state DIR [--ready-file FILE] [--smoke FILE]
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

// Exit codes.
const (
	exitOK     = 0
	exitWindow = 1 // the window did not open, or failed
	exitUsage  = 2
)

// smokeVariable asks for the smoke run (--smoke) through `forge dash open`, which passes its
// environment on to the window: the CI's check that the window opens and its buttons work on each
// system.
const smokeVariable = "FORGE_DASH_WINDOW_SMOKE"

type options struct {
	stateDir  string
	readyFile string
	smokeFile string
	start     bool
	icon      string
	folders   []string // with start: what was let go of on the icon
}

func main() {
	os.Exit(run(os.Args[1:], os.Stdin, os.Stdout, os.Stderr))
}

// logFile is where the launcher has the window write what it has to say, in the app's state folder (WindowLog in
// dash/internal/browser/desktop.go).
const logFile = "window.log"

func run(args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	app, bundled := ownBundle()
	if bundled && len(args) == 0 {
		return openByBundle(app, options{})
	}
	var o options
	flags := flag.NewFlagSet("forge-dash-window", flag.ContinueOnError)
	flags.SetOutput(stderr)
	flags.StringVar(&o.stateDir, "state", "", "the app's state folder: the window keeps its size there (required)")
	flags.StringVar(&o.readyFile, "ready-file", "", "write this file once the app's page is up in the window, or with --start the window itself")
	flags.StringVar(&o.smokeFile, "smoke", os.Getenv(smokeVariable), "check the window and its buttons, write the result to this file, and close")
	flags.BoolVar(&o.start, "start", false, "open the app with no link, as its icon does, and the folders named after it")
	flags.StringVar(&o.icon, "icon", "", "open nothing: add the app's icon to the computer's programs, remove it, or say where it is (add, remove, where)")
	flags.Usage = func() {
		fmt.Fprintln(stderr, "usage: forge-dash-window --state DIR [--ready-file FILE] [--smoke FILE] < link")
		fmt.Fprintln(stderr, "Shows the forge dashboard app in a window of its own; `forge dash open` starts it.")
		fmt.Fprintln(stderr, "It reads the app's link, http://127.0.0.1:<port>/?token=<token>, on standard input.")
		flags.PrintDefaults()
	}
	if err := flags.Parse(args); err != nil {
		return exitUsage
	}
	if o.stateDir == "" || flags.NArg() > 0 && !o.start {
		flags.Usage()
		return exitUsage
	}
	for _, folder := range flags.Args() {
		if abs, err := filepath.Abs(folder); err == nil {
			o.folders = append(o.folders, abs)
		}
	}
	if abs, err := filepath.Abs(o.stateDir); err == nil {
		o.stateDir = abs
	}
	if err := os.MkdirAll(o.stateDir, 0o700); err != nil {
		fmt.Fprintf(stderr, "forge-dash-window: cannot use %s: %v\n", o.stateDir, err)
		return exitUsage
	}
	if o.start && bundled {
		return openByBundle(app, o)
	}
	if o.start {
		return openByIcon(o)
	}
	s := starterOf(os.Getenv)
	if o.icon != "" {
		return runIcon(o.icon, o.stateDir, s, stdout, stderr)
	}
	goOnAsApp(o.stateDir, s, stderr) // before the link is read: what goes on reads it
	link, err := readLink(stdin)
	if err != nil {
		fmt.Fprintf(stderr, "forge-dash-window: %v\n", err)
		return exitUsage
	}
	return show(o, link, s, stderr)
}

// writeJSON writes value to path whole.
func writeJSON(path string, value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return writeFile(path, append(data, '\n'), 0o600)
}

// writeFile writes data to path whole: a new file renamed over the old, so a reader never sees half of it.
func writeFile(path string, data []byte, mode os.FileMode) error {
	file, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".*")
	if err != nil {
		return err
	}
	_, err = file.Write(data)
	if modeErr := file.Chmod(mode); err == nil {
		err = modeErr
	}
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(file.Name(), path)
	}
	if err != nil {
		_ = os.Remove(file.Name())
	}
	return err
}
