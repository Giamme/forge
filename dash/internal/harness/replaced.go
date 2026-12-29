package harness

import (
	"encoding/json"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/proc"
	"github.com/Giamme/forge/dash/internal/userfile"
)

// npm puts the next version of a package where the old one is in steps: it gives the old one another name beside it, unpacks the next
// one, leads the names of its programs there, and deletes the old one. Where a step fails it goes back. It cannot where it is ended
// in the middle: the computer goes off, or somebody quits the app, which gives npm some seconds, and on Windows none. Nothing that
// works is in the package's place then, and npm no longer puts it there: the old one is in its way under the other name (ENOTEMPTY).
// So the app notes what npm replaces for as long as npm is at it, and takes the old one back itself, at once or as it starts the next
// time.

// replaced is such a note: the package as it was.
type replaced struct {
	Harness string  `json:"harness"`
	Version string  `json:"version"`
	Folder  string  `json:"folder"` // the package's
	Links   string  `json:"links"`  // where npm has the names of its programs
	Had     content `json:"had"`
	PID     int     `json:"pid,omitempty"` // of npm
}

// content is which version of a package a folder has, how many files, and how large they are together.
type content struct {
	Version string `json:"version"`
	Files   int    `json:"files"`
	Bytes   int64  `json:"bytes"`
}

// contentOf leaves out what Python keeps beside the programs it runs, which can come at any time.
func contentOf(dir string) (has content) {
	has.Version, _ = packageIn(dir)
	_ = filepath.WalkDir(dir, func(_ string, entry fs.DirEntry, err error) error {
		switch {
		case err != nil:
			return nil
		case entry.IsDir():
			if entry.Name() == "__pycache__" {
				return fs.SkipDir
			}
			return nil
		}
		has.Files++
		if info, err := entry.Info(); err == nil && info.Mode().IsRegular() {
			has.Bytes += info.Size()
		}
		return nil
	})
	return has
}

const replacedPrefix = "replaced-" // of the notes in the state folder: replaced-forge.json

func replacedFile(stateDir, id string) *userfile.File {
	return &userfile.File{Path: filepath.Join(stateDir, replacedPrefix+id+".json"), Name: "the note of what npm replaces", Most: 1 << 20}
}

// guard keeps that note while npm runs (command.Guard).
type guard struct {
	note replaced
	file *userfile.File
}

// Begins comes before npm runs. What an earlier one left beside the package as it was cut off would be in the way of this one.
func (g *guard) Begins() {
	if old := aside(g.note.Folder); old != "" && g.note.stands() {
		_ = os.RemoveAll(old)
	}
	g.note.Had = contentOf(g.note.Folder)
	g.keep()
}

// Runs says which process npm is.
func (g *guard) Runs(pid int) {
	g.note.PID = pid
	g.keep()
}

// Ends takes the old one back where npm did not come to its end and did not go back either, and says how it stands then. What did not
// work is tried again as the app starts the next time.
func (g *guard) Ends(well bool) string {
	back, err := false, error(nil)
	if !well {
		if back, err = g.note.takeBack(); err != nil {
			return ""
		}
	}
	_ = os.Remove(g.file.Path)
	switch {
	case back:
		return g.note.Version + " is back in its place"
	case !well && g.note.stands() && contentOf(g.note.Folder) == g.note.Had:
		return untouched(g.note.Version).Ends(well)
	}
	return ""
}

func (g *guard) keep() {
	if data, err := json.Marshal(g.note); err == nil {
		_ = g.file.Replace(data)
	}
}

// untouched is the guard of a step that replaces nothing yet: the version that is there stays, however it ends.
type untouched string

func (untouched) Begins()  {}
func (untouched) Runs(int) {}
func (version untouched) Ends(well bool) string {
	if well {
		return ""
	}
	return string(version) + " is as it was"
}

// guarded has the steps of an update with which npm replaces a package looked after.
func (m *Manager) guarded(plan command.Plan, id, version string, from Install) command.Plan {
	if from.ID != "npm" || from.Prefix == "" || from.MovedTo != "" || m.opts.StateDir == "" {
		return plan
	}
	note := replaced{Harness: id, Version: version}
	note.Folder, note.Links = npmPlaces(from, m.opts.System.GOOS)
	if info, err := os.Lstat(note.Folder); err != nil || !info.IsDir() {
		return plan // somebody's own link to a checkout, which npm replaces with one move
	}
	for i, step := range plan.Steps {
		if !step.Forge && len(step.Argv) > 3 && slices.Equal(step.Argv[1:3], []string{"install", "-g"}) {
			plan.Steps[i].Guard = &guard{note: note, file: replacedFile(m.opts.StateDir, id)}
		}
	}
	return plan
}

// npmPlaces are the folder of a package in npm's global prefix, and the one in which npm has the names of its programs.
func npmPlaces(from Install, goos string) (folder, links string) {
	name := filepath.FromSlash(from.Package)
	if goos == "windows" {
		return filepath.Join(from.Prefix, "node_modules", name), from.Prefix
	}
	return filepath.Join(from.Prefix, "lib", "node_modules", name), filepath.Join(from.Prefix, "bin")
}

