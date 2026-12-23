// Package layouts keeps the user's own layouts of the workbench (C3, #307): each a name and the
// arrangement of panels the page's dock made, in layouts.json beside the app's settings (prefs.json),
// so that they survive a restart and a change of browser. The arrangement is the page's (dockview's JSON); the store
// keeps it as it is, with the version of the page's panel names it was made with, which the page
// migrates when a panel's name changes. The file has a version of its own: an older file is brought up
// to date as it is read, and a newer one (a later forge-dash) is read but never written over.
package layouts

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/Giamme/forge/dash/internal/paths"
)

// Version is the file's format. 1: {"version": 1, "layouts": [...]}. Before it (0) the file was the
// list of layouts alone, each without its panels version.
const Version = 1

const (
	MaxBytes   = 2 << 20 // the whole file
	MaxLayouts = 64
	MaxName    = 60 // characters
)

var idPattern = regexp.MustCompile(`^u-[a-z0-9]{6,32}$`)

var (
	ErrID       = errors.New("a layout's id is u- and 6 to 32 lower-case letters or digits")
	ErrName     = fmt.Errorf("a layout's name is 1 to %d characters, on one line", MaxName)
	ErrTaken    = errors.New("another layout has that name")
	ErrTooMany  = fmt.Errorf("there are %d layouts already: delete one first", MaxLayouts)
	ErrNotJSON  = errors.New("the arrangement is not a JSON object")
	ErrPanels   = errors.New("a layout's panels version is 1 or more")
	ErrTooLarge = fmt.Errorf("the layouts would be larger than %d bytes", MaxBytes)
	ErrNewer    = errors.New("layouts.json was written by a later forge-dash: it is read, and left as it is")
	ErrNotFound = errors.New("no layout has that id")
)

// Layout is one of the user's layouts.
type Layout struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Panels      int             `json:"panels"`      // the version of the page's panel names it was made with
	Arrangement json.RawMessage `json:"arrangement"` // the dock's JSON
	Saved       int64           `json:"saved"`       // when it was saved, Unix seconds
}

type file struct {
	Version int      `json:"version"`
	Layouts []Layout `json:"layouts"`
}

// Store is the layouts file. Its methods are safe for concurrent use; the file is replaced whole on
// every change, so a crash leaves the old or the new layouts, never half of them.
type Store struct {
	path    string
	mu      sync.Mutex
	layouts []Layout
	newer   bool
}

// Open reads the layouts at path. A missing file is no layouts. An older file is migrated (and written
// back on the next change). A file that is not JSON is moved aside to <path>.broken-<time>, and the
// returned note says so; a newer file is kept as it is and the store refuses to change it.
func Open(path string) (*Store, string) {
	s := &Store{path: path}
	data, err := os.ReadFile(path)
	if err != nil {
		return s, ""
	}
	layouts, version, err := parse(data)
	if err != nil {
		aside := fmt.Sprintf("%s.broken-%s", path, time.Now().Format("20060102-150405"))
		if os.Rename(path, aside) == nil {
			return s, fmt.Sprintf("the layouts file was not valid (%v); it was moved to %s", err, aside)
		}
		return s, "the layouts file is not valid and could not be moved aside"
	}
	s.layouts = layouts
	if version > Version {
		s.newer = true
		return s, ErrNewer.Error()
	}
	return s, ""
}

// parse reads a layouts file of any version this app knows, migrated to Version, and its version.
// Layouts that are not valid are left out.
func parse(data []byte) ([]Layout, int, error) {
	data = bytes.TrimSpace(data)
	var raw []Layout
	version := 0
	if len(data) > 0 && data[0] == '[' {
		// version 0: the list alone
		if err := json.Unmarshal(data, &raw); err != nil {
			return nil, 0, err
		}
	} else {
		var f file
		if err := json.Unmarshal(data, &f); err != nil {
			return nil, 0, err
		}
		if f.Version < 1 {
			return nil, 0, errors.New("no version")
		}
		raw, version = f.Layouts, f.Version
	}
	out := make([]Layout, 0, len(raw))
	seen := map[string]bool{}
	for _, l := range raw {
		if version == 0 && l.Panels == 0 {
			l.Panels = 1 // the panel names of version 0 are the first ones
		}
		if check(l) != nil || seen[l.ID] || len(out) == MaxLayouts {
			continue
		}
		seen[l.ID] = true
		out = append(out, l)
	}
	return out, version, nil
}

