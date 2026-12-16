//go:build linux

package proc

import "syscall"

// dieWithParent has Linux end the child when the app dies without cleaning up (a kill -9).
func dieWithParent(attr *syscall.SysProcAttr) {
	attr.Pdeathsig = syscall.SIGTERM
}
