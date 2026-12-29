//go:build linux

package proc

import (
	"os"
	"strconv"
	"strings"
	"syscall"
)

// dieWithParent has Linux end the child when the app dies without cleaning up (a kill -9).
func dieWithParent(attr *syscall.SysProcAttr) {
	attr.Pdeathsig = syscall.SIGTERM
}

// Program is the path of the program that pid runs, "" when it cannot be told (another user's, or gone).
func Program(pid int) string {
	path, err := os.Readlink("/proc/" + strconv.Itoa(pid) + "/exe")
	if err != nil {
		return ""
	}
	return strings.TrimSuffix(path, " (deleted)") // an update replaced the file since
}
