//go:build unix && !linux

package proc

import (
	"context"
	"os/exec"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// dieWithParent: no such switch outside Linux. The data server's idle exit covers a hard kill there.
func dieWithParent(*syscall.SysProcAttr) {}

// ended: the first program of a Mac collects whatever has ended.
func ended(int) bool { return false }

// Program is the path of the program that pid runs, "" when it cannot be told.
func Program(pid int) string {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "ps", "-o", "comm=", "-p", strconv.Itoa(pid)).Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}
