//go:build windows

package proc

import (
	"os/exec"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

// kept is what a command that runs is ended by, until it is over.
//
// Windows knows of each process which one started it, by the number that one had, and no more once it is gone (tree.go).
// So what a command started is not found by that alone where its own starter has ended, or where it is just being
// started: Git Bash's bash.exe is only a launcher of the real one, and where it was ended first the real one stayed, did
// nothing and kept the output open. A job has all that a command starts, whoever of them is still there. What the command
// started before it was in its job is found by its starter: on a busy computer Git Bash's launcher can be faster.
type kept struct {
	mu      sync.Mutex
	process windows.Handle // while it is open, no other process gets the command's number
	job     windows.Handle // 0 where Windows gave none
}

var running sync.Map // *exec.Cmd -> *kept

// keep puts a command that has just started into a job of its own.
//
// The job lets nothing out (JOB_OBJECT_LIMIT_BREAKAWAY_OK is not set): the programs of Git Bash leave every job that
// allows it.
func keep(cmd *exec.Cmd) {
	const rights = windows.PROCESS_SET_QUOTA | windows.PROCESS_TERMINATE | windows.PROCESS_QUERY_LIMITED_INFORMATION
	process, err := windows.OpenProcess(rights, false, uint32(cmd.Process.Pid))
	if err != nil {
		return
	}
	k := &kept{process: process}
	if job, err := windows.CreateJobObject(nil, nil); err == nil {
		if windows.AssignProcessToJobObject(job, process) == nil {
			k.job = job
		} else {
			_ = windows.CloseHandle(job)
		}
	}
	running.Store(cmd, k)
}

// letGo is for a command that is over. What it left running on purpose goes on.
func letGo(cmd *exec.Cmd) {
	if found, ok := running.LoadAndDelete(cmd); ok {
		k := found.(*kept)
		k.mu.Lock()
		defer k.mu.Unlock()
		for _, handle := range []windows.Handle{k.job, k.process} {
			if handle != 0 {
				_ = windows.CloseHandle(handle)
			}
		}
		k.job, k.process = 0, 0
	}
}

// Windows has no polite way: both end the command and all that it started at once.
func terminateTree(cmd *exec.Cmd) { killTree(cmd) }

func killTree(cmd *exec.Cmd) {
	found, ok := running.Load(cmd)
	if !ok {
		return // it is over, and its number can be another's by now
	}
	k := found.(*kept)
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.process == 0 {
		return
	}
	pid, all := cmd.Process.Pid, processes()
	all[pid] = process{started: startOf(k.process)} // it can have ended before what it started
	for _, one := range treeOf(pid, all) {
		end(one, all[one].started)
	}
	if k.job != 0 {
		_ = windows.TerminateJobObject(k.job, 1)
	}
}

// processes are all that run now, by their numbers.
func processes() map[int]process {
	all := map[int]process{}
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return all
	}
	defer windows.CloseHandle(snapshot)
	var entry windows.ProcessEntry32
	entry.Size = uint32(unsafe.Sizeof(entry))
	for err = windows.Process32First(snapshot, &entry); err == nil; err = windows.Process32Next(snapshot, &entry) {
		one := process{parent: int(entry.ParentProcessID)}
		if handle, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, entry.ProcessID); err == nil {
			one.started = startOf(handle)
			_ = windows.CloseHandle(handle)
		}
		all[int(entry.ProcessID)] = one
	}
	return all
}

// startOf is when a process started, 0 where Windows does not say.
func startOf(process windows.Handle) int64 {
	var started, ended, kernel, user windows.Filetime
	if windows.GetProcessTimes(process, &started, &ended, &kernel, &user) != nil {
		return 0
	}
	return started.Nanoseconds()
}

// end ends the process that has a number, if it is still the one that started then.
func end(pid int, started int64) {
	handle, err := windows.OpenProcess(windows.PROCESS_TERMINATE|windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		return
	}
	defer windows.CloseHandle(handle)
	if startOf(handle) == started {
		_ = windows.TerminateProcess(handle, 1)
	}
}
