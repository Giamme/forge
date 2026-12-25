//go:build unix

package term

import (
	"errors"
	"io"
	"os"
	"os/exec"
	"sync"
	"syscall"
	"time"

	"github.com/creack/pty"
	"golang.org/x/sys/unix"
)

// unixProgram is a process on a PTY. It leads a session of its own (setsid) with the PTY as its
// controlling terminal, so every process it starts, in whatever process group (a shell's jobs),
// is a member of that session until it leaves it with setsid: Hangup ends the members.
type unixProgram struct {
	cmd    *exec.Cmd
	master *os.File
	sid    int

	mu     sync.Mutex
	closed bool // Hangup has closed master: its descriptor is not to be used
}

func start(sp spec) (program, error) {
	cmd := exec.Command(sp.path, sp.argv[1:]...)
	cmd.Args[0] = sp.argv[0]
	cmd.Dir = sp.dir
	cmd.Env = sp.env
	// StartWithSize makes the process a session leader with the PTY as its terminal, and keeps no
	// copy of the PTY's other end: the output ends when the session's last process lets go of it.
	master, err := pty.StartWithSize(cmd, &pty.Winsize{Cols: uint16(sp.cols), Rows: uint16(sp.rows)})
	if err != nil {
		return nil, notStarted(err)
	}
	return &unixProgram{cmd: cmd, master: master, sid: cmd.Process.Pid}, nil
}

func (p *unixProgram) Read(b []byte) (int, error) {
	n, err := p.master.Read(b)
	// Linux says EIO once no process has the terminal open any more: that is the end of the output.
	if err != nil && (errors.Is(err, syscall.EIO) || errors.Is(err, os.ErrClosed)) {
		err = io.EOF
	}
	return n, err
}

func (p *unixProgram) Write(b []byte) (int, error) { return p.master.Write(b) }

// open runs f while the PTY is open: Hangup closes it under the same lock, so its descriptor is
// never used after (or while) it goes.
func (p *unixProgram) open(f func() error) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return os.ErrClosed
	}
	return f()
}

func (p *unixProgram) Resize(cols, rows int) error {
	return p.open(func() error {
		return pty.Setsize(p.master, &pty.Winsize{Cols: uint16(cols), Rows: uint16(rows)})
	})
}

// size is the terminal's size as the system has it.
func (p *unixProgram) size() (cols, rows int, err error) {
	err = p.open(func() error {
		var inner error
		rows, cols, inner = pty.Getsize(p.master)
		return inner
	})
	return cols, rows, err
}

// readsKeys says whether the program takes each key as it is pressed, as a shell does at its prompt. The terminal shows none
// by itself then.
func (p *unixProgram) readsKeys() bool {
	keys := false
	_ = p.open(func() error {
		mode, err := unix.IoctlGetTermios(int(p.master.Fd()), readTermios)
		keys = err == nil && mode.Lflag&unix.ICANON == 0
		return err
	})
	return keys
}

func (p *unixProgram) Pid() int { return p.sid }

func (p *unixProgram) Wait() int {
	_ = p.cmd.Wait()
	return exitCode(p.cmd.ProcessState)
}

func exitCode(state *os.ProcessState) int {
	if state == nil {
		return -1
	}
	if status, ok := state.Sys().(syscall.WaitStatus); ok && status.Signaled() {
		return 128 + int(status.Signal())
	}
	return state.ExitCode()
}

func (p *unixProgram) Exited() {}

// Foreground is the process group the terminal's keys go to: the program's own (its process id), or that of
// the command a shell runs. 0 when nothing has the terminal any more.
func (p *unixProgram) Foreground() int {
	group := 0
	_ = p.open(func() error {
		var err error
		group, err = unix.IoctlGetInt(int(p.master.Fd()), unix.TIOCGPGRP)
		return err
	})
	return max(group, 0)
}

// Redraw sends SIGWINCH to the terminal's foreground process group (the shell, or what it runs):
// full-screen programs draw their whole screen again on it.
func (p *unixProgram) Redraw() {
	_ = p.open(func() error {
		group, err := unix.IoctlGetInt(int(p.master.Fd()), unix.TIOCGPGRP)
		if err == nil && group > 1 {
			err = unix.Kill(-group, unix.SIGWINCH)
		}
		return err
	})
}

// closeMaster closes the PTY, which hangs it up for what still has its other end.
func (p *unixProgram) closeMaster() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.closed {
		p.closed = true
		_ = p.master.Close()
	}
}

// Hangup does what closing a terminal window does, for every member of the session and not only
// its leader: SIGHUP (and SIGCONT, so a stopped job sees it), then the terminal closes. Whatever
// is still a member after grace (a nohup'd job, say) is killed.
func (p *unixProgram) Hangup(grace time.Duration) {
	members, listed := sessionMembers(p.sid)
	if !listed {
		// No way to list them on this system: the session's first process group, at least.
		_ = unix.Kill(-p.sid, unix.SIGHUP)
		_ = unix.Kill(-p.sid, unix.SIGCONT)
		p.closeMaster()
		time.Sleep(min(grace, 500*time.Millisecond))
		_ = unix.Kill(-p.sid, unix.SIGKILL)
		return
	}
	for _, pid := range members {
		_ = unix.Kill(pid, unix.SIGHUP)
		_ = unix.Kill(pid, unix.SIGCONT)
	}
	p.closeMaster()
	deadline := time.Now().Add(grace)
	for len(members) > 0 && time.Now().Before(deadline) {
		time.Sleep(50 * time.Millisecond)
		members, _ = sessionMembers(p.sid)
	}
	// A member can start another while it is being killed: a few rounds.
	for round := 0; round < 5 && len(members) > 0; round++ {
		for _, pid := range members {
			_ = unix.Kill(pid, unix.SIGKILL)
		}
		time.Sleep(50 * time.Millisecond)
		members, _ = sessionMembers(p.sid)
	}
}
