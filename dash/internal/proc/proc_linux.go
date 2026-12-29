//go:build linux

package proc

import (
	"bytes"
	"os"
	"strconv"
	"strings"
	"syscall"
)

// dieWithParent has Linux end the child when the app dies without cleaning up (a kill -9).
func dieWithParent(attr *syscall.SysProcAttr) {
	attr.Pdeathsig = syscall.SIGTERM
}

// ended says whether pid has ended and is only still listed, until its parent collects it.
func ended(pid int) bool {
	stat, _ := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/stat")
	fields := strings.Fields(string(stat[bytes.LastIndexByte(stat, ')')+1:])) // the program's name, in brackets, can hold anything
	if len(fields) < 18 || fields[0] != "Z" && fields[0] != "X" {
		return false
	}
	threads, err := strconv.Atoi(fields[17])
	return err == nil && threads < 2 // the first thread of a program can end and others go on
}

// Program is the path of the program that pid runs, "" when it cannot be told (another user's, or gone).
func Program(pid int) string {
	path, err := os.Readlink("/proc/" + strconv.Itoa(pid) + "/exe")
	if err != nil {
		return ""
	}
	return strings.TrimSuffix(path, " (deleted)") // an update replaced the file since
}
