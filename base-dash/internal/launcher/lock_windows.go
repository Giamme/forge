//go:build windows

package launcher

import (
	"errors"
	"os"

	"golang.org/x/sys/windows"
)

const openNoBlock = 0

// tryLock takes an exclusive lock on the file's first byte without waiting. busy is true when another
// holder has it.
func tryLock(file *os.File) (busy bool, err error) {
	overlapped := new(windows.Overlapped)
	err = windows.LockFileEx(windows.Handle(file.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK|windows.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, overlapped)
	if err == nil {
		return false, nil
	}
	return errors.Is(err, windows.ERROR_LOCK_VIOLATION) || errors.Is(err, windows.ERROR_IO_PENDING), err
}

func unlock(file *os.File) {
	_ = windows.UnlockFileEx(windows.Handle(file.Fd()), 0, 1, 0, new(windows.Overlapped))
}
