package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// A file or a folder that the page names, shown where it lies: the system's file manager comes forward with the folder that it is
// in, and has it picked there, as Show in Finder does in every program of a Mac. Nothing is opened by it. On a Mac a folder may be
// a program, and anywhere a file may be one.

// showMessage begins the wish, forge:show:<key>:<number>:<path>. The answer has its number.
const showMessage = "forge:show:"

// shownAnswer is what became of it.
type shownAnswer struct {
	Kind string `json:"kind"`
	ID   string `json:"id"`
	Why  string `json:"why,omitempty"` // why it does not show: it is gone, or nobody is there to show it (none)
}

func (d *desktop) showFile(words string) {
	number, said, ok := strings.Cut(words, ":")
	if !ok {
		return
	}
	path, answer := fromHome(said), shownAnswer{Kind: "shown", ID: number}
	if _, err := os.Lstat(path); errors.Is(err, fs.ErrNotExist) || !filepath.IsAbs(path) {
		answer.Why = "gone"
	} else if err := d.point(path); err != nil {
		answer.Why = "none"
		fmt.Fprintf(d.stderr, "forge-dash-window: a file was not shown where it lies: %v\n", err)
	}
	out, _ := json.Marshal(answer)
	d.tell(commandScript(out))
}

// fromHome is a path as the app writes it, with ~ for the home folder, as the system has it.
func fromHome(said string) string {
	if rest, ok := strings.CutPrefix(said, "~"); ok && (rest == "" || os.IsPathSeparator(rest[0])) {
		if home, err := os.UserHomeDir(); err == nil {
			said = home + rest
		}
	}
	return filepath.Clean(said)
}
