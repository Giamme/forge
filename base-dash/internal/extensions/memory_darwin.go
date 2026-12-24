package extensions

import "golang.org/x/sys/unix"

// memory is how many bytes of memory this computer has.
func memory() (uint64, bool) {
	n, err := unix.SysctlUint64("hw.memsize")
	return n, err == nil
}
