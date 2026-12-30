package extensions

// Project files (Contract 3 of the extensions plan, X20): files.list, files.read, files.write, files.put,
// files.move, files.remove, files.restore and files.watch work only inside a folder the manifest lists
// in permissions.folders, relative to the picked project's root. Every path is checked after its links
// are followed, so neither `..`, an absolute path nor a link leads out of the folder. A file is 2 MB at
// most (512 MB with the capability large-files) and a listing 2,000 entries. A write makes no dot file
// or folder (.git hooks, .github workflows, .env), writes only the file types the app serves, and is
// refused in read-only mode. What is removed goes to the extension's own trash, from where it can be
// put back; a folder goes as a whole when it holds nothing but such files. A frame shows a folder's files at
// ~project/<folder>/<path>, under its extension's own address and headers. The folder "." is the whole
// project, for the kinds of files in permissions.files (kinds.go), and "~own" holds the extension's own files,
// which are no project's (ownfiles.go).

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/Giamme/forge/dash/internal/paths"
)

const (
	// FileMax is the most a project file read or written through files.* may hold.
	FileMax = 2 << 20
	// LargeFileMax is the most files.put writes for an extension with the capability large-files.
	LargeFileMax = 512 << 20
	// ListMax is the most entries one listing gives.
	ListMax = 2000
	// WatchMax is the most folders one extension watches at once; the oldest is dropped past it.
	WatchMax = 16
	// WatchEvery is how often a watched folder is looked at, and WatchHidden while nobody sees any page of the app.
	WatchEvery  = 400 * time.Millisecond
	WatchHidden = 3 * time.Second
)

// FileEntry is one entry of a listing: its path from the folder, '/' between parts.
type FileEntry struct {
	Path     string `json:"path"`
	Dir      bool   `json:"dir,omitempty"`
	Size     int64  `json:"size"`
	Modified int64  `json:"modified"` // epoch milliseconds
	// Href is where a frame of the extension loads it: ~project/<folder>/<path>, each name as an address says it.
	Href string `json:"href,omitempty"`
}

// FilesTopic carries each FilesChange to the app's pages, which hand it to the extension's frames. Below it each
// watched folder has a topic of its own (files.watch answers it) that carries nothing: the folder is looked at while
// a page listens to it.
const FilesTopic = "extension-files"

// FilesChange is what files.changed tells the frames of an extension that watch a folder.
type FilesChange struct {
	Key     string   `json:"key"`
	Project string   `json:"project"`
	Folder  string   `json:"folder"`
	Paths   []string `json:"paths"` // the paths that came, changed or went
}

type fileParams struct {
	Folder string   `json:"folder"`
	Path   string   `json:"path"`
	Deep   bool     `json:"deep"`
	To     string   `json:"to"`    // files.move: the new path in the same folder
	Trash  string   `json:"trash"` // files.restore: what files.remove answered
	Gone   bool     `json:"gone"`  // files.remove: one of its own files is deleted, and goes to no trash
	Text   *string  `json:"text"`
	Data   *string  `json:"data"`  // base64, for a file that is not text
	Kinds  []string `json:"kinds"` // files.list across the project: only files of these
	After  string   `json:"after"` // and only what comes after this path, to go on where a listing ended
	// files.write: what the file is to say still, by files.read's version, "" for one that is not there yet.
	Version *string `json:"version"`
}

// folderOf checks a call's folder and project: the folder is one the manifest lists, the project is the
// picked one's root, and the folder is there, or is made now when the call writes in it. It answers the
// folder's real path; one that is not there is a refusal with missing set. The extension's own files need no
// project.
func (m *Manager) folderOf(e Extension, project, folder string, write bool) (string, *CallError) {
	if folder == Own {
		return m.ownRoot(e, write)
	}
	if project == "" {
		return "", callError(KindUnavailable, "no project is picked, or its folder is not there: files.* works in the picked project's folders").at("", "")
	}
	if e.Manifest == nil || !slices.Contains(e.Manifest.Permissions.Folders, folder) || DotPart(folder) {
		return "", callError(KindPermission, "%q is not a folder the extension lists in permissions.folders", clipText(folder, 200)).
			at("/permissions/folders", "list the folder in permissions.folders, relative to the project's root")
	}
	real, err := shown(project, filepath.FromSlash(folder))
	if errors.Is(err, fs.ErrNotExist) && write {
		real, err = makeFolder(project, filepath.FromSlash(folder))
	}
	if errors.Is(err, fs.ErrNotExist) {
		cerr := callError(KindUnavailable, "the picked project has no folder %s yet", folder)
		cerr.missing = true
		return "", cerr
	}
	if errors.Is(err, ErrOutside) {
		return "", callError(KindPermission, "the folder %s leads out of the picked project", folder)
	}
	if errors.Is(err, errHidden) {
		return "", callError(KindPermission, "the folder %s is a dot folder in the picked project, or leads to one", folder)
	}
	if err != nil {
		return "", callError(KindUnavailable, "the folder %s could not be opened: %s", folder, paths.Reason(err))
	}
	if info, err := os.Stat(real); err != nil || !info.IsDir() {
		return "", callError(KindUnavailable, "%s is not a folder in the picked project", folder)
	}
	return real, nil
}

