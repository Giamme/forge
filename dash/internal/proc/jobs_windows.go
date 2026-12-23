//go:build windows

package proc

import (
	"os/exec"
	"sync"

	"golang.org/x/sys/windows"
)

// Windows knows of each process which one started it, and no more once that one is gone. So taskkill /T misses a program
// whose own starter has ended, or that is just being started: Git Bash's bash.exe is only a launcher of the real one, and
// where it was ended first the real one stayed, did nothing and kept the output open. A job has all that a command starts,
// whoever of them is still there.

// job is the job of one command, until the command is over.
type job struct {
	mu     sync.Mutex
	handle windows.Handle
}

var jobs sync.Map // *exec.Cmd -> *job

// keep puts a command that has just started into a job of its own. Git Bash's launcher takes some 20 ms to start the real
// one, so nothing is started before. Without a job, taskkill has to do.
//
// The job lets nothing out (JOB_OBJECT_LIMIT_BREAKAWAY_OK is not set): the programs of Git Bash leave every job that
// allows it.
func keep(cmd *exec.Cmd) {
	handle, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return
	}
	if assign(handle, uint32(cmd.Process.Pid)) != nil {
		_ = windows.CloseHandle(handle)
		return
	}
	jobs.Store(cmd, &job{handle: handle})
}

func assign(handle windows.Handle, pid uint32) error {
	process, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, pid)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(process)
	return windows.AssignProcessToJobObject(handle, process)
}

// letGo closes the job of a command that is over. What it left running on purpose goes on.
func letGo(cmd *exec.Cmd) {
	if kept, ok := jobs.LoadAndDelete(cmd); ok {
		j := kept.(*job)
		j.mu.Lock()
		defer j.mu.Unlock()
		_ = windows.CloseHandle(j.handle)
		j.handle = 0
	}
}

// endKept ends everything that is in the command's job.
func endKept(cmd *exec.Cmd) {
	if kept, ok := jobs.Load(cmd); ok {
		j := kept.(*job)
		j.mu.Lock()
		defer j.mu.Unlock()
		if j.handle != 0 {
			_ = windows.TerminateJobObject(j.handle, 1)
		}
	}
}
