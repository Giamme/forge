package extensions

// An extension's own files (the capability own-files): what it made or fetched and no project has, such as
// pictures nobody has put anywhere yet. files.* takes them under the folder ~own, with or without a picked
// project, by the same rules as a project's folder, and a frame loads them at ~own/<path>. They are kept in the
// extension's data folder on this computer, 2 GB at most, and stay when the extension is removed, as its store
// does, until the user deletes them: under Manage, or in Settings, Storage, which lists the ones of extensions
// that are gone too.

import (
	"cmp"
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/Giamme/forge/dash/internal/paths"
)

const (
	// Own is the folder files.* knows the extension's own files by.
	Own = "~own"
	// OwnMax is the most they take in all.
	OwnMax = 2 << 30
	// ownFolder is where they are in the extension's data folder.
	ownFolder = "files"
)

// ErrNoOwnFiles is the answer for an extension that keeps no files of its own.
var ErrNoOwnFiles = errors.New("no such extension keeps files here")

// ownRoot is the folder of the extension's own files. The first write makes it; before that it is a refusal with
// missing set, like a project's folder that nobody made yet.
func (m *Manager) ownRoot(e Extension, write bool) (string, *CallError) {
	if !e.Manifest.Can(CapOwnFiles) {
		return "", callError(KindPermission, `the folder %q holds the files that an extension keeps for itself, and this one does not ask to keep any`, Own).
			at("/capabilities", "declare the capability own-files")
	}
	dir := filepath.Join(m.dataDir(e), ownFolder)
	if write {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return "", callError(KindUnavailable, "the folder of its own files could not be made: %s", paths.Reason(err))
		}
	}
	real, err := filepath.EvalSymlinks(dir)
	if errors.Is(err, fs.ErrNotExist) {
		cerr := callError(KindUnavailable, "the extension keeps no files yet")
		cerr.missing = true
		return "", cerr
	}
	if err != nil {
		return "", callError(KindUnavailable, "the folder of its own files could not be opened: %s", paths.Reason(err))
	}
	return real, nil
}