func check(l Layout) error {
	if !idPattern.MatchString(l.ID) {
		return ErrID
	}
	name := strings.TrimSpace(l.Name)
	if name == "" || name != l.Name || utf8.RuneCountInString(name) > MaxName || strings.ContainsAny(name, "\n\r\t") {
		return ErrName
	}
	arrangement := bytes.TrimSpace(l.Arrangement)
	if len(arrangement) == 0 || arrangement[0] != '{' || !json.Valid(arrangement) {
		return ErrNotJSON
	}
	if l.Panels < 1 {
		return ErrPanels
	}
	return nil
}

// List is every layout, in the order they were made.
func (s *Store) List() []Layout {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Layout, len(s.layouts)) // never nil: JSON's [] for none
	copy(out, s.layouts)
	return out
}

// ReadOnly says the file is a later forge-dash's: it is not written.
func (s *Store) ReadOnly() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.newer
}

// Put saves l: a new layout, or a new version of the one with its id. Its name is trimmed, and must
// be one no other layout has (letter case aside).
func (s *Store) Put(l Layout, now time.Time) (Layout, error) {
	l.Name = strings.TrimSpace(l.Name)
	var compact bytes.Buffer
	if err := json.Compact(&compact, l.Arrangement); err != nil {
		return Layout{}, ErrNotJSON
	}
	l.Arrangement = compact.Bytes()
	l.Saved = now.Unix()
	if err := check(l); err != nil {
		return Layout{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.newer {
		return Layout{}, ErrNewer
	}
	next := make([]Layout, 0, len(s.layouts)+1)
	replaced := false
	for _, other := range s.layouts {
		if other.ID == l.ID {
			next = append(next, l)
			replaced = true
			continue
		}
		if strings.EqualFold(other.Name, l.Name) {
			return Layout{}, ErrTaken
		}
		next = append(next, other)
	}
	if !replaced {
		if len(next) >= MaxLayouts {
			return Layout{}, ErrTooMany
		}
		next = append(next, l)
	}
	if err := s.write(next); err != nil {
		return Layout{}, err
	}
	return l, nil
}

// Delete removes the layout with id.
func (s *Store) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.newer {
		return ErrNewer
	}
	next := make([]Layout, 0, len(s.layouts))
	for _, l := range s.layouts {
		if l.ID != id {
			next = append(next, l)
		}
	}
	if len(next) == len(s.layouts) {
		return ErrNotFound
	}
	return s.write(next)
}

// write replaces the file with layouts and, once that worked, the store's copy. Called with mu held.
func (s *Store) write(layouts []Layout) error {
	// One layout a line: the arrangements stay compact, and the file still reads.
	var b bytes.Buffer
	fmt.Fprintf(&b, "{\n  \"version\": %d,\n  \"layouts\": [", Version)
	for i, l := range layouts {
		line, err := json.Marshal(l)
		if err != nil {
			return err
		}
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString("\n    ")
		b.Write(line)
	}
	if len(layouts) > 0 {
		b.WriteString("\n  ")
	}
	b.WriteString("]\n}\n")
	data := b.Bytes()
	if len(data) > MaxBytes {
		return ErrTooLarge
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(s.path), ".layouts-*.json")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if err := tmp.Chmod(0o600); err != nil && !errors.Is(err, errors.ErrUnsupported) {
		tmp.Close()
		return err
	}
	if _, err := tmp.Write(data); err != nil {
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
	s.layouts = layouts
	return nil
}
