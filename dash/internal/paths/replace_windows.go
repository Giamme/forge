package paths

import (
	"errors"

	"golang.org/x/sys/windows"
)

// held says that a rename failed as it does while somebody has one of the two files open.
func held(err error) bool {
	return errors.Is(err, windows.ERROR_ACCESS_DENIED) || errors.Is(err, windows.ERROR_SHARING_VIOLATION)
}

// noRoom is what the system says when a disk is full.
var noRoom = []error{windows.ERROR_DISK_FULL, windows.ERROR_HANDLE_DISK_FULL}
