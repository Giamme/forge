package term

import "golang.org/x/sys/unix"

// readTermios asks the system for a terminal's mode.
const readTermios = unix.TCGETS
