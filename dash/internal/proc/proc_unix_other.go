//go:build unix && !linux

package proc

import "syscall"

// dieWithParent: no such switch outside Linux. The data server's idle exit covers a hard kill there.
func dieWithParent(*syscall.SysProcAttr) {}
