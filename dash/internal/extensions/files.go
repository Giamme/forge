package extensions

// Project files (Contract 3 of the extensions plan, X20): files.list, files.read, files.write and
// files.watch work only inside a folder the manifest lists in permissions.folders, relative to the
// picked project's root. Every path is checked after its links are followed, so neither `..`, an
// absolute path nor a link leads out of the folder. A file is 2 MB at most and a listing 2,000
// entries. A write makes no dot file or folder (.git hooks, .github workflows, .env), writes only the
// file types the app serves, and is refused in read-only mode. A frame shows a folder's files at
// ~project/<folder>/<path>, under its extension's own address and headers.

import (
	"bytes"
	"encoding/base64"
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const (
	// FileMax is the most a project file read or written through files.* may hold.
	FileMax = 2 << 20
	// ListMax is the most entries one listing gives.
	ListMax = 2000
	// WatchMax is the most folders one extension watches at once; the oldest is dropped past it.
	WatchMax = 16
	// WatchEvery is how often a watched folder is looked at.
	WatchEvery = 400 * time.Millisecond
)

// FileEntry is one entry of a listing: its path from the folder, '/' between parts.
type FileEntry struct {
	Path     string `json:"path"`
	Dir      bool   `json:"dir,omitempty"`
	Size     int64  `json:"size"`
	Modified int64  `json:"modified"` // epoch milliseconds
	// Href is where a frame of the extension loads it: ~project/<folder>/<path>.
	Href string `json:"href,omitempty"`
}

// FilesTopic carries each FilesChange to the app's pages, which hand it to the extension's frames.
const FilesTopic = "extension-files"

// FilesChange is what files.changed tells the frames of an extension that watch a folder.
type FilesChange struct {
	Key     string   `json:"key"`
	Project string   `json:"project"`
	Folder  string   `json:"folder"`
	Paths   []string `json:"paths"` // the paths that came, changed or went
}

type fileParams struct {
	Folder string  `json:"folder"`
	Path   string  `json:"path"`
	Deep   bool    `json:"deep"`
	Text   *string `json:"text"`
	Data   *string `json:"data"` // base64, for a file that is not text
}

// folderOf checks a call's folder and project: the folder is one the manifest lists, the project is the
// picked one's root, and the folder is there. It answers the folder's real path.
func folderOf(e Extension, project, folder string) (string, *CallError) {
	if project == "" {
		return "", callError(KindUnavailable, "no project is picked: files.* works in the picked project's folders").at("", "")
	}
	if e.Manifest == nil || !slices.Contains(e.Manifest.Permissions.Folders, folder) || DotPart(folder) {
		return "", callError(KindPermission, "%q is not a folder the extension lists in permissions.folders", clipText(folder, 200)).
			at("/permissions/folders", "list the folder in permissions.folders, relative to the project's root")
	}
	real, err := Inside(project, filepath.FromSlash(folder))
	if errors.Is(err, fs.ErrNotExist) {
		return "", callError(KindUnavailable, "the picked project has no folder %s", folder)
	}
	if err != nil {
		return "", callError(KindPermission, "the folder %s leads out of the picked project", folder)
	}
	if info, err := os.Stat(real); err != nil || !info.IsDir() {
		return "", callError(KindUnavailable, "%s is not a folder in the picked project", folder)
	}
	return real, nil
}

// localPath checks a path inside a folder: relative, '/' between parts, no '..', no '\'.
func localPath(name string) bool {
	return name != "" && fs.ValidPath(name) && !strings.Contains(name, `\`) && name != "."
}

// DotPart says whether a part of a '/' path starts with a dot: a dot file or folder (.git, .env,
// .forge…), which files.* never lists, reads, writes or serves, and a folder may not be.
func DotPart(name string) bool {
	for _, part := range strings.Split(name, "/") {
		if strings.HasPrefix(part, ".") {
			return true
		}
	}
	return false
}

// files carries out files.list, files.read and files.write.
func (m *Manager) files(e Extension, method string, c Call) (any, *CallError) {
	var p fileParams
	if err := params(c.Params, &p); err != nil {
		return nil, err
	}
	root, err := folderOf(e, c.Project, p.Folder)
	if err != nil {
		return nil, err
	}
	m.sawProject(e.Key, c.Project)
	switch method {
	case "files.list":
		return listFolder(root, p.Folder, p.Path, p.Deep)
	case "files.read":
		return readFile(root, p.Folder, p.Path)
	case "files.write":
		if c.ReadOnly {
			return nil, callError(KindPermission, "the app is read-only: files.write changes nothing")
		}
		return writeProjectFile(root, p)
	}
	return nil, callError(KindUnavailable, "there is no method %s", method)
}

func listFolder(root, folder, sub string, deep bool) (any, *CallError) {
	start := root
	if sub != "" {
		if !localPath(sub) || DotPart(sub) {
			return nil, callError(KindInvalid, "path is relative to the folder, with '/' between parts and no '..'")
		}
		real, err := Inside(root, filepath.FromSlash(sub))
		if err != nil {
			return nil, outsideOrMissing(err, sub)
		}
		start = real
	}
	entries := []FileEntry{}
	truncated := false
	var walk func(dir, rel string) error
	walk = func(dir, rel string) error {
		list, err := os.ReadDir(dir)
		if err != nil {
			return err
		}
		for _, d := range list {
			if len(entries) >= ListMax {
				truncated = true
				return nil
			}
			name := d.Name()
			if strings.HasPrefix(name, ".") {
				continue
			}
			full := filepath.Join(dir, name)
			// A link is listed only when it stays inside the folder.
			real, err := Inside(root, mustRel(root, full))
			if err != nil {
				continue
			}
			info, err := os.Stat(real)
			if err != nil {
				continue
			}
			p := path.Join(rel, name)
			entry := FileEntry{Path: p, Dir: info.IsDir(), Modified: info.ModTime().UnixMilli()}
			if !info.IsDir() {
				entry.Size = info.Size()
				entry.Href = "~project/" + folder + "/" + p
			}
			entries = append(entries, entry)
			if info.IsDir() && deep && d.Type()&fs.ModeSymlink == 0 {
				if err := walk(full, p); err != nil {
					return err
				}
			}
		}
		return nil
	}
	base := ""
	if sub != "" {
		base = path.Clean(sub)
	}
	if err := walk(start, base); err != nil {
		return nil, callError(KindUnavailable, "the folder could not be listed: %v", err)
	}
	return map[string]any{"folder": folder, "path": base, "entries": entries, "truncated": truncated}, nil
}

func mustRel(root, full string) string {
	rel, err := filepath.Rel(root, full)
	if err != nil {
		return full
	}
	return rel
}

func outsideOrMissing(err error, name string) *CallError {
	if errors.Is(err, fs.ErrNotExist) {
		return callError(KindUnavailable, "there is no %s in the folder", clipText(name, 200))
	}
	return callError(KindPermission, "%s leads out of the folder", clipText(name, 200))
}

func readFile(root, folder, name string) (any, *CallError) {
	if !localPath(name) {
		return nil, callError(KindInvalid, "files.read takes {folder, path}: a path relative to the folder, with '/' between parts and no '..'")
	}
	if DotPart(name) {
		return nil, callError(KindPermission, "files.read reads no dot file or folder (%s)", clipText(name, 200))
	}
	real, err := Inside(root, filepath.FromSlash(name))
	if err != nil {
		return nil, outsideOrMissing(err, name)
	}
	info, err := os.Stat(real)
	if err != nil || !info.Mode().IsRegular() {
		return nil, callError(KindUnavailable, "%s is not a file", clipText(name, 200))
	}
	if info.Size() > FileMax {
		return nil, callError(KindTooLarge, "%s is %d KB: files.read reads 2 MB at most", clipText(name, 200), info.Size()>>10)
	}
	data, err := os.ReadFile(real)
	if err != nil {
		return nil, callError(KindUnavailable, "%s could not be read: %v", clipText(name, 200), err)
	}
	if len(data) > FileMax {
		return nil, callError(KindTooLarge, "%s is over 2 MB", clipText(name, 200))
	}
	answer := map[string]any{"path": path.Clean(name), "size": len(data), "modified": info.ModTime().UnixMilli(), "href": "~project/" + folder + "/" + path.Clean(name)}
	if utf8.Valid(data) && !bytes.ContainsRune(data, 0) {
		answer["text"] = string(data)
	} else {
		answer["data"] = base64.StdEncoding.EncodeToString(data)
	}
	return answer, nil
}

// writeProjectFile writes a file of the folder, making its folders: in a file beside it first, then renamed
// into place, so a watcher never reads half of it.
func writeProjectFile(root string, p fileParams) (any, *CallError) {
	if !localPath(p.Path) {
		return nil, callError(KindInvalid, "files.write takes {folder, path, text or data}: a path relative to the folder, with '/' between parts and no '..'")
	}
	if DotPart(p.Path) {
		return nil, callError(KindPermission, "files.write makes no dot file or folder (%s)", clipText(p.Path, 200))
	}
	if _, ok := FileTypes[strings.ToLower(path.Ext(p.Path))]; !ok {
		return nil, callError(KindPermission, "files.write writes only the file types the app serves (.html, .css, .json, .md, .svg, .png…), not %s", clipText(p.Path, 200))
	}
	var data []byte
	switch {
	case p.Text != nil && p.Data == nil:
		data = []byte(*p.Text)
	case p.Data != nil && p.Text == nil:
		decoded, err := base64.StdEncoding.DecodeString(*p.Data)
		if err != nil {
			return nil, callError(KindInvalid, "data is the file's bytes in base64")
		}
		data = decoded
	default:
		return nil, callError(KindInvalid, "files.write takes text or data (base64), one of the two")
	}
	if len(data) > FileMax {
		return nil, callError(KindTooLarge, "files.write writes 2 MB at most")
	}
	target := filepath.Join(root, filepath.FromSlash(p.Path))
	// The folder that holds it, made inside the folder and checked after its links.
	dir := filepath.Dir(target)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, callError(KindUnavailable, "its folder could not be made: %v", err)
	}
	if _, err := Inside(root, mustRel(root, dir)); err != nil && dir != root {
		return nil, callError(KindPermission, "%s leads out of the folder", clipText(p.Path, 200))
	}
	// A link where the file goes is not followed: it is refused, whatever it points at.
	if info, err := os.Lstat(target); err == nil && !info.Mode().IsRegular() {
		return nil, callError(KindPermission, "%s is not a plain file", clipText(p.Path, 200))
	}
	temp, err := os.CreateTemp(dir, ".forge-write-*")
	if err != nil {
		return nil, callError(KindUnavailable, "it could not be written: %v", err)
	}
	_, werr := temp.Write(data)
	cerr := temp.Close()
	if werr != nil || cerr != nil {
		os.Remove(temp.Name())
		return nil, callError(KindUnavailable, "it could not be written: %v", errors.Join(werr, cerr))
	}
	_ = os.Chmod(temp.Name(), 0o644)
	if err := os.Rename(temp.Name(), target); err != nil {
		os.Remove(temp.Name())
		return nil, callError(KindUnavailable, "it could not be written: %v", err)
	}
	info, _ := os.Stat(target)
	modified := int64(0)
	if info != nil {
		modified = info.ModTime().UnixMilli()
	}
	return map[string]any{"path": path.Clean(p.Path), "size": len(data), "modified": modified}, nil
}

// ProjectFile opens a file of a folder the extension lists, in the project its frames were last given:
// what ~project/<folder>/<path> serves. Anything wrong answers fs.ErrNotExist.
func (m *Manager) ProjectFile(e Extension, name string) (*os.File, error) {
	m.mu.Lock()
	project := m.projectOf[e.Key]
	m.mu.Unlock()
	if project == "" || e.Manifest == nil {
		return nil, fs.ErrNotExist
	}
	for _, folder := range e.Manifest.Permissions.Folders {
		rest, ok := strings.CutPrefix(name, folder+"/")
		if !ok || !localPath(rest) || DotPart(rest) {
			continue
		}
		root, err := folderOf(e, project, folder)
		if err != nil {
			return nil, fs.ErrNotExist
		}
		real, ierr := Inside(root, filepath.FromSlash(rest))
		if ierr != nil {
			return nil, fs.ErrNotExist
		}
		return os.Open(real)
	}
	return nil, fs.ErrNotExist
}

// sawProject keeps the project the page last gave a call of the extension: ~project/ serves its files.
// Only the page names it, never a frame.
func (m *Manager) sawProject(key, project string) {
	if project == "" {
		return
	}
	m.mu.Lock()
	if m.projectOf == nil {
		m.projectOf = map[string]string{}
	}
	m.projectOf[key] = project
	m.mu.Unlock()
}

// A watched folder: what it held at the last look.
type folderWatch struct {
	change FilesChange
	root   string
	seen   map[string]string // path -> size and time
	since  time.Time         // when it was asked for
}

func watchKey(key, project, folder string) string { return key + "\x00" + project + "\x00" + folder }

// watch starts looking at a folder for the extension, if it does not yet: files.changed tells its
// frames, through Options.FilesChanged, what came, changed or went.
func (m *Manager) watch(e Extension, c Call) (any, *CallError) {
	var p fileParams
	if err := params(c.Params, &p); err != nil {
		return nil, err
	}
	root, err := folderOf(e, c.Project, p.Folder)
	if err != nil {
		return nil, err
	}
	m.sawProject(e.Key, c.Project)
	if m.opts.FilesChanged == nil {
		return nil, callError(KindUnavailable, "this app tells no file changes")
	}
	k := watchKey(e.Key, c.Project, p.Folder)
	m.mu.Lock()
	if m.watches == nil {
		m.watches = map[string]*folderWatch{}
	}
	if w, ok := m.watches[k]; ok {
		w.since = time.Now()
		m.mu.Unlock()
		return map[string]bool{"watching": true}, nil
	}
	// Past WatchMax for this extension, its oldest watch goes.
	var mine []string
	for wk := range m.watches {
		if strings.HasPrefix(wk, e.Key+"\x00") {
			mine = append(mine, wk)
		}
	}
	if len(mine) >= WatchMax {
		slices.SortFunc(mine, func(a, b string) int { return m.watches[a].since.Compare(m.watches[b].since) })
		delete(m.watches, mine[0])
	}
	m.watches[k] = &folderWatch{change: FilesChange{Key: e.Key, Project: c.Project, Folder: p.Folder}, root: root,
		seen: snapshot(root), since: time.Now()}
	start := !m.watching
	m.watching = true
	m.mu.Unlock()
	if start {
		go m.lookAtFolders()
	}
	return map[string]bool{"watching": true}, nil
}

// snapshot is a folder's files, deep, as size and time: 2,000 at most.
func snapshot(root string) map[string]string {
	seen := map[string]string{}
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || len(seen) >= ListMax {
			return filepath.SkipDir
		}
		if p != root && strings.HasPrefix(d.Name(), ".") {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return nil
		}
		rel, _ := filepath.Rel(root, p)
		seen[filepath.ToSlash(rel)] = info.ModTime().String() + "/" + strconv.FormatInt(info.Size(), 10)
		return nil
	})
	return seen
}

// lookAtFolders looks at the watched folders every WatchEvery, while any is watched and its extension
// is on.
func (m *Manager) lookAtFolders() {
	ticker := time.NewTicker(WatchEvery)
	defer ticker.Stop()
	for range ticker.C {
		m.mu.Lock()
		watches := make([]*folderWatch, 0, len(m.watches))
		for k, w := range m.watches {
			if _, on := m.liveLocked(w.change.Key); !on {
				delete(m.watches, k)
				continue
			}
			watches = append(watches, w)
		}
		if len(m.watches) == 0 {
			m.watching = false
			m.mu.Unlock()
			return
		}
		m.mu.Unlock()
		for _, w := range watches {
			now := snapshot(w.root)
			var paths []string
			for p, v := range now {
				if w.seen[p] != v {
					paths = append(paths, p)
				}
			}
			for p := range w.seen {
				if _, ok := now[p]; !ok {
					paths = append(paths, p)
				}
			}
			if len(paths) == 0 {
				continue
			}
			slices.Sort(paths)
			if len(paths) > 200 {
				paths = paths[:200]
			}
			m.mu.Lock()
			w.seen = now
			m.mu.Unlock()
			change := w.change
			change.Paths = paths
			m.opts.FilesChanged(change)
		}
	}
}
