//go:build windows

package proc

import (
	"os/exec"
	"strings"
	"syscall"

	"golang.org/x/sys/windows"
)

const stillActive = 259

// account is the user that this program runs as. The environment can name another: a sandbox that runs its commands as a user of its
// own leaves the one there who started it.
func account() string {
	var name [257]uint16
	size := uint32(len(name))
	if windows.GetUserNameEx(windows.NameSamCompatible, &name[0], &size) != nil {
		return ""
	}
	full := windows.UTF16ToString(name[:])
	return full[strings.LastIndexByte(full, '\\')+1:]
}

// Detach starts cmd without a console and outside the launcher's console process group, so closing
// the terminal that ran `forge dash open` does not end the app.
func Detach(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.CreationFlags |= windows.CREATE_NEW_PROCESS_GROUP | windows.DETACHED_PROCESS
	cmd.SysProcAttr.HideWindow = true
}

// DetachWindowed is Detach for a program that shows a window, such as a browser. Windows shows a
// program's first window the way its starter asked, so it is not asked for a hidden one.
func DetachWindowed(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.CreationFlags |= windows.CREATE_NEW_PROCESS_GROUP | windows.DETACHED_PROCESS
}

var allowFront = windows.NewLazySystemDLL("user32.dll").NewProc("AllowSetForegroundWindow")

// GiveFront lets the program pid bring its window to the front. Windows allows it only to the program
// that the person turned to last, and this one hands it on.
func GiveFront(pid int) { _, _, _ = allowFront.Call(uintptr(pid)) }

// MSYSQuoting gives cmd the command line an MSYS2 program reads back exactly (MSYSCommandLine) when its
// program is one (MSYSProgram): Git Bash, which runs forge. Other programs keep Go's own quoting.
func MSYSQuoting(cmd *exec.Cmd) {
	if len(cmd.Args) == 0 || !MSYSProgram(cmd.Path) {
		return
	}
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.CmdLine = MSYSCommandLine(cmd.Args)
}

// Group starts cmd in a process group of its own, with no window.
func Group(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.CreationFlags |= windows.CREATE_NEW_PROCESS_GROUP
	cmd.SysProcAttr.HideWindow = true
}

// Alive says whether pid names a running process.
func Alive(pid int) bool {
	if pid < 1 {
		return false
	}
	handle, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		// Access denied still means a process has that pid.
		return err == windows.ERROR_ACCESS_DENIED
	}
	defer windows.CloseHandle(handle)
	var code uint32
	if err := windows.GetExitCodeProcess(handle, &code); err != nil {
		return false
	}
	return code == stillActive
}

// Terminate ends pid. Windows has no SIGTERM, so this is a kill: the launcher asks the server to shut
// down over HTTP first, and only calls this when that did not work.
func Terminate(pid int) error {
	handle, err := windows.OpenProcess(windows.PROCESS_TERMINATE, false, uint32(pid))
	if err != nil {
		return err
	}
	defer windows.CloseHandle(handle)
	return windows.TerminateProcess(handle, 1)
}

// Kill ends pid at once.
func Kill(pid int) error { return Terminate(pid) }

// Program is the path of the program that pid runs, "" when it cannot be told.
func Program(pid int) string {
	handle, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		return ""
	}
	defer windows.CloseHandle(handle)
	name := make([]uint16, 32<<10)
	size := uint32(len(name))
	if err := windows.QueryFullProcessImageName(handle, 0, &name[0], &size); err != nil {
		return ""
	}
	return windows.UTF16ToString(name[:size])
}
