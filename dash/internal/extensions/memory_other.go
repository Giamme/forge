//go:build !linux && !darwin && !windows

package extensions

// memory is not known here.
func memory() (uint64, bool) { return 0, false }
