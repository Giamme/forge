package main

import (
	"os/exec"
	"syscall"
)

// hideConsole keeps a program of the command line from opening a console window of its own.
func hideConsole(cmd *exec.Cmd) {
	const createNoWindow = 0x08000000
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: createNoWindow}
}
