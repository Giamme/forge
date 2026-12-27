//go:build windows

package cli

import (
	"os"
	"regexp"
	"unsafe"

	"golang.org/x/sys/windows"
)

// isTerminal says whether f is a console, with somebody at it: NUL is a device too, and is none. The window of Git Bash is one as
// well: before Git for Windows 2.47, and with MSYS=disable_pcon, it is a pipe to a program of Windows' own, known by its name alone
// (scripts/forge_posix.py goes by the same).
func isTerminal(f *os.File) bool {
	handle := windows.Handle(f.Fd())
	var mode uint32
	if windows.GetConsoleMode(handle, &mode) == nil {
		return true
	}
	if kind, err := windows.GetFileType(handle); err != nil || kind != windows.FILE_TYPE_PIPE {
		return false
	}
	var name struct { // FILE_NAME_INFO
		length uint32
		text   [windows.MAX_PATH]uint16
	}
	err := windows.GetFileInformationByHandleEx(handle, windows.FileNameInfo, (*byte)(unsafe.Pointer(&name)), uint32(unsafe.Sizeof(name)))
	return err == nil && gitBash.MatchString(windows.UTF16ToString(name.text[:name.length/2]))
}

var gitBash = regexp.MustCompile(`^\\(msys|cygwin)-.*-pty\d+-`)
