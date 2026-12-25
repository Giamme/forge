//go:build !windows

package main

import (
	"errors"
	"os"
	"syscall"
)

// lock waits until file is this program's alone. It is so until the file is closed, or the program ends.
func lock(file *os.File) error {
	for {
		if err := syscall.Flock(int(file.Fd()), syscall.LOCK_EX); !errors.Is(err, syscall.EINTR) {
			return err
		}
	}
}

// giveFront lets the program pid bring its window to the front, which only Windows forbids it.
func giveFront(int) {}
