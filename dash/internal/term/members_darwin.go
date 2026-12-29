package term

import "golang.org/x/sys/unix"

// sZomb is a zombie's p_stat (sys/proc.h).
const sZomb = 5

// sessionMembers lists the processes of session sid that are still running (not zombies): every
// process from the kern.proc.all sysctl, then getsid for each.
func sessionMembers(sid int) ([]int, bool) {
	procs, err := unix.SysctlKinfoProcSlice("kern.proc.all")
	if err != nil {
		return nil, false
	}
	var pids []int
	for i := range procs {
		proc := &procs[i].Proc
		if proc.P_pid <= 1 || proc.P_stat == sZomb {
			continue
		}
		if session, err := unix.Getsid(int(proc.P_pid)); err == nil && session == sid {
			pids = append(pids, int(proc.P_pid))
		}
	}
	return pids, true
}
