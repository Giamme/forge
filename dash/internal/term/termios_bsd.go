//go:build unix && !linux

package term

import "golang.org/x/sys/unix"

// readTermios asks the system for a terminal's mode: macOS and the BSDs have another name for it.
const readTermios = unix.TIOCGETA
