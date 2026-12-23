// Package prefs keeps the page's settings, such as the theme and the saved layouts, in one JSON object
// on disk (<config home>/forge/dash/prefs.json), so they outlive the browser's storage for one port
// and follow the user to another browser.
package prefs

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/paths"
)

// MaxBytes caps the whole file: settings, not data.
const MaxBytes = 1 << 20

var keyPattern = regexp.MustCompile(`^[a-z][a-z0-9._-]{0,63}$`)

// ErrKey is returned for a key that is not a short lower-case name.
var ErrKey = errors.New("a setting's name is 1 to 64 characters: lower-case letters, digits, '.', '_' and '-', starting with a letter")

// ErrNotJSON is returned for a value that is not JSON.
var ErrNotJSON = errors.New("the value is not JSON")

// ErrTooLarge is returned when a change would make the settings larger than MaxBytes.
var ErrTooLarge = fmt.Errorf("the settings would be larger than %d bytes", MaxBytes)

// Store is the settings file. Its methods are safe for concurrent use; the file is replaced whole on
// every change, so a crash leaves the old or the new settings, never half of them.
type Store struct {
	path   string
	mu     sync.Mutex
	values map[string]json.RawMessage
}

// Path is the settings file's path: other files of the user's settings sit beside it.
func (s *Store) Path() string {
	return s.path
}

// Open reads the settings at path. A missing file is no settings; a file that is not a JSON object is
// moved aside to <path>.broken-<time> (the returned note says so) and the settings start empty.
func Open(path string) (*Store, string) {
	s := &Store{path: path, values: map[string]json.RawMessage{}}
	data, err := os.ReadFile(path)
	if err != nil {
		return s, ""
	}
	var values map[string]json.RawMessage
	if err := json.Unmarshal(data, &values); err != nil || values == nil {
		aside := fmt.Sprintf("%s.broken-%s", path, time.Now().Format("20060102-150405"))
		if os.Rename(path, aside) == nil {
			return s, fmt.Sprintf("the settings file was not valid JSON; it was moved to %s", aside)
		}
		return s, "the settings file is not valid JSON and could not be moved aside"
	}
	for key, value := range values {
		if keyPattern.MatchString(key) {
			s.values[key] = value
		}
	}
	return s, ""
}

// All is every setting.
func (s *Store) All() map[string]json.RawMessage {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make(map[string]json.RawMessage, len(s.values))
	for key, value := range s.values {
		out[key] = value
	}
	return out
}

// String is a setting that holds a JSON string; "" when it is not set or not a string.
func (s *Store) String(key string) string {
	s.mu.Lock()
	raw, ok := s.values[key]
	s.mu.Unlock()
	var value string
	if !ok || json.Unmarshal(raw, &value) != nil {
		return ""
	}
	return value
}

// Bool is a setting that holds a JSON true or false, and whether it is set to one.
func (s *Store) Bool(key string) (value, ok bool) {
	s.mu.Lock()
	raw, set := s.values[key]
	s.mu.Unlock()
	if !set || json.Unmarshal(raw, &value) != nil {
		return false, false
	}
	return value, true
}

// Set stores value, which must be JSON, under key.
func (s *Store) Set(key string, value []byte) error {
	if !keyPattern.MatchString(key) {
		return ErrKey
	}
	value = bytes.TrimSpace(value)
	if !json.Valid(value) {
		return ErrNotJSON
	}
	var compact bytes.Buffer
	if err := json.Compact(&compact, value); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	next := make(map[string]json.RawMessage, len(s.values)+1)
	for k, v := range s.values {
		next[k] = v
	}
	next[key] = compact.Bytes()
	return s.write(next)
}

// Delete removes key; a key that is not there is no error.
func (s *Store) Delete(key string) error {
	if !keyPattern.MatchString(key) {
		return ErrKey
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.values[key]; !ok {
		return nil
	}
	next := make(map[string]json.RawMessage, len(s.values))
	for k, v := range s.values {
		if k != key {
			next[k] = v
		}
	}
	return s.write(next)
}

// write replaces the file with values and, once that worked, the store's copy. Called with mu held.
func (s *Store) write(values map[string]json.RawMessage) error {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	var buf bytes.Buffer
	buf.WriteString("{\n")
	for i, key := range keys {
		name, _ := json.Marshal(key)
		fmt.Fprintf(&buf, "  %s: %s", name, values[key])
		if i < len(keys)-1 {
			buf.WriteString(",")
		}
		buf.WriteString("\n")
	}
	buf.WriteString("}\n")
	if buf.Len() > MaxBytes {
		return ErrTooLarge
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(s.path), ".prefs-*.json")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if err := tmp.Chmod(0o600); err != nil && !errors.Is(err, errors.ErrUnsupported) {
		tmp.Close()
		return err
	}
	if _, err := tmp.Write(buf.Bytes()); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := paths.Replace(tmp.Name(), s.path); err != nil {
		return err
	}
	s.values = values
	return nil
}