// makeFolder makes a folder the manifest lists where the project has none yet. The nearest folder above
// it that is there must be inside the project before anything is made below it.
func makeFolder(project, folder string) (string, error) {
	for up := filepath.Dir(folder); ; up = filepath.Dir(up) {
		_, err := shown(project, up)
		if errors.Is(err, fs.ErrNotExist) && up != "." {
			continue
		}
		if err != nil {
			return "", err
		}
		break
	}
	if err := os.MkdirAll(filepath.Join(project, folder), 0o755); err != nil {
		return "", err
	}
	return shown(project, folder)
}

// localPath checks a path inside a folder: relative, '/' between parts, no '..', no '\'.
func localPath(name string) bool {
	return name != "" && fs.ValidPath(name) && !strings.Contains(name, `\`) && name != "."
}

// DotPart says whether a part of a '/' path starts with a dot: a dot file or folder (.git, .env,
// .forge…), which files.* never lists, reads, writes or serves, and a folder may not be. A character that
// shows nothing hides no dot: an older Mac's disk reads past it.
func DotPart(name string) bool {
	for _, part := range strings.Split(name, "/") {
		if strings.HasPrefix(strings.TrimLeftFunc(part, func(r rune) bool { return unicode.Is(unicode.Cf, r) }), ".") {
			return true
		}
	}
	return false
}

// errHidden is shown's answer for a dot file and for anything in a dot folder.
var errHidden = errors.New("it is a dot file or in a dot folder")

// shown is Inside for what files.* touches: never a dot file nor anything in a dot folder, whatever the name
// it is asked for by. A link can lead to one, and Windows gives each a short name too: GIT~1 is .git.
func shown(root, name string) (string, error) {
	real, rel, err := inside(root, name)
	if err != nil {
		return "", err
	}
	if rel != "." && DotPart(filepath.ToSlash(rel)) {
		return "", errHidden
	}
	return real, nil
}

// looker looks at many files under root, each as shown and os.Stat would. To follow a path takes a question for each part of
// it, on Windows two, so the folders are followed once each, and what is in them is asked about itself alone.
type looker struct {
	root string
	dirs map[string]followed // by their paths from root
}

type followed struct {
	real string
	err  error
}

func (l *looker) stat(name string) (fs.FileInfo, error) {
	dir, base := filepath.Split(name)
	dir = filepath.Clean(dir)
	at, seen := l.dirs[dir]
	if !seen {
		at.real, at.err = shown(l.root, dir)
		if l.dirs == nil {
			l.dirs = map[string]followed{}
		}
		l.dirs[dir] = at
	}
	if at.err != nil {
		return nil, at.err
	}
	if DotPart(base) {
		return nil, errHidden
	}
	if filepath.IsLocal(name) && !strings.Contains(base, "~") { // a short name of Windows's may be a dot file's
		info, err := os.Lstat(filepath.Join(at.real, base))
		if err != nil || info.Mode()&(fs.ModeSymlink|fs.ModeIrregular) == 0 {
			return info, err
		}
	}
	real, err := shown(l.root, name)
	if err != nil {
		return nil, err
	}
	return os.Stat(real)
}

// files carries out files.list, files.read and the methods that change files.
func (m *Manager) files(e Extension, method string, c Call) (any, *CallError) {
	var p fileParams
	if err := params(c.Params, &p); err != nil {
		return nil, err
	}
	read := method == "files.list" || method == "files.read"
	if !read && c.ReadOnly {
		return nil, callError(KindPermission, "the app is read-only: %s changes nothing", method)
	}
	if p.Folder == Everywhere {
		out, err := m.kindFiles(e, method, c, p)
		if err == nil && !read {
			m.wroteIn(c.Project)
		}
		return out, err
	}
	root, err := m.folderOf(e, c.Project, p.Folder, method == "files.write" || method == "files.restore")
	if err != nil {
		if err.missing && method == "files.list" {
			// A folder nobody wrote in yet is an empty one, and says so.
			return map[string]any{"folder": p.Folder, "path": "", "entries": []FileEntry{}, "truncated": false, "missing": true}, nil
		}
		return nil, err
	}
	switch method {
	case "files.list":
		return listFolder(root, folderHref(c, p.Folder), p.Folder, p.Path, p.Deep)
	case "files.read":
		return readFile(root, folderHref(c, p.Folder), p.Path)
	}
	var out any
	switch method {
	case "files.write":
		if p.Folder == Own {
			out, err = m.writeProjectFile(root, p, m.ownRoom)
		} else {
			out, err = m.writeProjectFile(root, p, nil)
		}
	case "files.move":
		out, err = moveProjectFile(root, p)
	case "files.remove":
		out, err = m.removeProjectFile(e, root, p)
	case "files.restore":
		out, err = m.restoreProjectFile(e, root, p)
	default:
		return nil, callError(KindUnavailable, "there is no method %s", method)
	}
	if err == nil {
		if p.Folder == Own {
			m.ownChanged(e.Key, p.Path, p.To)
		} else {
			m.wroteIn(c.Project)
		}
	}
	return out, err
}

// hrefOf is where a frame loads the files of a call's project: ~project/, the project the page shows,
// or, for a live tool's call, ~projects/<id>/, since an AI may work in another one.
func hrefOf(c Call) string {
	if c.Tool {
		return "~projects/" + projectID(c.Project) + "/"
	}
	return "~project/"
}

// folderHref is where a frame loads the files of a folder: its own files are at one address, whatever the project.
func folderHref(c Call, folder string) string {
	if folder == Own {
		return Own + "/"
	}
	return hrefOf(c) + addressed(folder) + "/"
}

// addressed is a path as an address says it: a name may hold a #, a ? or a %, which mean something there.
func addressed(name string) string {
	parts := strings.Split(name, "/")
	for i, part := range parts {
		parts[i] = url.PathEscape(part)
	}
	return strings.Join(parts, "/")
}

// projectID names a project's root in an address of an extension's frame.
func projectID(root string) string { return shortHash(root) }

func shortHash(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:8])
}

func listFolder(root, href, folder, sub string, deep bool) (any, *CallError) {
	start, base := root, ""
	if sub != "" {
		if !localPath(sub) || DotPart(sub) {
			return nil, callError(KindInvalid, "path is relative to the folder, with '/' between parts and no '..'")
		}
		real, err := shown(root, filepath.FromSlash(sub))
		if err != nil {
			return nil, outsideOrMissing(err, sub)
		}
		start, base = real, path.Clean(sub)
	}
	l := folderList{root: root, href: href, deep: deep, read: os.ReadDir}
	if err := l.look(start, base); err != nil {
		return nil, callError(KindUnavailable, "the folder could not be listed: %s", paths.Reason(err))
	}
	return map[string]any{"folder": folder, "path": base, "entries": l.entries, "truncated": l.truncated}, nil
}

// folderList is what a folder holds, with deep also the folders in it.
type folderList struct {
	root, href string // the folder of the project it is in, and where a frame loads the files of that
	deep       bool
	read       func(dir string) ([]os.DirEntry, error)
	at         looker
	entries    []FileEntry
	truncated  bool // there are more than ListMax
	went       bool // something was gone by the time it was looked at
}

// looksAtMost is how often a folder is looked through in which things go away meanwhile.
const looksAtMost = 5

// look lists dir, whose path from the root is rel. That takes a moment: a folder that gets another name by then would be
// in the list under neither of the two. So where something went away, it looks again.
func (l *folderList) look(dir, rel string) error {
	for range looksAtMost {
		l.at, l.entries, l.truncated, l.went = looker{root: l.root}, []FileEntry{}, false, false
		if err := l.add(dir, rel); err != nil {
			return err
		}
		if !l.went {
			break
		}
	}
	return nil
}

func (l *folderList) add(dir, rel string) error {
	list, err := l.read(dir)
	if err != nil {
		return err
	}
	for _, d := range list {
		if len(l.entries) >= ListMax {
			l.truncated = true
			return nil
		}
		name := d.Name()
		if strings.HasPrefix(name, ".") {
			continue
		}
		full := filepath.Join(dir, name)
		isLink := d.Type()&fs.ModeSymlink != 0
		// A link is listed only when it stays inside the folder, and leads to no dot file.
		info, err := l.at.stat(mustRel(l.root, full))
		if err != nil {
			l.went = l.went || !isLink && errors.Is(err, fs.ErrNotExist) // a link may lead nowhere for good
			continue
		}
		p := path.Join(rel, name)
		entry := FileEntry{Path: p, Dir: info.IsDir(), Modified: info.ModTime().UnixMilli()}
		if !info.IsDir() {
			entry.Size = info.Size()
			entry.Href = l.href + addressed(p)
		}
		l.entries = append(l.entries, entry)
		if info.IsDir() && l.deep && !isLink {
			// A folder in it that cannot be read has nothing in the list, and the others have what they hold.
			if err := l.add(full, p); err != nil {
				l.went = l.went || errors.Is(err, fs.ErrNotExist)
			}
		}
	}
	return nil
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
	if errors.Is(err, errHidden) {
		return callError(KindPermission, "%s is a dot file or in a dot folder, which files.* does not touch", clipText(name, 200))
	}
	return callError(KindPermission, "%s leads out of the folder", clipText(name, 200))
}

func readFile(root, href, name string) (any, *CallError) {
	if !localPath(name) {
		return nil, callError(KindInvalid, "files.read takes {folder, path}: a path relative to the folder, with '/' between parts and no '..'")
	}
	if DotPart(name) {
		return nil, callError(KindPermission, "files.read reads no dot file or folder (%s)", clipText(name, 200))
	}
	real, err := shown(root, filepath.FromSlash(name))
	if err != nil {
		return nil, outsideOrMissing(err, name)
	}
	info, err := os.Stat(real)
	if err != nil || !info.Mode().IsRegular() {
		return nil, callError(KindUnavailable, "%s is not a file", clipText(name, 200))
	}
	if info.Size() > FileMax {
		return nil, callError(KindTooLarge, "%s is %d KB: files.read reads 2 MB at most", clipText(name, 200), info.Size()>>10).
			at("", "fetch its href, which has no such limit and answers ranges")
	}
	data, err := os.ReadFile(real)
	if err != nil {
		return nil, callError(KindUnavailable, "%s could not be read: %v", clipText(name, 200), err)
	}
	if len(data) > FileMax {
		return nil, callError(KindTooLarge, "%s is over 2 MB", clipText(name, 200))
	}
	answer := map[string]any{"path": path.Clean(name), "size": len(data), "modified": info.ModTime().UnixMilli(), "href": href + addressed(path.Clean(name)), "version": versionOf(data)}
	if utf8.Valid(data) && !bytes.ContainsRune(data, 0) {
		answer["text"] = string(data)
	} else {
		answer["data"] = base64.StdEncoding.EncodeToString(data)
	}
	return answer, nil
}

// writeProjectFile writes a file of the folder from text or base64: one that names a version only while the file has it.
// room is how much of it there is room for, for an extension's own files; a project's have no such limit (nil).
func (m *Manager) writeProjectFile(root string, p fileParams, room func(root, target string) int64) (any, *CallError) {
	target, dir, cerr := writable(root, "files.write", p.Path)
	if cerr != nil {
		return nil, cerr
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
		return nil, callError(KindTooLarge, "files.write writes 2 MB at most").at("", "send the bytes with files.put, and declare the capability large-files")
	}
	m.filesMu.Lock()
	defer m.filesMu.Unlock()
	if room != nil && int64(len(data)) > room(root, target) {
		return nil, ownFull()
	}
	if p.Version != nil {
		there, err := os.ReadFile(target)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return nil, callError(KindUnavailable, "%s could not be read: %v", clipText(p.Path, 200), err)
		}
		if versionOf(there) != *p.Version {
			return nil, callError(KindChanged, "somebody else changed %s meanwhile: read it again", clipText(p.Path, 200))
		}
	}
	answer, cerr := place(target, dir, p.Path, bytes.NewReader(data), FileMax)
	if cerr != nil {
		return nil, cerr
	}
	answer["version"] = versionOf(data)
	return answer, nil
}

// writable checks a path files.* may write at and answers it with its folder: relative, no dot file, a
// type the app serves. method is the method that writes, for the message.
func writable(root, method, name string) (target, dir string, cerr *CallError) {
	if !localPath(name) {
		return "", "", callError(KindInvalid, "%s takes a path relative to the folder, with '/' between parts and no '..'", method)
	}
	if DotPart(name) {
		return "", "", callError(KindPermission, "%s makes no dot file or folder (%s)", method, clipText(name, 200))
	}
	if _, ok := FileTypes[strings.ToLower(path.Ext(name))]; !ok {
		return "", "", callError(KindPermission, "%s writes only the file types the app serves (.html, .css, .json, .md, .svg, .png…), not %s", method, clipText(name, 200))
	}
	target = filepath.Join(root, filepath.FromSlash(name))
	dir = filepath.Dir(target)
	if cerr := staysIn(root, dir, name); cerr != nil {
		return "", "", cerr
	}
	// A link where the file goes is not followed: it is refused, whatever it points at.
	if info, err := os.Lstat(target); err == nil {
		if !info.Mode().IsRegular() {
			return "", "", callError(KindPermission, "%s is not a plain file", clipText(name, 200))
		}
		if _, err := shown(root, mustRel(root, target)); err != nil {
			return "", "", outsideOrMissing(err, name)
		}
	}
	return target, dir, nil
}

// staysIn says that dir is inside root, whatever of it is there yet: the nearest folder that is there decides,
// before anything is made below it.
func staysIn(root, dir, name string) *CallError {
	for up := dir; up != root; up = filepath.Dir(up) {
		if _, err := os.Lstat(up); err != nil {
			continue
		}
		if _, err := shown(root, mustRel(root, up)); errors.Is(err, errHidden) {
			return outsideOrMissing(err, name)
		} else if err != nil {
			return callError(KindPermission, "%s leads out of the folder", clipText(name, 200))
		}
		break
	}
	return nil
}

// litter is what a file manager leaves in the folders it shows.
var litter = map[string]bool{".DS_Store": true, "Thumbs.db": true, "desktop.ini": true}

// wholeFolder answers the folder at a path of root that files.move and files.remove take as a whole: a real
// one, with nothing in it that the extension could not have removed file by file. It answers "" where there
// is no folder, and leaves the path to writable.
func wholeFolder(root, method, name string) (string, *CallError) {
	if !localPath(name) || DotPart(name) {
		return "", nil
	}
	target := filepath.Join(root, filepath.FromSlash(name))
	if info, err := os.Lstat(target); err != nil || !info.IsDir() || target == root {
		return "", nil
	}
	if cerr := staysIn(root, target, name); cerr != nil {
		return "", cerr
	}
	seen := 0
	err := filepath.WalkDir(target, func(at string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if seen++; seen > ListMax {
			return fmt.Errorf("it holds more than %d files", ListMax)
		}
		_, served := FileTypes[strings.ToLower(filepath.Ext(at))]
		if litter[entry.Name()] || !DotPart(entry.Name()) && (entry.IsDir() || entry.Type().IsRegular() && served) {
			return nil
		}
		return fmt.Errorf("it holds %s, which an extension does not touch", clipText(filepath.ToSlash(mustRel(root, at)), 200))
	})
	if err != nil {
		return "", callError(KindPermission, "%s does not take the folder %s: %v", method, clipText(name, 200), err)
	}
	return target, nil
}

// weigh is the size of a file, or of all that a folder holds.
func weigh(at string) int64 {
	var all int64
	_ = filepath.WalkDir(at, func(_ string, entry fs.DirEntry, err error) error {
		if err == nil && !entry.IsDir() {
			if info, err := entry.Info(); err == nil {
				all += info.Size()
			}
		}
		return nil
	})
	return all
}

// place writes a file, making its folders: in a file beside it first, then renamed into place, so a
// watcher never reads half of it. Where that fails, as on a full disk, the folders go again.
func place(target, dir, name string, from io.Reader, most int64) (out map[string]any, cerr *CallError) {
	undo, cerr := folderFor(dir, name)
	if cerr != nil {
		return nil, cerr
	}
	defer func() {
		if cerr != nil {
			undo()
		}
	}()
	temp, err := os.CreateTemp(dir, ".forge-write-*")
	if err != nil {
		return nil, notDone(name, "written", err)
	}
	size, err := io.Copy(temp, io.LimitReader(from, most+1))
	if failed := temp.Close(); err == nil {
		err = failed
	}
	if err != nil {
		os.Remove(temp.Name())
		return nil, notDone(name, "written", err)
	}
	if size > most {
		os.Remove(temp.Name())
		return nil, callError(KindTooLarge, "%s is over %d MB", clipText(name, 200), most>>20)
	}
	mode := fs.FileMode(0o644)
	if was, err := os.Lstat(target); err == nil {
		mode = was.Mode().Perm() // a script stays one that runs, and a private file private
	}
	_ = os.Chmod(temp.Name(), mode)
	if err := paths.Replace(temp.Name(), target); err != nil {
		os.Remove(temp.Name())
		return nil, notDone(name, "written", err)
	}
	return written(target, name), nil
}

// notDone is a file that could not be written, moved or deleted, and why.
func notDone(name, what string, err error) *CallError {
	return callError(KindUnavailable, "%s could not be %s: %s", clipText(name, 200), what, paths.Reason(err))
}

// folderFor makes the folder that a file goes to. undo takes away again what it made, for a file that does not come after all.
func folderFor(dir, name string) (undo func(), cerr *CallError) {
	there := dir
	for there != filepath.Dir(there) {
		if _, err := os.Lstat(there); err == nil {
			break
		}
		there = filepath.Dir(there)
	}
	undo = func() { pruneEmpty(there, dir) }
	if err := os.MkdirAll(dir, 0o755); err != nil {
		undo()
		return nil, callError(KindUnavailable, "the folder of %s could not be made: %s", clipText(name, 200), paths.Reason(err))
	}
	return undo, nil
}

// written is what files.write and its like answer about the file they left at target.
func written(target, name string) map[string]any {
	out := map[string]any{"path": path.Clean(name), "size": int64(0), "modified": int64(0)}
	if info, err := os.Stat(target); err == nil {
		out["size"], out["modified"] = info.Size(), info.ModTime().UnixMilli()
	}
	return out
}

// PutFile writes the bytes a frame sent as they are (files.put): the page posts them in a request of
// their own, so they need no base64 and no room in a message.
func (m *Manager) PutFile(key, project, folder, name string, body io.Reader, readOnly, tool bool) (any, *CallError) {
	e, ok := m.Live(key)
	if !ok || e.Manifest == nil {
		return nil, callError(KindUnavailable, "the extension is not on")
	}
	if e.Source == SourceProject {
		project = e.Project
	}
	if readOnly {
		return nil, callError(KindPermission, "the app is read-only: files.put changes nothing")
	}
	most := int64(FileMax)
	if e.Manifest.Can(CapLargeFiles) {
		most = LargeFileMax
	}
	var root string
	var cerr *CallError
	if folder == Everywhere {
		root, body, cerr = m.putKind(e, project, name, body, most)
	} else {
		root, cerr = m.folderOf(e, project, folder, true)
	}
	if cerr != nil {
		return nil, m.refuse(e, "files.put", cerr, Problem{})
	}
	target, dir, cerr := writable(root, "files.put", name)
	if cerr != nil {
		return nil, m.refuse(e, "files.put", cerr, Problem{})
	}
	m.sawProject(e.Key, project, !tool)
	room := most
	if folder == Own {
		room = min(most, m.ownRoom(root, target))
	}
	out, cerr := place(target, dir, name, body, room)
	if cerr != nil && cerr.Kind == KindTooLarge && room < most {
		return nil, ownFull()
	}
	if cerr == nil {
		if folder == Own {
			m.ownChanged(e.Key, name)
		} else {
			m.wroteIn(project)
		}
	}
	if cerr != nil && cerr.Kind == KindTooLarge && !e.Manifest.Can(CapLargeFiles) {
		cerr = cerr.at("/capabilities", "declare the capability large-files to write files of up to 512 MB")
	}
	return out, cerr
}

// moveProjectFile gives a file, or a folder, another path in its folder. It does not write over one that is
// there.
func moveProjectFile(root string, p fileParams) (any, *CallError) {
	from, cerr := wholeFolder(root, "files.move", p.Path)
	if cerr != nil {
		return nil, cerr
	}
	var to, dir string
	if from != "" {
		to, dir, cerr = folderPath(root, "files.move", p.To)
		if cerr == nil && strings.HasPrefix(to+string(filepath.Separator), from+string(filepath.Separator)) && to != from {
			cerr = callError(KindInvalid, "a folder cannot be moved into itself")
		}
	} else if from, _, cerr = writable(root, "files.move", p.Path); cerr == nil {
		to, dir, cerr = writable(root, "files.move", p.To)
	}
	if cerr != nil {
		return nil, cerr
	}
	if _, err := os.Lstat(from); err != nil {
		return nil, outsideOrMissing(err, p.Path)
	}
	if there, err := os.Lstat(to); err == nil {
		// Another case of the same name is the same file on some systems.
		if here, err := os.Lstat(from); err != nil || !os.SameFile(there, here) {
			return nil, callError(KindInvalid, "there is a file %s already", clipText(p.To, 200))
		}
	}
	undo, cerr := folderFor(dir, p.To)
	if cerr != nil {
		return nil, cerr
	}
	if err := paths.Replace(from, to); err != nil {
		undo()
		return nil, notDone(p.Path, "moved", err)
	}
	pruneEmpty(root, filepath.Dir(from))
	return written(to, p.To), nil
}

// folderPath checks a path where a folder is to go: like writable, without a type.
func folderPath(root, method, name string) (target, dir string, cerr *CallError) {
	if !localPath(name) || path.Clean(name) == "." {
		return "", "", callError(KindInvalid, "%s takes a path relative to the folder, with '/' between parts and no '..'", method)
	}
	if DotPart(name) {
		return "", "", callError(KindPermission, "%s makes no dot file or folder (%s)", method, clipText(name, 200))
	}
	target = filepath.Join(root, filepath.FromSlash(name))
	return target, filepath.Dir(target), staysIn(root, filepath.Dir(target), name)
}

// pruneEmpty removes dir and the folders above it that are empty now, up to root.
func pruneEmpty(root, dir string) {
	for dir != root && strings.HasPrefix(dir, root+string(filepath.Separator)) {
		if os.Remove(dir) != nil {
			return
		}
		dir = filepath.Dir(dir)
	}
}

// The trash of an extension: what files.remove took out of the project, in the extension's data folder,
// one folder each, with the path it had. The oldest go past trashKeep or trashBytes.
const (
	trashFolder = "trash"
	trashKeep   = 200
	trashBytes  = 200 << 20
)

var trashName = regexp.MustCompile(`^[0-9]{13}-[0-9a-f]{8}$`)

func (m *Manager) removeProjectFile(e Extension, root string, p fileParams) (any, *CallError) {
	if p.Gone && p.Folder != Own {
		return nil, callError(KindInvalid, "only the extension's own files are deleted for good: what files.remove takes out of a project goes to its trash")
	}
	from, cerr := wholeFolder(root, "files.remove", p.Path)
	if from == "" && cerr == nil {
		from, _, cerr = writable(root, "files.remove", p.Path)
	}
	if cerr != nil {
		return nil, cerr
	}
	if _, err := os.Lstat(from); err != nil {
		return nil, outsideOrMissing(err, p.Path)
	}
	size := weigh(from)
	if p.Gone {
		if err := os.RemoveAll(from); err != nil {
			return nil, notDone(p.Path, "deleted", err)
		}
		pruneEmpty(root, filepath.Dir(from))
		return map[string]any{"path": path.Clean(p.Path), "size": size}, nil
	}
	name := fmt.Sprintf("%013d-%s", m.opts.Now().UnixMilli(), hex8())
	into := filepath.Join(m.dataDir(e), trashFolder, name)
	if err := os.MkdirAll(into, 0o700); err != nil {
		return nil, notDone(p.Path, "moved to the trash", err)
	}
	if err := moveAcross(from, filepath.Join(into, "file")); err != nil {
		os.RemoveAll(into)
		return nil, notDone(p.Path, "moved to the trash", err)
	}
	pruneEmpty(root, filepath.Dir(from))
	m.emptyTrash(filepath.Dir(into), name)
	return map[string]any{"path": path.Clean(p.Path), "size": size, "trash": name}, nil
}

// restoreProjectFile puts what files.remove took back at path (where it was, unless the frame says
// another), when nothing is there now.
func (m *Manager) restoreProjectFile(e Extension, root string, p fileParams) (any, *CallError) {
	if !trashName.MatchString(p.Trash) {
		return nil, callError(KindInvalid, "files.restore takes {folder, path, trash}: trash is what files.remove answered")
	}
	from := filepath.Join(m.dataDir(e), trashFolder, p.Trash)
	info, err := os.Lstat(filepath.Join(from, "file"))
	check := writable
	if err == nil && info.IsDir() {
		check = folderPath
	}
	to, dir, cerr := check(root, "files.restore", p.Path)
	if cerr != nil {
		return nil, cerr
	}
	if err != nil {
		return nil, callError(KindUnavailable, "it is no longer in the trash")
	}
	if _, err := os.Lstat(to); err == nil {
		return nil, callError(KindInvalid, "there is a file %s already", clipText(p.Path, 200))
	}
	undo, cerr := folderFor(dir, p.Path)
	if cerr != nil {
		return nil, cerr
	}
	if err := moveAcross(filepath.Join(from, "file"), to); err != nil {
		undo()
		return nil, notDone(p.Path, "put back", err)
	}
	_ = os.Remove(from)
	return written(to, p.Path), nil
}

// moveAcross renames a file or a folder, or copies it where the two places are not on one disk.
func moveAcross(from, to string) error {
	if paths.Replace(from, to) == nil {
		return nil
	}
	return copyOver(from, to)
}

func copyOver(from, to string) error {
	info, err := os.Lstat(from)
	if err != nil {
		return err
	}
	if info.IsDir() {
		if err := os.CopyFS(to, os.DirFS(from)); err != nil {
			os.RemoveAll(to)
			return err
		}
		return os.RemoveAll(from)
	}
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_WRONLY|os.O_CREATE|os.O_EXCL, info.Mode().Perm())
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(to)
		return err
	}
	in.Close()
	return os.Remove(from)
}

// emptyTrash drops the oldest of an extension's trash past its limits, never the newest.
func (m *Manager) emptyTrash(dir, newest string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	names := make([]string, 0, len(entries))
	sizes := map[string]int64{}
	var all int64
	for _, entry := range entries {
		if !trashName.MatchString(entry.Name()) {
			continue
		}
		names = append(names, entry.Name())
		sizes[entry.Name()] = weigh(filepath.Join(dir, entry.Name(), "file"))
		all += sizes[entry.Name()]
	}
	slices.Sort(names) // the oldest first
	for i, name := range names {
		if name == newest || len(names)-i <= trashKeep && all <= trashBytes {
			return
		}
		_ = os.RemoveAll(filepath.Join(dir, name))
		all -= sizes[name]
	}
}

func hex8() string {
	var b [4]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

// ProjectFile opens a file of a folder the extension lists: what ~project/<folder>/<path> serves, in the
// project its frames were last given, and ~projects/<id>/<folder>/<path>, in another one a live tool's
// call was for (id is "" for the first). Anything wrong answers fs.ErrNotExist.
func (m *Manager) ProjectFile(e Extension, id, name string) (*os.File, error) {
	m.mu.Lock()
	project := m.projectOf[e.Key]
	if id != "" {
		project = m.projectsOf[e.Key][id]
	}
	m.mu.Unlock()
	if project == "" || e.Manifest == nil {
		return nil, fs.ErrNotExist
	}
	for _, folder := range e.Manifest.Permissions.Folders {
		rest, ok := strings.CutPrefix(name, folder+"/")
		if !ok || !localPath(rest) || DotPart(rest) {
			continue
		}
		root, err := m.folderOf(e, project, folder, false)
		if err != nil {
			return nil, fs.ErrNotExist
		}
		return openShown(root, rest)
	}
	// A file of a kind it opens wherever it is. No frame loads what a program is built from: a script among it would run.
	if e.Manifest.Permissions.Files.reads(name) && !isSource(name) && localPath(name) && !DotPart(name) {
		return openShown(project, name)
	}
	return nil, fs.ErrNotExist
}

// openShown opens a file that files.* may touch, or answers fs.ErrNotExist.
func openShown(root, name string) (*os.File, error) {
	real, err := shown(root, filepath.FromSlash(name))
	if err != nil {
		return nil, fs.ErrNotExist
	}
	file, err := openReal(real)
	if err != nil {
		return nil, fs.ErrNotExist
	}
	return file, nil
}

// sawProject keeps a project the page gave a call of the extension, so its files can be served: the one
// its panels show (shown) at ~project/, and each under its id at ~projects/. Only the page names a
// project, never a frame.
func (m *Manager) sawProject(key, project string, shown bool) {
	if project == "" {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.projectOf == nil {
		m.projectOf, m.projectsOf = map[string]string{}, map[string]map[string]string{}
	}
	if shown {
		m.projectOf[key] = project
	}
	if m.projectsOf[key] == nil {
		m.projectsOf[key] = map[string]string{}
	}
	m.projectsOf[key][projectID(project)] = project
}

// A watched folder: what it held at the last look. root is "" while the project has no such folder yet.
type folderWatch struct {
	change  FilesChange
	topic   string // that a page listens to for as long as it wants to be told
	root    string
	kinds   []string          // of the whole project (Everywhere)
	seen    map[string]string // path -> size and time
	since   time.Time         // when it was asked for
	last    time.Time         // when it was looked at last
	next    time.Time         // of the whole project: when it is looked at again, at the earliest
	took    []time.Duration   // of the whole project: how long the last looks took, three at most
	looking bool              // it is being looked at
	again   bool              // it is to be looked at once more after that: something may have changed since it began
}

func watchKey(key, project, folder string) string { return key + "\x00" + project + "\x00" + folder }

// watch starts looking at a folder for the extension, if it does not yet: files.changed tells its
// frames, through Options.FilesChanged, what came, changed or went. The answer has the topic that the page
// listens to for the frame.
func (m *Manager) watch(e Extension, c Call) (any, *CallError) {
	var p fileParams
	if err := params(c.Params, &p); err != nil {
		return nil, err
	}
	if p.Folder == Own {
		return m.watchOwn(e)
	}
	w := &folderWatch{change: FilesChange{Key: e.Key, Project: c.Project, Folder: p.Folder}, since: time.Now()}
	if p.Folder == Everywhere {
		kinds, root, err := kindRoot(e, c.Project)
		if err != nil {
			return nil, err
		}
		w.root, w.kinds = root, kinds.all()
	} else {
		root, err := m.folderOf(e, c.Project, p.Folder, false)
		if err != nil && !err.missing {
			return nil, err
		}
		w.root = root
	}
	if m.opts.FilesChanged == nil {
		return nil, callError(KindUnavailable, "this app tells no file changes")
	}
	k := watchKey(e.Key, c.Project, p.Folder)
	w.topic = FilesTopic + "/" + shortHash(k)
	answer := map[string]any{"watching": true, "topic": w.topic}
	again := func() bool {
		if old, ok := m.watches[k]; ok {
			old.since = w.since
			return true
		}
		return false
	}
	m.mu.Lock()
	watched := again()
	m.mu.Unlock()
	if watched {
		return answer, nil
	}
	w.look(m.ended) // before the lock: a project may be large
	m.mu.Lock()
	if again() {
		m.mu.Unlock()
		return answer, nil
	}
	if m.watches == nil {
		m.watches = map[string]*folderWatch{}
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
	m.watches[k] = w
	if !m.watching && m.ended.Err() == nil {
		m.watching = true
		m.looks.Go(m.lookAtFolders)
	}
	m.mu.Unlock()
	return answer, nil
}

// look reads what the watched folder holds now, and answers the paths that came, changed or went since the last
// look. Only one goroutine at a time looks. Once ctx is done it tells nothing.
func (w *folderWatch) look(ctx context.Context) []string {
	if w.kinds != nil {
		return lookTogether(ctx, []*folderWatch{w})[0]
	}
	if w.root == "" {
		w.root, _ = shown(w.change.Project, filepath.FromSlash(w.change.Folder))
	}
	return w.saw(snapshot(w.root))
}

// lookTogether is one look at a project for all of these, which watch it: git is asked once for the kinds of all. It
// answers for each what look does.
func lookTogether(ctx context.Context, watches []*folderWatch) [][]string {
	began, root := time.Now(), watches[0].root
	var kinds []string
	for _, w := range watches {
		kinds = append(kinds, w.kinds...)
	}
	slices.Sort(kinds)
	names, late := kindNames(ctx, root, slices.Compact(kinds))
	found := make([]kindFound, len(watches))
	for i, w := range watches {
		found[i] = entriesOf(root, names, func(name string) bool { return slices.Contains(w.kinds, fileKind(name)) })
		found[i].late = late
	}
	told := make([][]string, len(watches))
	if ctx.Err() != nil {
		return told
	}
	took := time.Since(began)
	for i, w := range watches {
		w.next = time.Now().Add(w.rest(took))
		told[i] = w.saw(found[i].states(root, w.seen))
	}
	return told
}

// saw keeps what the watched folder holds now, and answers the paths that came, changed or went, 200 at most.
func (w *folderWatch) saw(now map[string]string) []string {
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
	w.seen, w.last = now, time.Now()
	slices.Sort(paths)
	return paths[:min(len(paths), 200)]
}

// rest is how long a watched project rests after one more look, which took that long. The quickest of the last looks
// counts: one that took long because the computer was busy says nothing about the project. Nor does the first one alone.
func (w *folderWatch) rest(took time.Duration) time.Duration {
	w.took = append(w.took, took)
	if len(w.took) == 1 {
		return min(restAfter(took), projectLong)
	}
	w.took = w.took[max(0, len(w.took)-3):]
	return restAfter(slices.Min(w.took))
}

// restAfter is how long a watched project rests after a look that took that long: so long that looking costs next to
// nothing, but no longer than somebody waits for a file that another program has just written.
func restAfter(took time.Duration) time.Duration {
	return max(projectEvery, min(projectRest*took, max(projectLong, projectLeast*took)))
}

// lookSoon ends the rest of the watched projects that which names: they are looked at with the next turn.
func (m *Manager) lookSoon(which func(*folderWatch) bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, w := range m.watches {
		if !which(w) {
			continue
		}
		if w.looking {
			w.again = true
		} else if soon := w.last.Add(projectEvery); soon.Before(w.next) {
			w.next = soon
		}
	}
}

// Heard is told that a page listens to a topic from now on, or again: its extension was opened, or the person came back
// to the app's window, perhaps from the program that they wrote a file with.
func (m *Manager) Heard(topic string) {
	if strings.HasPrefix(topic, FilesTopic+"/") {
		m.lookSoon(func(w *folderWatch) bool { return w.topic == topic })
	}
}

// wroteIn is told that an extension changed a file of a project: what the others show of it is old.
func (m *Manager) wroteIn(project string) {
	m.lookSoon(func(w *folderWatch) bool { return w.kinds != nil && w.change.Project == project })
}

// snapshot is a folder's files, deep, as size and time: 2,000 at most.
func snapshot(root string) map[string]string {
	seen := map[string]string{}
	if root == "" {
		return seen
	}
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
// is on, until the app stops. A whole project is looked at less often, beside the others, and soon where something is
// likely to have changed (lookSoon); where several extensions watch it, once for all of them. One that no page listens
// to rests: what changes there meanwhile is told with the first look after a page listens again.
func (m *Manager) lookAtFolders() {
	ticker := time.NewTicker(WatchEvery)
	defer ticker.Stop()
	for {
		select {
		case <-m.ended.Done():
			return
		case <-ticker.C:
		}
		heard := func(string) bool { return true }
		if m.opts.Listeners != nil {
			listeners := m.opts.Listeners()
			heard = func(topic string) bool { return listeners[topic] > 0 }
		}
		hidden := m.opts.Hidden != nil && m.opts.Hidden()
		now := time.Now()
		m.mu.Lock()
		var folders []*folderWatch
		projects := map[string][]*folderWatch{} // by their root
		for k, w := range m.watches {
			if _, on := m.liveLocked(w.change.Key); !on {
				delete(m.watches, k)
				continue
			}
			if w.looking || !heard(w.topic) || hidden && now.Sub(w.last) < WatchHidden {
				continue
			}
			if w.kinds != nil {
				projects[w.root] = append(projects[w.root], w)
			} else {
				w.looking = true
				folders = append(folders, w)
			}
		}
		for root, watches := range projects {
			if !slices.ContainsFunc(watches, func(w *folderWatch) bool { return !now.Before(w.next) }) {
				delete(projects, root)
				continue
			}
			for _, w := range watches {
				w.looking = true
			}
		}
		if len(m.watches) == 0 {
			m.watching = false
			m.mu.Unlock()
			return
		}
		m.mu.Unlock()
		for _, watches := range projects {
			m.looks.Go(func() { m.lookedAt(watches, lookTogether(m.ended, watches)) })
		}
		for _, w := range folders {
			m.lookedAt([]*folderWatch{w}, [][]string{w.look(m.ended)})
		}
	}
}

// lookedAt ends the look at some folders, and tells of each what changed there.
func (m *Manager) lookedAt(watches []*folderWatch, told [][]string) {
	m.mu.Lock()
	for _, w := range watches {
		if w.again && w.kinds != nil {
			w.next = w.last.Add(projectEvery)
		}
		w.looking, w.again = false, false
	}
	m.mu.Unlock()
	for i, w := range watches {
		if len(told[i]) > 0 {
			change := w.change
			change.Paths = told[i]
			m.opts.FilesChanged(change)
		}
	}
}
