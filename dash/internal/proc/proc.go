// Package proc starts and ends the processes the app runs: the detached server, and children that
// must not outlive it.
package proc

import (
	"os/exec"
	"time"
)

// Start starts cmd, which Group was told of, and keeps what Stop needs to find everything that it starts. Wait ends
// that.
func Start(cmd *exec.Cmd) error {
	if err := cmd.Start(); err != nil {
		return err
	}
	keep(cmd)
	return nil
}

// Wait waits for a command that Start started.
func Wait(cmd *exec.Cmd) error {
	defer letGo(cmd)
	return cmd.Wait()
}

// Stop ends cmd's process and everything it started: a polite signal first where the system has one,
// then, after grace, a kill. It waits for the process and returns once it is gone.
func Stop(cmd *exec.Cmd, done <-chan struct{}, grace time.Duration) {
	if cmd == nil || cmd.Process == nil {
		return
	}
	terminateTree(cmd.Process.Pid)
	endKept(cmd)
	select {
	case <-done:
		return
	case <-time.After(grace):
	}
	killTree(cmd.Process.Pid)
	select {
	case <-done:
	case <-time.After(5 * time.Second):
	}
}

// WaitGone waits up to timeout for pid to exit and says whether it did.
func WaitGone(pid int, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	for Alive(pid) {
		if time.Now().After(deadline) {
			return false
		}
		time.Sleep(50 * time.Millisecond)
	}
	return true
}
