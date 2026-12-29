package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

// Forge among the programs of the computer: its icon is where one looks for a program, and a press on it opens the app with no
// terminal. On a Mac that is Forge.app in Applications (bundle.go), on Windows an entry in the Start menu (startmenu_windows.go),
// on Linux one that the desktop lists (entry_linux.go). `forge dash icon` puts it there and takes it away again
// (dash/internal/launcher/icon.go): it has this program do so, with --icon, as each window that opens brings its icon up to date
// anyway.
//
// Whether it is there is asked of the computer each time, and nothing else keeps it: people take programs away by hand.
const (
	// tagline is what the entries say under the name.
	tagline = "Your AI agents at work: plan, watch, review"

	iconAdd    = "add"
	iconRemove = "remove"
	iconWhere  = "where"
)

// runIcon does what with the icon, and says where it is then: {"at":"/Applications/Forge.app"}, or {"at":""}.
func runIcon(what, stateDir string, s starter, stdout, stderr io.Writer) int {
	var err error
	switch what {
	case iconAdd:
		if s.Window, err = os.Executable(); err == nil {
			err = keepStarter(stateDir, s)
		}
		if err == nil {
			err = addIcon(stateDir, s)
		}
	case iconRemove:
		err = removeIcon(stateDir)
	case iconWhere:
	default:
		fmt.Fprintf(stderr, "forge-dash-window: --icon takes %s, %s or %s\n", iconAdd, iconRemove, iconWhere)
		return exitUsage
	}
	if err != nil {
		fmt.Fprintf(stderr, "forge-dash-window: %v\n", err)
		return exitWindow
	}
	_ = json.NewEncoder(stdout).Encode(map[string]string{"at": iconAt(stateDir)})
	return exitOK
}

// keepIcon brings the icon up to date, when the person has it.
func keepIcon(stateDir string, s starter) error {
	if iconAt(stateDir) == "" {
		return nil
	}
	return addIcon(stateDir, s)
}

// keepStarter keeps s for the icon to start the app by. Where the last `forge dash open` left one of the same app, that has its
// options too, and only hears where the window is.
func keepStarter(stateDir string, s starter) error {
	path := filepath.Join(stateDir, startFile)
	if kept, err := readStarter(path); err == nil && kept.Program == s.Program {
		if kept.Window == s.Window {
			return nil
		}
		kept.Window = s.Window
		s = kept
	}
	return writeJSON(path, s)
}

// samePlace says whether two paths lead to one file or folder that is there.
func samePlace(a, b string) bool {
	one, err := os.Stat(a)
	if err != nil {
		return false
	}
	other, err := os.Stat(b)
	return err == nil && os.SameFile(one, other)
}
