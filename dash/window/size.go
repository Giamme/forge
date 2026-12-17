package main

import (
	"encoding/json"
	"os"
	"path/filepath"
)

// The window's size the first time it opens, and the smallest it can be made: the page's own smallest
// (its workbench is 1024 pixels wide at least) with the header's buttons and a panel or two.
const (
	defaultWidth  = 1440
	defaultHeight = 900
	minWidth      = 1024
	minHeight     = 600
	maxSide       = 16384
)

// sizeFile is where the window keeps its size, in the app's state folder.
const sizeFile = "window-size.json"

// windowSize is the window's size when it last closed: the size it had before it was maximised, and
// whether it was.
type windowSize struct {
	Width     int  `json:"width"`
	Height    int  `json:"height"`
	Maximised bool `json:"maximised,omitempty"`
}

// loadSize is the size the window last closed with, or the first size when there is none or the file
// does not read.
func loadSize(stateDir string) windowSize {
	size := windowSize{Width: defaultWidth, Height: defaultHeight}
	data, err := os.ReadFile(filepath.Join(stateDir, sizeFile))
	if err != nil {
		return size
	}
	var saved windowSize
	if json.Unmarshal(data, &saved) != nil {
		return size
	}
	return saved.clamped()
}

// clamped is s within what the window can be: a side out of reach (a file written by hand, a screen
// gone) gives way to the first size.
func (s windowSize) clamped() windowSize {
	if s.Width < minWidth || s.Width > maxSide {
		s.Width = defaultWidth
	}
	if s.Height < minHeight || s.Height > maxSide {
		s.Height = defaultHeight
	}
	return s
}

// save writes s for the next time the window opens, readable by this user only as the rest of the
// state folder is.
func (s windowSize) save(stateDir string) error {
	return writeJSON(filepath.Join(stateDir, sizeFile), s.clamped())
}
