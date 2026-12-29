//go:build unix && !linux && !darwin

package term

// sessionMembers cannot list a session's processes on this system: Hangup falls back to the
// session's first process group.
func sessionMembers(int) ([]int, bool) { return nil, false }
