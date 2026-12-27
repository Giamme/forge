package proc

import (
	"os/exec"
	"syscall"
	"testing"
	"time"
)

func TestAProgramThatHasEndedDoesNotRunThoughNobodyCollectedIt(t *testing.T) {
	cmd := exec.Command("cat")
	in, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = cmd.Wait() }() // only this collects it
	pid := cmd.Process.Pid
	if !Alive(pid) {
		t.Fatal("it runs, and Alive says that it does not")
	}
	_ = in.Close()
	if !WaitGone(pid, 10*time.Second) {
		t.Error("it has ended, and Alive says that it runs")
	}
	if err := syscall.Kill(pid, 0); err != nil {
		t.Errorf("its number is not taken any more (%v): this test shows nothing", err)
	}
}