// watchOwn has the frames of an extension told what happens to its own files. Nobody writes there but this app,
// so nothing looks at the folder: each write tells by itself (ownChanged).
func (m *Manager) watchOwn(e Extension) (any, *CallError) {
	if _, cerr := m.ownRoot(e, false); cerr != nil && !cerr.missing {
		return nil, cerr
	}
	if m.opts.FilesChanged == nil {
		return nil, callError(KindUnavailable, "this app tells no file changes")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.ownWatched == nil {
		m.ownWatched = map[string]bool{}
	}
	m.ownWatched[e.Key] = true
	return map[string]bool{"watching": true}, nil
}

// ownChanged tells the frames that watch an extension's own files which came, changed or went. No path at all
// says that every one of them went.
func (m *Manager) ownChanged(key string, names ...string) {
	m.mu.Lock()
	watched := m.ownWatched[key]
	m.mu.Unlock()
	if !watched {
		return
	}
	changed := []string{}
	for _, name := range names {
		if name != "" {
			changed = append(changed, path.Clean(name))
		}
	}
	m.opts.FilesChanged(FilesChange{Key: key, Folder: Own, Paths: changed})
}

// ownRoom is how many bytes a write to target may hold among the extension's own files: what they leave of OwnMax,
// the file it replaces not counted.
func (m *Manager) ownRoom(root, target string) int64 {
	room := m.ownMost - weigh(root)
	if info, err := os.Lstat(target); err == nil {
		room += info.Size()
	}
	return max(room, 0)
}

// ownFull is the refusal of a write that own files have no room for.
func ownFull() *CallError {
	return callError(KindTooLarge, "the extension's own files take %d GB at most: remove some first", int64(OwnMax)>>30)
}

// OwnFile opens one of the extension's own files: what ~own/<path> serves. Anything wrong answers
// fs.ErrNotExist.
func (m *Manager) OwnFile(e Extension, name string) (*os.File, error) {
	root, cerr := m.ownRoot(e, false)
	if cerr != nil || !localPath(name) || DotPart(name) {
		return nil, fs.ErrNotExist
	}
	real, err := shown(root, filepath.FromSlash(name))
	if err != nil {
		return nil, fs.ErrNotExist
	}
	return os.Open(real)
}

// OwnFiles is what one extension keeps for itself.
type OwnFiles struct {
	ID        string `json:"id"`                  // what RemoveOwnFiles knows it by (dataName)
	Extension string `json:"extension,omitempty"` // its key; "" for one that was removed
	Name      string `json:"name,omitempty"`
	Project   string `json:"project,omitempty"` // the repository whose own it is
	Files     int    `json:"files"`
	Bytes     int64  `json:"bytes"`
}

// dataNames are the names dataName gives.
var dataNames = regexp.MustCompile(`^[a-z][a-z0-9-]{1,31}(\.[0-9a-f]{16})?$`)

// OwnFiles is every extension that keeps files of its own on this computer, the largest first.
func (m *Manager) OwnFiles() []OwnFiles {
	kept := []OwnFiles{}
	entries, err := os.ReadDir(m.opts.Data)
	if err != nil {
		return kept
	}
	for _, entry := range entries {
		if !entry.IsDir() || !dataNames.MatchString(entry.Name()) {
			continue
		}
		one := OwnFiles{ID: entry.Name()}
		_ = filepath.WalkDir(filepath.Join(m.opts.Data, entry.Name(), ownFolder), func(_ string, d fs.DirEntry, err error) error {
			if err == nil && d.Type().IsRegular() {
				if info, err := d.Info(); err == nil {
					one.Files++
					one.Bytes += info.Size()
				}
			}
			return nil
		})
		if one.Files > 0 {
			kept = append(kept, one)
		}
	}
	whose := m.whose()
	for i := range kept {
		kept[i].Extension, kept[i].Name, kept[i].Project = whose(kept[i].ID)
	}
	slices.SortFunc(kept, func(a, b OwnFiles) int { return cmp.Or(cmp.Compare(b.Bytes, a.Bytes), cmp.Compare(a.ID, b.ID)) })
	return kept
}

// whose tells of the name of a data folder which extension it belongs to: its key ("" when it was removed), its name,
// and the repository whose own it is. A repository's is known by the user's consent, whatever project is picked now,
// and named by its id: its folder is not looked at, which may be on a disk that is not there.
func (m *Manager) whose() func(name string) (key, title, project string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	found, own := map[string]Extension{}, map[string]string{}
	for _, e := range m.scan("") {
		if _, taken := found[e.ID]; !taken {
			found[e.ID] = e
		}
	}
	for key, r := range m.consent {
		if r.Source == SourceProject {
			own[key] = strings.TrimSuffix(filepath.Dir(r.Dir), string(filepath.Separator)+ProjectFolder)
		}
	}
	return func(name string) (string, string, string) {
		id, _, repository := strings.Cut(name, ".")
		if !repository {
			return found[id].Key, found[id].Name, ""
		}
		for key, project := range own {
			if dataName(Extension{ID: id, Key: key, Source: SourceProject}) == name {
				return key, id, project
			}
		}
		return "", id, ""
	}
}

// RemoveOwnFiles deletes the files that the extension with this id (of OwnFiles) keeps for itself, and tells its
// frames.
func (m *Manager) RemoveOwnFiles(id string) error {
	if !dataNames.MatchString(id) {
		return ErrNoOwnFiles
	}
	dir := filepath.Join(m.opts.Data, id, ownFolder)
	if _, err := os.Lstat(dir); err != nil {
		return ErrNoOwnFiles
	}
	err := os.RemoveAll(dir)
	if key, _, _ := m.whose()(id); key != "" {
		m.ownChanged(key)
	}
	return err
}
