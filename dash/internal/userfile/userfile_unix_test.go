//go:build unix

package userfile

import (
	"syscall"
	"testing"
	"time"
)

func TestAPipeIsNotWaitedFor(t *testing.T) {
	f := open(t, "prefs.json")
	if err := syscall.Mkfifo(f.Path, 0o600); err != nil {
		t.Skip(err)
	}
	done := make(chan error, 1)
	go func() {
		_, err := f.Read()
		done <- err
	}()
	select {
	case err := <-done:
		if err == nil {
			t.Fatal("a pipe was read")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("it waits for the pipe's other end")
	}
}

func TestALogThatIsAPipeIsNotWaitedFor(t *testing.T) {
	f := open(t, "commands.jsonl")
	if err := syscall.Mkfifo(f.Path, 0o600); err != nil {
		t.Skip(err)
	}
	done := make(chan error, 2)
	go func() {
		done <- EachLine(f.Path, func([]byte) {})
		_, err := AddLine(f.Path, []byte("x"))
		done <- err
	}()
	for range 2 {
		select {
		case err := <-done:
			if err == nil {
				t.Fatal("a pipe was taken for a log")
			}
		case <-time.After(5 * time.Second):
			t.Fatal("it waits for the pipe's other end")
		}
	}
}
