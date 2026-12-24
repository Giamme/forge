// Package opened keeps the folders that the user opened as projects. Forge knows a project by the runs that worked in it;
// one of these is a project before its first run. forge-ui lists them from the same file, which the data server is told
// of (FORGE_UI_FOLDERS), and only reads it.
package opened

import (
	"encoding/json"
	"fmt"
	"slices"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/userfile"
)

// MaxBytes caps the file: forge-ui reads no larger one.
const MaxBytes = 1 << 20

type folder struct {
	Root   string `json:"root"`
	Opened int64  `json:"opened"` // epoch seconds
}

type list struct {
	Folders []folder `json:"folders"`
}

// Store is the file. Its methods are safe for concurrent use. The file is the user's too: each change begins with what is
// in it then, and one that cannot be read is not written over.
type Store struct {
	mu   sync.Mutex
	file userfile.File
	now  func() time.Time
}

// New is the store of the file at path, there or not.
func New(path string) *Store {
	return &Store{file: userfile.File{Path: path, Name: "the list of opened folders", Most: MaxBytes}, now: time.Now}
}

// Add makes root one of the folders, as opened now.
func (s *Store) Add(root string) error {
	return s.change(func(folders []folder) []folder {
		return append(without(folders, root), folder{Root: root, Opened: s.now().Unix()})
	})
}

// Remove takes root out of them, if it is there.
func (s *Store) Remove(root string) error {
	return s.change(func(folders []folder) []folder { return without(folders, root) })
}

func without(folders []folder, root string) []folder {
	return slices.DeleteFunc(folders, func(f folder) bool { return f.Root == root })
}

func (s *Store) change(to func([]folder) []folder) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	data, err := s.file.Read()
	if err != nil {
		return err
	}
	var kept list
	if data != nil && json.Unmarshal(data, &kept) != nil {
		if _, err := s.file.Aside(s.now()); err != nil {
			return fmt.Errorf("the list of opened folders (%s) is not valid JSON and could not be moved aside: %w", s.file.Path, err)
		}
		kept = list{}
	}
	kept.Folders = to(kept.Folders)
	if kept.Folders == nil {
		kept.Folders = []folder{}
	}
	text, err := json.MarshalIndent(kept, "", "  ")
	if err != nil {
		return err
	}
	if len(text) > MaxBytes {
		return fmt.Errorf("the list of opened folders would be larger than %d KB", MaxBytes>>10)
	}
	return s.file.Replace(append(text, '\n'))
}
