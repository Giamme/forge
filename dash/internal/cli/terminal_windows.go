//go:build windows

package cli

import (
	"os"

	"golang.org/x/sys/windows"
)

// isTerminal says whether f is a console, with somebody at it: NUL is a device too, and is none.
func isTerminal(f *os.File) bool {
	var mode uint32
	return windows.GetConsoleMode(windows.Handle(f.Fd()), &mode) == nil
}
