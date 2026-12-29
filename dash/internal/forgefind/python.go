package forgefind

import (
	"context"
	"errors"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// MinPython is the oldest Python forge supports (docs/install.md).
const MinPython = "3.9"

// Python is a command that runs Python 3, e.g. ["python3"] or, on Windows, ["py", "-3"].
type Python struct {
	Command []string `json:"command"`
	Version string   `json:"version"`
}

// ErrNoPython means no usable Python 3.9 or later was found.
var ErrNoPython = errors.New("no Python 3.9 or later was found")

// LookPath is exec.LookPath, replaceable in tests.
var LookPath = exec.LookPath

// FindPython finds the Python forge-ui's server runs on: python3 on PATH, or on Windows the py launcher, python3 or
// python. Those in Windows' own folder WindowsApps are asked last: Python's install manager and the Store's Pythons
// have their commands there, but where none is installed the ones there only name the Store.
func FindPython(goos string) (Python, error) {
	candidates := [][]string{{"python3"}}
	if goos == "windows" {
		candidates = [][]string{{"py", "-3"}, {"python3"}, {"python"}}
	}
	var commands, aliases [][]string
	for _, candidate := range candidates {
		path, err := LookPath(candidate[0])
		if err != nil {
			continue
		}
		command := append([]string{path}, candidate[1:]...)
		if goos == "windows" && strings.Contains(strings.ToLower(filepath.ToSlash(path)), "/windowsapps/") {
			aliases = append(aliases, command)
		} else {
			commands = append(commands, command)
		}
	}
	for _, command := range append(commands, aliases...) {
		version, executable, err := pythonVersion(command)
		if err != nil || CompareVersions(version, MinPython) < 0 {
			continue
		}
		// Run the interpreter itself, not a launcher (py.exe, a pyenv shim) in front of it: then the
		// pid forge-ui reports in its health answer is the pid of the process the app started.
		if executable != "" && filepath.IsAbs(executable) {
			command = []string{executable}
		}
		return Python{Command: command, Version: version}, nil
	}
	return Python{}, ErrNoPython
}

// pythonVersion is the interpreter's version and its own executable path.
func pythonVersion(command []string) (version, executable string, err error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	args := append(append([]string{}, command[1:]...), "-X", "utf8", "-I", "-c",
		"import sys; print('%d.%d.%d' % sys.version_info[:3]); print(sys.executable or '')")
	cmd := exec.CommandContext(ctx, command[0], args...)
	// Where it has no Python yet, the install manager would fetch one now, and be ended in the middle of it.
	cmd.Env = append(cmd.Environ(), "PYTHON_MANAGER_AUTOMATIC_INSTALL=false")
	cmd.WaitDelay = time.Second // a launcher (py, a shim) may be ended before the python that it started
	out, err := cmd.Output()
	if err != nil {
		return "", "", err
	}
	lines := strings.Split(strings.ReplaceAll(string(out), "\r\n", "\n"), "\n")
	version = strings.TrimSpace(lines[0])
	if len(lines) > 1 {
		executable = strings.TrimSpace(lines[1])
	}
	return version, executable, nil
}
