//go:build !windows

package main

import _ "embed"

// icon is the Dock's on macOS and the window's on Linux: the mark on a tile with the room around it that a Mac's own
// icons have, or it is larger than its neighbours. It is icon.svg at 512 pixels.
//
//go:embed icon.png
var icon []byte
