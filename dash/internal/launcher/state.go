// Package launcher is `forge dash open`, `status` and `stop`: one app server per user, started
// detached, reused by every later `open`, recorded in a state file behind a lock so that two launchers
// never start two servers. It follows `forge ui open` (scripts/forge-ui.py).
//
// State lives in <state home>/forge/dash: server.json (what was started, 0600: it holds the token),
// server.log (the server's output) and lock.
package launcher

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"
)

// State is server.json: the running server as the launcher that started it recorded it.
type State struct {
	PID      int    `json:"pid"`
	Program  string `json:"program,omitempty"` // the program that was started
	Port     int    `json:"port"`
	Build    string `json:"build"`
	Version  string `json:"version"`
	Token    string `json:"token"`
	ReadOnly bool   `json:"read_only"`
	Forge    string `json:"forge,omitempty"`
	Started  string `json:"started"`
	Log      string `json:"log"`
}

const (
	stateFile = "server.json"
	logFile   = "server.log"
	lockFile  = "lock"
	maxState  = 64 << 10
)

// ReadState is server.json, or nil when it is missing, unreadable, not a regular file or not a state.
func ReadState(dir string) *State {
	file, err := openRegular(filepath.Join(dir, stateFile), os.O_RDONLY)
	if err != nil {
		return nil
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxState))
	if err != nil {
		return nil
	}
	var state State
	if json.Unmarshal(data, &state) != nil || state.PID < 1 || state.Port < 1 || state.Port > 65535 {
		return nil
	}
	return &state
}

// WriteState replaces server.json in one step (a temporary file renamed over it), readable by the
// user only.
func WriteState(dir string, state *State) error {
	data, err := json.MarshalIndent(state, "", " ")
	if err != nil {
		return err
	}
	temp, err := os.CreateTemp(dir, stateFile+".*")
	if err != nil {
		return err
	}
	name := temp.Name()
	_, err = temp.Write(append(data, '\n'))
	if closeErr := temp.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Chmod(name, 0o600)
	}
	if err == nil {
		err = os.Rename(name, filepath.Join(dir, stateFile))
	}
	if err != nil {
		_ = os.Remove(name)
	}
	return err
}

// RemoveState deletes server.json; a missing one is not an error.
func RemoveState(dir string) error {
	err := os.Remove(filepath.Join(dir, stateFile))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

// ErrLockBusy means another launcher held the lock past the wait.
var ErrLockBusy = errors.New("another forge dash is holding the lock")

// Lock is an exclusive lock on <state>/lock, held while a launcher reads, starts or stops the server.
type Lock struct {
	file *os.File
}

// AcquireLock takes the lock, waiting up to wait for another launcher to let it go.
func AcquireLock(dir string, wait time.Duration) (*Lock, error) {
	file, err := openRegular(filepath.Join(dir, lockFile), os.O_WRONLY|os.O_CREATE)
	if err != nil {
		return nil, err
	}
	deadline := time.Now().Add(wait)
	for {
		busy, err := tryLock(file)
		if err == nil {
			return &Lock{file: file}, nil
		}
		if !busy {
			file.Close()
			return nil, fmt.Errorf("cannot lock %s: %w", file.Name(), err)
		}
		if time.Now().After(deadline) {
			file.Close()
			return nil, ErrLockBusy
		}
		time.Sleep(50 * time.Millisecond)
	}
}

// Release lets the lock go (closing the file releases it).
func (l *Lock) Release() {
	if l != nil && l.file != nil {
		unlock(l.file)
		l.file.Close()
		l.file = nil
	}
}

// openRegular opens path, which must be a regular file. It never blocks on a FIFO or a device someone
// put at one of the state's paths: it opens without waiting, then checks what it opened.
func openRegular(path string, flags int) (*os.File, error) {
	file, err := os.OpenFile(path, flags|openNoBlock, 0o600)
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err != nil {
		file.Close()
		return nil, err
	}
	if !info.Mode().IsRegular() {
		file.Close()
		return nil, fmt.Errorf("%s is not a regular file", path)
	}
	return file, nil
}
