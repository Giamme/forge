package browser

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/proc"
)

// WindowVariable names the app's own window program, forge-dash-window, when it is not the one beside
// forge-dash: a build of one's own.
const WindowVariable = "FORGE_DASH_WINDOW"

// WindowLog is where the app's window writes what it has to say, in the app's state folder.
const WindowLog = "window.log"

// DesktopWait is how long `forge dash open` waits for the app's window to say its page is up (tests
// wait less). WebView2's first start on a fresh Windows took 20 s in CI.
var DesktopWait = 45 * time.Second

// maxWindowLog is the size past which the window's log starts again.
const maxWindowLog = 1 << 20

// ErrNoWindow is FindWindow's answer when WindowVariable names no program.
var ErrNoWindow = errors.New(WindowVariable + " names no program")

// WindowProgram is the window program's file name on goos.
func WindowProgram(goos string) string {
	if goos == "windows" {
		return "forge-dash-window.exe"
	}
	return "forge-dash-window"
}

// FindWindow finds the app's own window, forge-dash-window: the program WindowVariable names, else the
// one beside self (forge-dash, its links followed), where `forge dash install` and `make` put it. It is
// "" when there is none, and on a Linux with no display to show it on.
func (m Machine) FindWindow(self string) (string, error) {
	if named := strings.TrimSpace(m.Getenv(WindowVariable)); named != "" {
		if !m.Exists(named) {
			return "", ErrNoWindow
		}
		return named, nil
	}
	if self == "" {
		return "", nil
	}
	if m.OS != "darwin" && m.OS != "windows" && m.Getenv("DISPLAY") == "" && m.Getenv("WAYLAND_DISPLAY") == "" {
		return "", nil
	}
	dir := filepath.Dir(self)
	if m.Resolve != nil {
		if resolved, err := m.Resolve(self); err == nil {
			dir = filepath.Dir(resolved)
		}
	}
	program := filepath.Join(dir, WindowProgram(m.OS))
	if !m.Exists(program) {
		return "", nil
	}
	return program, nil
}

// Desktop opens link in the app's own window, program (FindWindow), and returns once the window says
// its page is up, or with why it did not open: the window's own last words, or its silence for
// DesktopWait (it is stopped then). The link carries the launch's token, so it goes to the window on
// its standard input, never on its command line. The window keeps its size in stateDir and writes to
// <stateDir>/window.log. env is added to its environment.
func (m Machine) Desktop(program, stateDir, link string, env ...string) error {
	if err := os.MkdirAll(stateDir, 0o700); err != nil {
		return err
	}
	// one file a launch: two `forge dash open` at once each wait for their own window
	ready := filepath.Join(stateDir, fmt.Sprintf("window-%d.ready", os.Getpid()))
	_ = os.Remove(ready)
	defer os.Remove(ready)

	logPath := filepath.Join(stateDir, WindowLog)
	flags := os.O_WRONLY | os.O_CREATE | os.O_APPEND
	if info, err := os.Stat(logPath); err == nil && info.Size() > maxWindowLog {
		flags |= os.O_TRUNC
	}
	logFile, err := os.OpenFile(logPath, flags, 0o600)
	if err != nil {
		return err
	}
	from, _ := logFile.Seek(0, io.SeekEnd)

	cmd := exec.Command(program, "--state", stateDir, "--ready-file", ready)
	cmd.Dir = stateDir
	cmd.Env = append(os.Environ(), env...)
	cmd.Stdout = logFile
	cmd.Stderr = logFile
	stdin, err := cmd.StdinPipe()
	if err != nil {
		logFile.Close()
		return err
	}
	proc.DetachWindowed(cmd)
	err = cmd.Start()
	logFile.Close() // the window has its own
	if err != nil {
		return err
	}
	_, _ = io.WriteString(stdin, link+"\n")
	_ = stdin.Close()

	exited := make(chan error, 1)
	go func() { exited <- cmd.Wait() }()
	tick := time.NewTicker(50 * time.Millisecond)
	defer tick.Stop()
	deadline := time.After(DesktopWait)
	for {
		select {
		case err := <-exited:
			if exists(ready) {
				return nil
			}
			if said := lastWords(logPath, from); said != "" {
				return errors.New(said)
			}
			if err == nil {
				return errors.New("it closed at once")
			}
			return fmt.Errorf("it ended: %v; see %s", err, logPath)
		case <-tick.C:
			if exists(ready) {
				return nil
			}
		case <-deadline:
			_ = cmd.Process.Kill()
			<-exited
			return fmt.Errorf("it did not show the app in %s; see %s", DesktopWait, logPath)
		}
	}
}

func exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// lastWords is the window's last line of its own in its log since from, its "forge-dash-window: "
// left off; else its last line of words.
func lastWords(logPath string, from int64) string {
	file, err := os.Open(logPath)
	if err != nil {
		return ""
	}
	defer file.Close()
	if _, err := file.Seek(from, io.SeekStart); err != nil {
		return ""
	}
	own, last := "", ""
	scanner := bufio.NewScanner(io.LimitReader(file, maxWindowLog))
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if strings.Trim(line, "* ") == "" {
			continue
		}
		last = line
		if rest, ok := strings.CutPrefix(line, "forge-dash-window: "); ok {
			own = rest
		}
	}
	said := own
	if said == "" {
		said = last
	}
	if len(said) > 400 {
		said = said[:400] + "…"
	}
	return said
}
