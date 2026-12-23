package proc

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync"
	"testing"
	"time"
)

// shell is a shell for a test: on Windows Git Bash, which runs forge there.
func shell(t *testing.T) string {
	t.Helper()
	if runtime.GOOS != "windows" {
		return "sh"
	}
	path := filepath.Join(os.Getenv("ProgramFiles"), "Git", "bin", "bash.exe")
	if _, err := os.Stat(path); err != nil {
		t.Skip("needs Git Bash")
	}
	return path
}

// said closes itself once something is written to it.
type said struct {
	once  sync.Once
	first chan struct{}
}

func (s *said) Write(text []byte) (int, error) {
	s.once.Do(func() { close(s.first) })
	return len(text), nil
}

func TestStopEndsAProgramWhoseStarterIsGone(t *testing.T) {
	out := &said{first: make(chan struct{})}
	// The shell in brackets ends at once: nobody is above the program that it leaves behind.
	cmd := exec.Command(shell(t), "-c", "(sleep 60 &); echo on; sleep 60")
	cmd.Stdout = out // Wait waits until nobody has the output any more
	Group(cmd)
	if err := Start(cmd); err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() {
		_ = Wait(cmd)
		close(done)
	}()
	select {
	case <-out.first:
	case <-time.After(30 * time.Second):
		t.Error("it did not start")
	}
	Stop(cmd, done, 2*time.Second)
	select {
	case <-done:
	default:
		t.Error("a program that the command started is still there, and keeps its output open")
	}
}

func TestWhatACommandLeavesOnPurposeGoesOn(t *testing.T) {
	mark := filepath.Join(t.TempDir(), "mark")
	cmd := exec.Command(shell(t), "-c", `(sleep 1; echo there > "$MARK") > /dev/null 2>&1 &`)
	cmd.Env = append(os.Environ(), "MARK="+filepath.ToSlash(mark))
	Group(cmd)
	if err := Start(cmd); err != nil {
		t.Fatal(err)
	}
	if err := Wait(cmd); err != nil {
		t.Fatal(err)
	}
	for end := time.Now().Add(20 * time.Second); time.Now().Before(end); time.Sleep(100 * time.Millisecond) {
		if text, err := os.ReadFile(mark); err == nil && len(text) > 0 {
			return
		}
	}
	t.Error("a program that the command left running ended with it")
}
