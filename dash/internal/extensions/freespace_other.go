//go:build !linux && !darwin && !windows

package extensions

// freeSpace is not known here, so nothing is refused for want of it.
func freeSpace(string) (int64, bool) { return 0, false }
