//go:build unix

package harness

import (
	"errors"
	"io/fs"

	"golang.org/x/sys/unix"
)

// mayChange says whether this person may put something else into the folder dir. One that is not there keeps nobody from it.
func mayChange(dir string) bool { return !errors.Is(unix.Access(dir, unix.W_OK), fs.ErrPermission) }
