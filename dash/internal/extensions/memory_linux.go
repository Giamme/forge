package extensions

import "golang.org/x/sys/unix"

// memory is how many bytes of memory this computer has.
func memory() (uint64, bool) {
	var s unix.Sysinfo_t
	if err := unix.Sysinfo(&s); err != nil {
		return 0, false
	}
	return uint64(s.Totalram) * uint64(s.Unit), true
}
