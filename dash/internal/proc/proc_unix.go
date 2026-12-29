//go:build unix

package proc

import (
	"errors"
	"os/exec"
	"syscall"
)

// account is for Windows, where a sandbox can have a user of its own.
func account() string { return "" }

// Detach makes cmd a session of its own: no terminal, and a Ctrl-C in the shell that ran the
// launcher never reaches it.
func Detach(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.Setsid = true
}

// DetachWindowed is Detach for a program that shows a window, such as a browser.
func DetachWindowed(cmd *exec.Cmd) {
	Detach(cmd)
}

// GiveFront is for Windows, where a program needs leave to bring its window to the front.
func GiveFront(int) {}

// MSYSQuoting is for Windows, where Git Bash reads its command line by MSYS2's rules.
func MSYSQuoting(*exec.Cmd) {}

// Group puts cmd in a process group of its own, so Stop reaches everything it starts.
func Group(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.Setpgid = true
	dieWithParent(cmd.SysProcAttr)
}

// Alive says whether pid names a running process (one we may not signal still counts). One that has ended does not,
// though a signal still reaches it until its parent collects it: in a container whose first program is `sleep infinity`
// nobody ever does.
func Alive(pid int) bool {
	if pid < 2 {
		return false
	}
	err := syscall.Kill(pid, 0)
	return (err == nil || errors.Is(err, syscall.EPERM)) && !ended(pid)
}

// Terminate asks pid to exit (SIGTERM).
func Terminate(pid int) error {
	if pid < 2 {
		return syscall.ESRCH
	}
	return syscall.Kill(pid, syscall.SIGTERM)
}

// Kill ends pid at once (SIGKILL).
func Kill(pid int) error {
	if pid < 2 {
		return syscall.ESRCH
	}
	return syscall.Kill(pid, syscall.SIGKILL)
}

func terminateTree(cmd *exec.Cmd) { signalTree(cmd.Process.Pid, syscall.SIGTERM) }

func killTree(cmd *exec.Cmd) { signalTree(cmd.Process.Pid, syscall.SIGKILL) }

func signalTree(pid int, signal syscall.Signal) {
	if pid < 2 {
		return
	}
	if syscall.Kill(-pid, signal) != nil {
		_ = syscall.Kill(pid, signal)
	}
}

// A process group has everything that a command starts: there is no more to keep.
func keep(*exec.Cmd)  {}
func letGo(*exec.Cmd) {}
