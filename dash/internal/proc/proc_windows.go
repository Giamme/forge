//go:build windows

package proc

import (
	"os/exec"
	"strconv"
	"syscall"

	"golang.org/x/sys/windows"
)

const stillActive = 259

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

func terminateTree(pid int) {
	killTree(pid)
}

func killTree(pid int) {
	// taskkill /T ends the children too; it ships with every Windows. No console window for it.
	kill := exec.Command("taskkill", "/T", "/F", "/PID", strconv.Itoa(pid))
	kill.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	if kill.Run() != nil {
		_ = Terminate(pid)
	}
}
