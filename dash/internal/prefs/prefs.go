// Package prefs keeps the page's settings, such as the theme and the saved layouts, in one JSON object
// on disk (<config home>/forge/dash/prefs.json), so they outlive the browser's storage for one port
// and follow the user to another browser.
package prefs

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"regexp"
	"slices"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/userfile"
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
// every change, so a crash leaves the old or the new settings, never half of them. The file is the
// user's too: one that was edited meanwhile is read again before a change goes into it, one that cannot
// be read is not written over, and what the app does not know in it stays.
type Store struct {
	path   string
	mu     sync.Mutex
	file   userfile.File
	values map[string]json.RawMessage
	other  map[string]json.RawMessage // under names that are no setting's
	unread error                      // why the file that is there was not read; nothing is written then
}

// Path is the settings file's path: other files of the user's settings sit beside it.
func (s *Store) Path() string {
	return s.path
}

// Open reads the settings at path. A missing file is no settings; a file that is not a JSON object is
// moved aside to <path>.broken-<time> (the returned note says so) and the settings start empty; one
// that cannot be read is left as it is, and until it can be read every change is refused.
func Open(path string) (*Store, string) {
	s := &Store{path: path, file: userfile.File{Path: path, Name: "the settings file", Most: MaxBytes}, values: map[string]json.RawMessage{}}
	return s, s.read()
}

// read takes the settings from the file. Without one, or with one that is moved aside, the store keeps
// those it has. Called with mu held.
func (s *Store) read() (note string) {
	data, err := s.file.Read()
	s.unread = err
	if err != nil {
		return err.Error()
	}
	if data == nil {
		return ""
	}
	var values map[string]json.RawMessage
	if err := json.Unmarshal(data, &values); err != nil || values == nil {
		aside, err := s.file.Aside(time.Now())
		if err != nil {
			s.unread = fmt.Errorf("the settings file (%s) is not valid JSON and could not be moved aside: %w", s.path, err)
			return s.unread.Error()
		}
		return fmt.Sprintf("the settings file was not valid JSON; it was moved to %s", aside)
	}
	s.values, s.other = map[string]json.RawMessage{}, map[string]json.RawMessage{}
	for key, value := range values {
		if keyPattern.MatchString(key) {
			s.values[key] = value
		} else {
			s.other[key] = value
		}
	}
	return ""
}

// current reads the file again when it is another than the one last read or written: it was edited, or it
// could not be read then. Called with mu held, before a change.
func (s *Store) current() error {
	if s.unread != nil || s.file.Changed() {
		s.read()
	}
	return s.unread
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
	if err := s.current(); err != nil {
		return err
	}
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
	if err := s.current(); err != nil {
		return err
	}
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
	all := make(map[string]json.RawMessage, len(values)+len(s.other))
	maps.Copy(all, s.other)
	maps.Copy(all, values)
	var buf bytes.Buffer
	buf.WriteString("{")
	for i, key := range slices.Sorted(maps.Keys(all)) {
		if i > 0 {
			buf.WriteString(",")
		}
		name, _ := json.Marshal(key)
		fmt.Fprintf(&buf, "\n  %s: %s", name, all[key])
	}
	buf.WriteString("\n}\n")
	if buf.Len() > MaxBytes {
		return ErrTooLarge
	}
	if err := s.file.Replace(buf.Bytes()); err != nil {
		return err
	}
	s.values = values
	return nil
}
