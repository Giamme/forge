//go:build windows

package proc

import (
	"os"
	"os/exec"
	"slices"
	"testing"
	"time"
)

func TestWindowsTellsWhatACommandStarted(t *testing.T) {
	cmd := exec.Command("cmd", "/c", "cmd /c ping -n 60 127.0.0.1 > nul")
	Group(cmd)
	if err := Start(cmd); err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() {
		_ = Wait(cmd)
		close(done)
	}()
	defer Stop(cmd, done, 2*time.Second)
	within := func(what string, holds func() bool) {
		t.Helper()
		for deadline := time.Now().Add(30 * time.Second); !holds(); time.Sleep(50 * time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatalf("%s: %v", what, treeOf(cmd.Process.Pid, processes()))
			}
		}
	}
	var all map[int]process
	within("two shells and what the second one runs", func() bool {
		all = processes()
		return len(treeOf(cmd.Process.Pid, all)) >= 3 && slices.Contains(treeOf(os.Getpid(), all), cmd.Process.Pid)
	})
	// Ended by who started whom alone, without the job.
	of := treeOf(cmd.Process.Pid, all)
	for _, one := range of {
		end(one, all[one].started)
	}
	within("all of them are gone", func() bool {
		now := processes()
		return !slices.ContainsFunc(of, func(one int) bool { return now[one].started == all[one].started && Alive(one) })
	})
}
