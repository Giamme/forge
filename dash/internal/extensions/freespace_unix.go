//go:build linux || darwin

package extensions

import "golang.org/x/sys/unix"

// freeSpace is how many bytes the user may still write in the folder's file system.
func freeSpace(dir string) (int64, bool) {
	var s unix.Statfs_t
	if err := unix.Statfs(dir, &s); err != nil {
		return 0, false
	}
	return int64(s.Bavail) * int64(s.Bsize), true
}