// TakeBack takes back what npm was at as the app ended, and says of which harnesses that was, or of Forge.
func TakeBack(stateDir string, now time.Time) []Record {
	entries, _ := os.ReadDir(stateDir)
	var back []Record
	for _, entry := range entries {
		id, found := strings.CutPrefix(strings.TrimSuffix(entry.Name(), ".json"), replacedPrefix)
		if !found || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		file := replacedFile(stateDir, id)
		data, err := file.Read()
		var note replaced
		if err != nil || json.Unmarshal(data, &note) != nil || note.Folder == "" {
			_ = os.Remove(file.Path)
			continue
		}
		if note.atWork() {
			continue // npm outlived the app
		}
		again, err := note.takeBack()
		if err != nil {
			continue // it stays for the next time
		}
		_ = os.Remove(file.Path)
		if again {
			back = append(back, Record{At: now.UnixMilli(), Harness: note.Harness, Action: "update", From: note.Version, To: note.Version,
				Result: command.Stopped, Detail: "it was cut off"})
		}
	}
	return back
}

// atWork says whether npm is still there, after a moment in which it may come to its end. Another program may have its number by
// now, as after the computer went off.
func (r replaced) atWork() bool {
	return r.PID > 0 && isNPM(r.PID) && !proc.WaitGone(r.PID, npmGrace)
}

var npmGrace = 5 * time.Second

// isNPM is replaceable in tests.
var isNPM = func(pid int) bool { return npmProgram.MatchString(proc.Program(pid)) }

// npm is a script that node runs, and on Windows cmd runs that. On a Mac it is known by the title it gives itself, its whole line.
var npmProgram = regexp.MustCompile(`(?i)(?:^|[/\\])(?:npm|node(?:js)?|cmd)(?:\.exe)?(?: |$)`)

// takeBack does what npm did not come to, and says whether the old one is back by it. It can be cut off itself: the folder comes last.
func (r replaced) takeBack() (bool, error) {
	old := aside(r.Folder)
	if old == "" {
		return false, nil // npm came to its end, or went back itself
	}
	if r.stands() && contentOf(old) != r.Had {
		// npm was deleting the old one, which it does at the very end. The rest of it would be in the way of the next update.
		return false, soon(func() error { return os.RemoveAll(old) })
	}
	_, programs := packageIn(old)
	for name := range programs {
		for _, link := range []string{name, name + ".cmd", name + ".ps1"} { // the last two are Windows'
			link = filepath.Join(r.Links, link)
			if was := aside(link); was != "" {
				_ = os.Remove(link)
				if err := soon(func() error { return os.Rename(was, link) }); err != nil {
					return false, err
				}
			}
		}
	}
	if err := soon(func() error { return os.RemoveAll(r.Folder) }); err != nil {
		return false, err
	}
	return true, soon(func() error { return os.Rename(old, r.Folder) })
}

// stands says whether the package in the place can be used, as far as can be seen from outside: npm leads the names of its programs
// there once all of it is unpacked.
func (r replaced) stands() bool {
	_, programs := packageIn(r.Folder)
	for name, file := range programs {
		if !isFile(filepath.Join(r.Folder, filepath.FromSlash(file))) || !isFile(filepath.Join(r.Links, name)) {
			return false
		}
	}
	return len(programs) > 0
}

// packageIn is which version of its package a folder has, and the names of its programs with the file of each.
func packageIn(folder string) (version string, programs map[string]string) {
	data, err := os.ReadFile(filepath.Join(folder, "package.json"))
	if err != nil {
		return "", nil
	}
	var says struct {
		Name    string          `json:"name"`
		Version string          `json:"version"`
		Bin     json.RawMessage `json:"bin"`
	}
	if json.Unmarshal(data, &says) != nil {
		return "", nil
	}
	var one string
	if json.Unmarshal(says.Bin, &one) == nil && one != "" {
		return says.Version, map[string]string{path.Base(says.Name): one}
	}
	_ = json.Unmarshal(says.Bin, &programs)
	return says.Version, programs
}

// aside is the file or folder that npm gave another name, "" for none: `.forge-r73D0nth` for `forge`.
func aside(path string) string {
	entries, _ := os.ReadDir(filepath.Dir(path))
	for _, entry := range entries {
		if match := asideName.FindStringSubmatch(entry.Name()); match != nil && match[1] == filepath.Base(path) {
			return filepath.Join(filepath.Dir(path), entry.Name())
		}
	}
	return ""
}

var asideName = regexp.MustCompile(`^\.(.+)-[A-Za-z0-9]{8}$`)

// soon does what Windows may refuse for a moment, while a program that has just ended still has a file open.
func soon(do func() error) error {
	err := do()
	for until := time.Now().Add(5 * time.Second); err != nil && runtime.GOOS == "windows" && time.Now().Before(until); err = do() {
		time.Sleep(50 * time.Millisecond)
	}
	return err
}
