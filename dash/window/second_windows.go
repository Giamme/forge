package main

import (
	"os"

	"golang.org/x/sys/windows"
)

// lock waits until file is this program's alone. It is so until the file is closed, or the program ends.
func lock(file *os.File) error {
	return windows.LockFileEx(windows.Handle(file.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK, 0, 1, 0, new(windows.Overlapped))
}

var allowFront = windows.NewLazySystemDLL("user32.dll").NewProc("AllowSetForegroundWindow")

// giveFront lets the program pid bring its window to the front. Windows allows it only to the one that the person turned to
// last, which is this one: they have just started it.
func giveFront(pid int) { _, _, _ = allowFront.Call(uintptr(pid)) }
