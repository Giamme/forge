//go:build !windows

package paths

import "syscall"

func held(error) bool { return false }

// noRoom is what the system says when a disk is full, or somebody's share of it.
var noRoom = []error{syscall.ENOSPC, syscall.EDQUOT}
