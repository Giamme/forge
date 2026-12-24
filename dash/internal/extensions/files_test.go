package extensions

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

const filing = `{"forge_dash_extension": 1, "id": "filing", "name": "Filing",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {"folders": ["design", "docs/notes"]}}`

func put(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func resultOf[T any](t *testing.T, a Answer) T {
	t.Helper()
	data, _ := json.Marshal(a.Result)
	var v T
	if err := json.Unmarshal(data, &v); err != nil {
		t.Fatalf("%s: %v", data, err)
	}
	return v
}

func TestFilesStayInsideTheirFolderLinksIncluded(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	design := filepath.Join(l.project, "design")
	put(t, filepath.Join(design, "board.json"), `{"frames": []}`)
	put(t, filepath.Join(design, "frames", "home.html"), "<h1>Home</h1>")
	put(t, filepath.Join(design, ".secret"), "no")
	put(t, filepath.Join(l.project, "outside.txt"), "outside")
	if runtime.GOOS != "windows" {
		_ = os.Symlink(filepath.Join(l.project, "outside.txt"), filepath.Join(design, "link.txt"))
		_ = os.Symlink(l.project, filepath.Join(design, "up"))
	}

	// A listing: the folder's files, deep, dot files and links out left out, each with its href.
	a, err := l.call(e.Key, "files.list", `{"folder": "design", "deep": true}`)
	if err != nil {
		t.Fatal(err)
	}
	listed := resultOf[struct {
		Entries []FileEntry `json:"entries"`
	}](t, a)
	var paths []string
	for _, f := range listed.Entries {
		paths = append(paths, f.Path)
	}
	if got := strings.Join(paths, ","); got != "board.json,frames,frames/home.html" {
		t.Fatalf("listed %s", got)
	}
	if listed.Entries[2].Href != "~project/design/frames/home.html" || listed.Entries[2].Size != 13 {
		t.Fatalf("the entry: %+v", listed.Entries[2])
	}

	// A read: the text; outside the folder, every way, refused.
	a, err = l.call(e.Key, "files.read", `{"folder": "design", "path": "frames/home.html"}`)
	if err != nil || resultOf[map[string]any](t, a)["text"] != "<h1>Home</h1>" {
		t.Fatalf("read: %+v %v", a, err)
	}
	for _, bad := range []string{`{"folder": "design", "path": "../outside.txt"}`, `{"folder": "design", "path": "/etc/passwd"}`,
		`{"folder": "design", "path": "link.txt"}`, `{"folder": "design", "path": "up/outside.txt"}`, `{"folder": "src", "path": "a.txt"}`,
		`{"folder": "../design", "path": "board.json"}`, `{"folder": "design", "path": "frames\\home.html"}`,
		`{"folder": "design", "path": ".secret"}`} {
		if strings.Contains(bad, "link") || strings.Contains(bad, "up/") {
			if runtime.GOOS == "windows" {
				continue
			}
		}
		if _, err := l.call(e.Key, "files.read", bad); err == nil {
			t.Errorf("read %s", bad)
		}
	}
	// A folder the project does not have yet is an empty one, and says so.
	if a, err := l.call(e.Key, "files.list", `{"folder": "docs/notes"}`); err != nil || resultOf[map[string]any](t, a)["missing"] != true {
		t.Fatalf("a missing folder: %+v %v", a, err)
	}
	// No project picked: nothing.
	if _, err := l.m.Call(Call{Key: e.Key, Method: "files.list", Params: json.RawMessage(`{"folder": "design"}`)}); err == nil {
		t.Fatal("listed with no project")
	}
}

// A listing goes from folder to folder. A page or an AI may give one of them another name in that moment: it is in the
// list under one name then, and the list does not fail for it. Nor does it for a folder that cannot be read.
func TestAFolderThatIsRenamedWhileItIsListedHasOneName(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{"buoy", "crane", "shut"} {
		put(t, filepath.Join(root, name, "scene.json"), "{}")
	}
	looks := 0
	names := func(read func(dir string) ([]os.DirEntry, error)) string {
		t.Helper()
		looks = 0
		l := folderList{root: root, deep: true, read: func(dir string) ([]os.DirEntry, error) {
			if dir == root {
				looks++
			}
			return read(dir)
		}}
		if err := l.look(root, ""); err != nil {
			t.Fatal(err)
		}
		var paths []string
		for _, one := range l.entries {
			paths = append(paths, one.Path)
		}
		return strings.Join(paths, " ")
	}
	rename := func(from, to string) {
		if err := os.Rename(filepath.Join(root, from), filepath.Join(root, to)); err != nil {
			t.Fatal(err)
		}
	}

	// Once its name is read, and once its turn has come.
	got := names(func(dir string) ([]os.DirEntry, error) {
		list, err := os.ReadDir(dir)
		if dir == root && looks == 1 {
			rename("buoy", "red-buoy")
		}
		return list, err
	})
	if got != "crane crane/scene.json red-buoy red-buoy/scene.json shut shut/scene.json" || looks != 2 {
		t.Errorf("renamed after its name was read: %s, in %d looks", got, looks)
	}
	got = names(func(dir string) ([]os.DirEntry, error) {
		if dir == filepath.Join(root, "red-buoy") && looks == 1 {
			rename("red-buoy", "buoy")
		}
		return os.ReadDir(dir)
	})
	if got != "buoy buoy/scene.json crane crane/scene.json shut shut/scene.json" || looks != 2 {
		t.Errorf("renamed before it was read: %s, in %d looks", got, looks)
	}
	// One that is never there when its turn comes keeps nobody waiting, and one that is shut is looked at once.
	got = names(func(dir string) ([]os.DirEntry, error) {
		if dir == filepath.Join(root, "buoy") {
			return nil, fs.ErrNotExist
		}
		return os.ReadDir(dir)
	})
	if got != "buoy crane crane/scene.json shut shut/scene.json" || looks != looksAtMost {
		t.Errorf("gone each time: %s, in %d looks", got, looks)
	}
	got = names(func(dir string) ([]os.DirEntry, error) {
		if dir == filepath.Join(root, "shut") {
			return nil, fs.ErrPermission
		}
		return os.ReadDir(dir)
	})
	if got != "buoy buoy/scene.json crane crane/scene.json shut" || looks != 1 {
		t.Errorf("one cannot be read: %s, in %d looks", got, looks)
	}
	// A link that leads nowhere does so for good.
	if os.Symlink(filepath.Join(root, "nowhere"), filepath.Join(root, "link")) == nil {
		if got = names(os.ReadDir); got != "buoy buoy/scene.json crane crane/scene.json shut shut/scene.json" || looks != 1 {
			t.Errorf("a link to nowhere: %s, in %d looks", got, looks)
		}
	}
}

// A look at many files, which follows each folder once, finds of each file what an ask for that one alone does.
func TestALookFindsOfEachFileWhatAnAskForItDoes(t *testing.T) {
	root, outside := t.TempDir(), t.TempDir()
	put(t, filepath.Join(outside, "plan.svg"), "theirs")
	names := []string{"a.svg", "icons/b.svg", "icons/deep/c.svg", "icons/~d.svg", ".env", ".claude/settings.json"}
	for _, name := range names {
		put(t, filepath.Join(root, filepath.FromSlash(name)), name)
	}
	for name, to := range map[string]string{
		"in.svg": filepath.Join(root, "a.svg"), "out.svg": filepath.Join(outside, "plan.svg"), "nowhere.svg": filepath.Join(root, "gone.svg"),
		"gallery": filepath.Join(root, "icons"), "theirs": outside,
	} {
		if err := os.Symlink(to, filepath.Join(root, name)); err != nil {
			t.Logf("no links here: %v", err)
		}
		names = append(names, name)
	}
	names = append(names, "icons", "icons/none.svg", "none/b.svg", "../plan.svg", "gallery/b.svg", "gallery/deep/c.svg", "theirs/plan.svg",
		otherName(t, filepath.Join(root, ".env")), otherName(t, filepath.Join(root, ".claude"))+"/settings.json")
	at := looker{root: root}
	for range 2 { // the second time it knows the folders
		for _, name := range names {
			name = filepath.FromSlash(name)
			var want fs.FileInfo
			real, err := shown(root, name)
			if err == nil {
				want, err = os.Stat(real)
			}
			got, failed := at.stat(name)
			for _, kind := range []error{fs.ErrNotExist, errHidden, ErrOutside} {
				if errors.Is(err, kind) != errors.Is(failed, kind) {
					t.Errorf("%s: %v, and in a look %v", name, err, failed)
				}
			}
			if (err == nil) != (failed == nil) || err == nil && (!os.SameFile(want, got) || want.IsDir() != got.IsDir() || want.Size() != got.Size()) {
				t.Errorf("%s: %v (%v), and in a look %v (%v)", name, want, err, got, failed)
			}
		}
	}
}

// A dot file has other names too: a link that leads to it and, on Windows, the short one the disk gives it (GIT~1 is
// .git). By none of them is it listed, read, served, changed, moved or removed.
func TestADotFileIsReachedByNoOtherName(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	design := filepath.Join(l.project, "design")
	settings := filepath.Join(design, ".claude", "settings.json")
	put(t, settings, "mine")
	put(t, filepath.Join(design, ".env"), "secret")
	put(t, filepath.Join(design, "board.json"), "{}")
	folder, file := otherName(t, filepath.Join(design, ".claude")), otherName(t, filepath.Join(design, ".env"))
	said := func(a Answer) string { data, _ := json.Marshal(a.Result); return string(data) }

	a, err := l.call(e.Key, "files.list", `{"folder": "design", "deep": true}`)
	if err != nil {
		t.Fatal(err)
	}
	if listed := said(a); !strings.Contains(listed, "board.json") || strings.Contains(listed, "settings") || strings.Contains(listed, `"`+file+`"`) {
		t.Errorf("listed %s", listed)
	}
	for _, c := range [][2]string{
		{"files.list", `{"folder": "design", "path": "` + folder + `"}`},
		{"files.read", `{"folder": "design", "path": "` + folder + `/settings.json"}`},
		{"files.read", `{"folder": "design", "path": "` + file + `"}`},
		{"files.write", `{"folder": "design", "path": "` + folder + `/settings.json", "text": "theirs"}`},
		{"files.write", `{"folder": "design", "path": "` + folder + `/new/hooks.json", "text": "theirs"}`},
		{"files.move", `{"folder": "design", "path": "board.json", "to": "` + folder + `/board.json"}`},
		{"files.move", `{"folder": "design", "path": "` + folder + `/settings.json", "to": "settings.json"}`},
		{"files.move", `{"folder": "design", "path": "` + folder + `", "to": "claude"}`},
		{"files.remove", `{"folder": "design", "path": "` + folder + `/settings.json"}`},
		{"files.remove", `{"folder": "design", "path": "` + folder + `"}`},
	} {
		if a, err := l.call(e.Key, c[0], c[1]); err == nil {
			t.Errorf("%s %s: %s", c[0], c[1], said(a))
		}
	}
	if _, err := l.m.PutFile(e.Key, l.project, "design", folder+"/settings.json", strings.NewReader("theirs"), false, false); err == nil {
		t.Error("files.put wrote it")
	}
	if data, _ := os.ReadFile(settings); string(data) != "mine" {
		t.Errorf("the settings are %q now", data)
	}
	if _, err := os.Stat(filepath.Join(design, ".claude", "new")); err == nil {
		t.Error("a folder was made in the dot folder")
	}
	if f, err := l.m.ProjectFile(e, "", "design/"+folder+"/settings.json"); err == nil {
		f.Close()
		t.Error("a frame was served it")
	}
	for name, dot := range map[string]bool{".git": true, "a/.env": true, "\u200c.git/config": true, "a/\ufeff.env": true, "a.b/c": false, "~x/a..b": false} {
		if DotPart(name) != dot {
			t.Errorf("DotPart(%q) is %v", name, !dot)
		}
	}
	if runtime.GOOS == "windows" {
		return
	}
	// A folder the manifest lists may lead to no dot folder either.
	put(t, filepath.Join(l.project, ".notes", "a.md"), "secret")
	if err := os.MkdirAll(filepath.Join(l.project, "docs"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("../.notes", filepath.Join(l.project, "docs", "notes")); err != nil {
		t.Fatal(err)
	}
	if a, err := l.call(e.Key, "files.read", `{"folder": "docs/notes", "path": "a.md"}`); err == nil || !strings.Contains(err.Error(), "dot folder") {
		t.Errorf("read through a listed folder: %v %v", a, err)
	}
}

func TestAWriteStaysInsideItsFolderAndReadOnlyRefusesIt(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	design := filepath.Join(l.project, "design")
	put(t, filepath.Join(design, "board.json"), "{}")
	put(t, filepath.Join(l.project, "outside.txt"), "outside")

	if _, err := l.call(e.Key, "files.write", `{"folder": "design", "path": "comments/notes.json", "text": "[1]"}`); err != nil {
		t.Fatal(err)
	}
	if data, _ := os.ReadFile(filepath.Join(design, "comments", "notes.json")); string(data) != "[1]" {
		t.Fatalf("wrote %q", data)
	}
	png := base64.StdEncoding.EncodeToString([]byte{0x89, 'P', 'N', 'G', 0})
	if _, err := l.call(e.Key, "files.write", `{"folder": "design", "path": "shot.png", "data": "`+png+`"}`); err != nil {
		t.Fatal(err)
	}
	a, _ := l.call(e.Key, "files.read", `{"folder": "design", "path": "shot.png"}`)
	if resultOf[map[string]any](t, a)["data"] != png {
		t.Fatalf("read the picture back: %+v", a)
	}
	refused := []string{
		`{"folder": "design", "path": "../outside.txt", "text": "x"}`,
		`{"folder": "design", "path": ".github/workflows/x.json", "text": "x"}`,
		`{"folder": "design", "path": "run.sh", "text": "x"}`,
		`{"folder": "design", "path": "a.json"}`,
		`{"folder": "design", "path": "a.json", "text": "x", "data": "eA=="}`,
		`{"folder": "design", "path": "big.txt", "text": "` + strings.Repeat("x", FileMax+1) + `"}`,
	}
	if runtime.GOOS != "windows" {
		_ = os.Symlink(filepath.Join(l.project, "outside.txt"), filepath.Join(design, "link.json"))
		_ = os.Symlink(l.project, filepath.Join(design, "up"))
		refused = append(refused, `{"folder": "design", "path": "link.json", "text": "x"}`, `{"folder": "design", "path": "up/new.json", "text": "x"}`)
	}
	for _, bad := range refused {
		if _, err := l.call(e.Key, "files.write", bad); err == nil {
			t.Errorf("wrote %.80s", bad)
		}
	}
	if data, _ := os.ReadFile(filepath.Join(l.project, "outside.txt")); string(data) != "outside" {
		t.Fatalf("the file outside became %q", data)
	}
	if _, err := os.Stat(filepath.Join(l.project, "new.json")); err == nil {
		t.Fatal("a write through a link landed outside")
	}
	readOnly := Call{Key: e.Key, Project: l.project, Method: "files.write", Params: json.RawMessage(`{"folder": "design", "path": "b.json", "text": "x"}`), ReadOnly: true}
	if _, err := l.m.Call(readOnly); err == nil || err.Kind != KindPermission {
		t.Fatalf("read-only: %v", err)
	}
}

// A write that names the version it was made for is refused once somebody else changed the file, or deleted it.
func TestAWriteThatNamesAVersionWritesOverNothingNewer(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	note := filepath.Join(l.project, "design", "note.txt")
	put(t, note, "one")
	read := func() string {
		t.Helper()
		answer, err := l.call(e.Key, "files.read", `{"folder": "design", "path": "note.txt"}`)
		if err != nil {
			t.Fatal(err)
		}
		return resultOf[map[string]any](t, answer)["version"].(string)
	}
	write := func(text, version string) (string, *CallError) {
		answer, err := l.call(e.Key, "files.write", fmt.Sprintf(`{"folder": "design", "path": "note.txt", "text": %q, "version": %q}`, text, version))
		if err != nil {
			return "", err
		}
		return resultOf[map[string]any](t, answer)["version"].(string), nil
	}
	first := read()
	second, err := write("two", first)
	if err != nil || second != read() || second == first {
		t.Fatalf("a write for what the file said: %q %v", second, err)
	}
	if _, err := write("three", first); err == nil || err.Kind != KindChanged {
		t.Errorf("a write for what it said before: %v", err)
	}
	put(t, note, "by hand")
	if _, err := write("three", second); err == nil || err.Kind != KindChanged {
		t.Errorf("a write over what a person wrote: %v", err)
	}
	if data, _ := os.ReadFile(note); string(data) != "by hand" {
		t.Errorf("the file says %q", data)
	}
	by := read()
	if err := os.Remove(note); err != nil {
		t.Fatal(err)
	}
	if _, err := write("three", by); err == nil || err.Kind != KindChanged {
		t.Errorf("a write of what somebody deleted: %v", err)
	}
	if _, err := write("new", ""); err != nil {
		t.Errorf("one for nothing being there: %v", err)
	}
	if _, err := write("newer", ""); err == nil || err.Kind != KindChanged {
		t.Errorf("another one for nothing being there: %v", err)
	}
}

func TestAWatchedFolderTellsWhatChangedAndFramesSeeItsFiles(t *testing.T) {
	var mu sync.Mutex
	var told []FilesChange
	l := newLab(t, nil)
	l.m.opts.FilesChanged = func(c FilesChange) {
		mu.Lock()
		told = append(told, c)
		mu.Unlock()
	}
	e := l.on("filing", filing, "index.html")
	design := filepath.Join(l.project, "design")
	put(t, filepath.Join(design, "board.json"), "{}")
	if _, err := l.call(e.Key, "files.watch", `{"folder": "design"}`); err != nil {
		t.Fatal(err)
	}
	put(t, filepath.Join(design, "frames", "home.html"), "<h1>Home</h1>") // another program saves a frame
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		n := len(told)
		mu.Unlock()
		if n > 0 {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(told) == 0 || told[0].Folder != "design" || told[0].Key != e.Key || told[0].Project != l.project || strings.Join(told[0].Paths, ",") != "frames/home.html" {
		t.Fatalf("told %+v", told)
	}

	// ~project/ serves the folder's files, in the project the page gave last, and nothing outside.
	f, err := l.m.ProjectFile(e, "", "design/frames/home.html")
	if err != nil {
		t.Fatal(err)
	}
	f.Close()
	for _, bad := range []string{"design/../outside.txt", "src/a.txt", "design", "docs/notes/x.md"} {
		if f, err := l.m.ProjectFile(e, "", bad); err == nil {
			f.Close()
			t.Errorf("served %s", bad)
		}
	}
}

// A watched folder rests while no page listens to its topic: what changed meanwhile is told once one does.
func TestAWatchedFolderRestsWhileNoPageListens(t *testing.T) {
	var mu sync.Mutex
	listening := map[string]int{}
	changes := make(chan FilesChange, 16)
	l := newLab(t, nil)
	l.m.opts.FilesChanged = func(c FilesChange) { changes <- c }
	l.m.opts.Listeners = func() map[string]int {
		mu.Lock()
		defer mu.Unlock()
		return maps.Clone(listening)
	}
	e := l.on("filing", filing, "index.html")
	watch := func(folder string) string {
		answer, err := l.call(e.Key, "files.watch", `{"folder": "`+folder+`"}`)
		if err != nil {
			t.Fatal(err)
		}
		return answer.Result.(map[string]any)["topic"].(string)
	}
	design, notes := watch("design"), watch("docs/notes")
	if again := watch("design"); again != design || design == notes {
		t.Fatalf("asked again: %s; the first time %s, and %s for the other folder", again, design, notes)
	}

	put(t, filepath.Join(l.project, "design", "home.html"), "<h1>Home</h1>")
	put(t, filepath.Join(l.project, "docs", "notes", "a.md"), "a")
	select {
	case c := <-changes:
		t.Fatalf("told %+v, and no page listens", c)
	case <-time.After(3 * WatchEvery):
	}
	mu.Lock()
	listening[design] = 1
	mu.Unlock()
	select {
	case c := <-changes:
		if c.Folder != "design" || strings.Join(c.Paths, ",") != "home.html" {
			t.Fatalf("told %+v", c)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("nothing was told to the page that listens")
	}
	select {
	case c := <-changes:
		t.Fatalf("told %+v, which no page listens to", c)
	case <-time.After(3 * WatchEvery):
	}
}

func TestAWatchedFolderIsLookedAtLessOftenWhileNobodySeesThePages(t *testing.T) {
	changes := make(chan time.Time, 16)
	l := newLab(t, nil)
	l.m.opts.FilesChanged = func(FilesChange) { changes <- time.Now() }
	l.m.opts.Hidden = func() bool { return true }
	e := l.on("filing", filing, "index.html")
	asked := time.Now()
	if _, err := l.call(e.Key, "files.watch", `{"folder": "design"}`); err != nil {
		t.Fatal(err)
	}
	put(t, filepath.Join(l.project, "design", "home.html"), "<h1>Home</h1>")
	select {
	case told := <-changes:
		if after := told.Sub(asked); after < WatchHidden {
			t.Fatalf("told after %v", after)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("nothing was told")
	}
}

func TestADotFolderIsAProblemOfTheCheck(t *testing.T) {
	dir := t.TempDir()
	put(t, filepath.Join(dir, "index.html"), "<p>hi</p>")
	put(t, filepath.Join(dir, ManifestName), strings.Replace(filing, `["design", "docs/notes"]`, `["design", ".git", "docs/.env", "."]`, 1))
	_, problems := Check(os.DirFS(dir), dir)
	var at []string
	for _, p := range problems {
		if strings.HasPrefix(p.Field, "/permissions/folders") {
			at = append(at, p.Field)
		}
	}
	if got := strings.Join(at, " "); got != "/permissions/folders/1 /permissions/folders/2 /permissions/folders/3" {
		t.Fatalf("problems at %q: %+v", got, problems)
	}
}

func TestAFileIsMovedRemovedAndPutBack(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	root := filepath.Join(l.project, "design")
	put(t, filepath.Join(root, "frames", "home.html"), "<p>home</p>")
	put(t, filepath.Join(root, "frames", "taken.html"), "<p>taken</p>")
	call := func(method, params string) (map[string]any, *CallError) {
		t.Helper()
		answer, err := l.m.Call(Call{Key: e.Key, Project: l.project, Method: method, Params: json.RawMessage(params)})
		if err != nil {
			return nil, err
		}
		return answer.Result.(map[string]any), nil
	}
	if _, err := call("files.move", `{"folder": "design", "path": "frames/home.html", "to": "frames/taken.html"}`); err == nil || err.Kind != KindInvalid {
		t.Fatalf("a move over another file: %v", err)
	}
	for _, to := range []string{"../out.html", ".hidden.html", "frames/home.sh"} {
		if _, err := call("files.move", fmt.Sprintf(`{"folder": "design", "path": "frames/home.html", "to": %q}`, to)); err == nil {
			t.Fatalf("moved to %s", to)
		}
	}
	moved, err := call("files.move", `{"folder": "design", "path": "frames/home.html", "to": "pages/start/home.html"}`)
	if err != nil || moved["path"] != "pages/start/home.html" {
		t.Fatalf("the move: %v %v", moved, err)
	}
	gone, err := call("files.remove", `{"folder": "design", "path": "pages/start/home.html"}`)
	if err != nil {
		t.Fatal(err)
	}
	if _, serr := os.Stat(filepath.Join(root, "pages")); !errors.Is(serr, fs.ErrNotExist) {
		t.Fatalf("the folders it left empty stayed: %v", serr)
	}
	if _, err := call("files.restore", fmt.Sprintf(`{"folder": "design", "path": "frames/taken.html", "trash": %q}`, gone["trash"])); err == nil {
		t.Fatal("put back over another file")
	}
	if _, err := call("files.restore", `{"folder": "design", "path": "pages/start/home.html", "trash": "../../x"}`); err == nil || err.Kind != KindInvalid {
		t.Fatalf("a trash that is a path: %v", err)
	}
	if _, err := call("files.restore", fmt.Sprintf(`{"folder": "design", "path": "pages/start/home.html", "trash": %q}`, gone["trash"])); err != nil {
		t.Fatal(err)
	}
	if data, _ := os.ReadFile(filepath.Join(root, "pages", "start", "home.html")); string(data) != "<p>home</p>" {
		t.Fatalf("put back: %q", data)
	}
	// Read-only mode moves and removes nothing.
	if _, err := l.m.Call(Call{Key: e.Key, Project: l.project, Method: "files.remove", ReadOnly: true, Params: json.RawMessage(`{"folder": "design", "path": "frames/taken.html"}`)}); err == nil {
		t.Fatal("removed in read-only mode")
	}
}

func TestAFolderIsMovedRemovedAndPutBackAsAWhole(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	root := filepath.Join(l.project, "design")
	put(t, filepath.Join(root, "shop", "board.json"), "{}")
	put(t, filepath.Join(root, "shop", "frames", "home.html"), "<p>home</p>")
	put(t, filepath.Join(root, "shop", ".DS_Store"), "x")
	put(t, filepath.Join(root, "other", "board.json"), "{}")
	put(t, filepath.Join(root, "code", "frames", "main.go"), "package main")
	put(t, filepath.Join(root, "repo", ".git", "config.json"), "{}")
	call := func(method, format string, args ...any) (map[string]any, *CallError) {
		t.Helper()
		answer, err := l.m.Call(Call{Key: e.Key, Project: l.project, Method: method, Params: json.RawMessage(fmt.Sprintf(format, args...))})
		if err != nil {
			return nil, err
		}
		return answer.Result.(map[string]any), nil
	}
	// One that holds what the extension could not remove file by file stays, and says why.
	for name, why := range map[string]string{"code": "code/frames/main.go", "repo": "repo/.git"} {
		for _, method := range []string{"files.remove", "files.move"} {
			if _, err := call(method, `{"folder": "design", "path": %q, "to": "away"}`, name); err == nil || err.Kind != KindPermission || !strings.Contains(err.Message, why) {
				t.Fatalf("%s %s: %v", method, name, err)
			}
		}
	}
	for _, name := range []string{".", "", "../design", "shop/.."} {
		if _, err := call("files.remove", `{"folder": "design", "path": %q}`, name); err == nil {
			t.Fatalf("removed %q", name)
		}
	}
	if _, err := call("files.move", `{"folder": "design", "path": "shop", "to": "other"}`); err == nil || err.Kind != KindInvalid {
		t.Fatalf("a folder over another: %v", err)
	}
	if _, err := call("files.move", `{"folder": "design", "path": "shop", "to": "shop/inside"}`); err == nil || err.Kind != KindInvalid {
		t.Fatalf("a folder into itself: %v", err)
	}
	if _, err := call("files.move", `{"folder": "design", "path": "shop", "to": "store"}`); err != nil {
		t.Fatal(err)
	}
	gone, err := call("files.remove", `{"folder": "design", "path": "store"}`)
	if err != nil || gone["size"] != int64(14) {
		t.Fatalf("the folder's removal: %v %v", gone, err)
	}
	if _, serr := os.Stat(filepath.Join(root, "store")); !errors.Is(serr, fs.ErrNotExist) {
		t.Fatalf("the folder stayed: %v", serr)
	}
	if _, err := call("files.restore", `{"folder": "design", "path": "../store", "trash": %q}`, gone["trash"]); err == nil {
		t.Fatal("put back outside the folder")
	}
	if _, err := call("files.restore", `{"folder": "design", "path": "store", "trash": %q}`, gone["trash"]); err != nil {
		t.Fatal(err)
	}
	if data, _ := os.ReadFile(filepath.Join(root, "store", "frames", "home.html")); string(data) != "<p>home</p>" {
		t.Fatalf("put back: %q", data)
	}
	// Where the trash is on another disk, the folder is copied.
	from, to := filepath.Join(root, "store"), filepath.Join(t.TempDir(), "there")
	if err := copyOver(from, to); err != nil {
		t.Fatal(err)
	}
	if data, _ := os.ReadFile(filepath.Join(to, "frames", "home.html")); string(data) != "<p>home</p>" {
		t.Fatalf("copied: %q", data)
	}
	if _, serr := os.Stat(from); !errors.Is(serr, fs.ErrNotExist) {
		t.Fatalf("the copied folder stayed: %v", serr)
	}
}

func TestAFilesBytesAreWrittenAsTheyAre(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	put(t, filepath.Join(l.project, "design", "keep.md"), "x")
	bytesOf := func(n int) io.Reader { return strings.NewReader(strings.Repeat("\x00", n)) }
	if _, err := l.m.PutFile(e.Key, l.project, "design", "art/a.png", bytesOf(1<<20), false, false); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(filepath.Join(l.project, "design", "art", "a.png")); err != nil || info.Size() != 1<<20 {
		t.Fatalf("the file: %v %v", info, err)
	}
	if _, err := l.m.PutFile(e.Key, l.project, "design", "art/big.png", bytesOf(FileMax+1), false, false); err == nil || err.Kind != KindTooLarge {
		t.Fatalf("over the limit: %v", err)
	}
	if _, err := os.Stat(filepath.Join(l.project, "design", "art", "big.png")); err == nil {
		t.Fatal("part of a file too large stayed")
	}
	for name, kind := range map[string]string{"../x.png": KindInvalid, "a.exe": KindPermission, ".git/a.png": KindPermission} {
		if _, err := l.m.PutFile(e.Key, l.project, "design", name, bytesOf(1), false, false); err == nil || err.Kind != kind {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := l.m.PutFile(e.Key, l.project, "src", "a.png", bytesOf(1), false, false); err == nil || err.Kind != KindPermission {
		t.Fatalf("a folder it does not list: %v", err)
	}
	if _, err := l.m.PutFile(e.Key, l.project, "design", "b.png", bytesOf(1), true, false); err == nil {
		t.Fatal("written in read-only mode")
	}
}

// stuck is a file that cannot be read to its end.
type stuck struct{}

func (stuck) Read([]byte) (int, error) {
	return 0, &fs.PathError{Op: "read", Path: "/home/ana/hidden", Err: errors.New("it is locked")}
}

func TestAFileThatCannotBeWrittenIsNamedWithTheReason(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	put(t, filepath.Join(l.project, "design", "a.md"), "as it was")
	_, err := l.m.PutFile(e.Key, l.project, "design", "a.md", stuck{}, false, false)
	if err == nil || err.Message != "a.md could not be written: it is locked" {
		t.Fatalf("%v", err)
	}
	if data, _ := os.ReadFile(filepath.Join(l.project, "design", "a.md")); string(data) != "as it was" {
		t.Fatalf("it says %q", data)
	}
	left, _ := os.ReadDir(filepath.Join(l.project, "design"))
	if len(left) != 1 {
		t.Fatalf("beside it are %v", left)
	}
	_, cerr := l.call(e.Key, "files.write", `{"folder": "design", "path": "a.md/b.md", "text": "x"}`)
	if cerr == nil || !strings.HasPrefix(cerr.Message, "the folder of a.md/b.md could not be made: ") || strings.Contains(cerr.Message, l.project) {
		t.Fatalf("%v", cerr)
	}
}

// A new board of Design that found no room on the disk left its empty folder, and the next one of that name was "shop-2".
func TestAFileThatDoesNotComeLeavesNoFolderBehind(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	design := filepath.Join(l.project, "design")
	if err := os.MkdirAll(filepath.Join(design, "mine"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"shop/frames/home.html", "mine/deep/home.html"} {
		if _, err := l.m.PutFile(e.Key, l.project, "design", name, stuck{}, false, false); err == nil {
			t.Fatalf("%s was written", name)
		}
	}
	left, _ := os.ReadDir(design)
	if len(left) != 1 || left[0].Name() != "mine" {
		t.Fatalf("in the folder are %v", left)
	}
	if inside, err := os.ReadDir(filepath.Join(design, "mine")); err != nil || len(inside) > 0 {
		t.Fatalf("in the folder that was there are %v, %v", inside, err)
	}
	if _, err := l.call(e.Key, "files.write", `{"folder": "design", "path": "shop/frames/home.html", "text": "x"}`); err != nil {
		t.Fatal(err)
	}
}

func TestAWriteLeavesWhoMayReadAndRunAFile(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("a file has no such mode there")
	}
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	for name, mode := range map[string]fs.FileMode{"private.md": 0o600, "tool.js": 0o755, "new.md": 0} {
		path := filepath.Join(l.project, "design", name)
		if mode != 0 {
			put(t, path, "x")
			if err := os.Chmod(path, mode); err != nil {
				t.Fatal(err)
			}
		} else {
			mode = 0o644
		}
		if _, err := l.call(e.Key, "files.write", `{"folder": "design", "path": "`+name+`", "text": "y"}`); err != nil {
			t.Fatal(err)
		}
		if info, err := os.Stat(path); err != nil || info.Mode().Perm() != mode {
			t.Errorf("%s: %v %v", name, info.Mode(), err)
		}
	}
}

// A live tool's call is for the project the AI works in: its files are served under that project's id,
// and the picked project stays what the panels show.
func TestAToolsCallKeepsThePickedProject(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	other := t.TempDir()
	put(t, filepath.Join(l.project, "design", "a.html"), "picked")
	put(t, filepath.Join(other, "design", "a.html"), "the AI's")
	read := func(project string, tool bool) map[string]any {
		t.Helper()
		answer, err := l.m.Call(Call{Key: e.Key, Project: project, Tool: tool, Method: "files.read", Params: json.RawMessage(`{"folder": "design", "path": "a.html"}`)})
		if err != nil {
			t.Fatal(err)
		}
		return answer.Result.(map[string]any)
	}
	if got := read(l.project, false); got["href"] != "~project/design/a.html" || got["text"] != "picked" {
		t.Fatalf("a panel's read: %v", got)
	}
	got := read(other, true)
	id := projectID(other)
	if got["href"] != "~projects/"+id+"/design/a.html" || got["text"] != "the AI's" {
		t.Fatalf("a tool's read: %v", got)
	}
	for at, want := range map[string]string{"": "picked", id: "the AI's"} {
		f, err := l.m.ProjectFile(e, at, "design/a.html")
		if err != nil {
			t.Fatal(err)
		}
		data, _ := io.ReadAll(f)
		f.Close()
		if string(data) != want {
			t.Fatalf("served %q for %q", data, at)
		}
	}
	if _, err := l.m.ProjectFile(e, "0123456789abcdef", "design/a.html"); err == nil {
		t.Fatal("served a project no call named")
	}
}

func TestAFolderNobodyWroteInYetIsEmptyAndMadeByTheFirstWrite(t *testing.T) {
	changed := make(chan FilesChange, 8)
	l := newLab(t, nil)
	l.m.opts.FilesChanged = func(c FilesChange) { changed <- c }
	e := l.on("filing", filing, "index.html")
	project := t.TempDir()
	call := func(method, params string, readOnly bool) (Answer, *CallError) {
		return l.m.Call(Call{Key: e.Key, Project: project, Method: method, Params: []byte(params), ReadOnly: readOnly})
	}
	a, cerr := call("files.list", `{"folder": "docs/notes", "deep": true}`, false)
	if cerr != nil {
		t.Fatal(cerr)
	}
	if list := resultOf[struct {
		Entries []FileEntry `json:"entries"`
		Missing bool        `json:"missing"`
	}](t, a); !list.Missing || list.Entries == nil || len(list.Entries) != 0 {
		t.Fatalf("listed %+v", list)
	}
	if _, cerr := call("files.watch", `{"folder": "docs/notes"}`, false); cerr != nil {
		t.Fatal(cerr)
	}
	if _, cerr := call("files.read", `{"folder": "docs/notes", "path": "a.md"}`, false); cerr == nil || cerr.Kind != KindUnavailable {
		t.Fatalf("read: %v", cerr)
	}
	// Reading makes nothing, and neither does a write in read-only mode.
	if _, cerr := call("files.write", `{"folder": "docs/notes", "path": "a.md", "text": "x"}`, true); cerr == nil || cerr.Kind != KindPermission {
		t.Fatalf("read-only: %v", cerr)
	}
	if entries, _ := os.ReadDir(project); len(entries) != 0 {
		t.Fatalf("made %v", entries)
	}
	if _, cerr := call("files.write", `{"folder": "docs/notes", "path": "a.md", "text": "x"}`, false); cerr != nil {
		t.Fatal(cerr)
	}
	if data, err := os.ReadFile(filepath.Join(project, "docs", "notes", "a.md")); err != nil || string(data) != "x" {
		t.Fatalf("%q %v", data, err)
	}
	select {
	case c := <-changed:
		if c.Folder != "docs/notes" || len(c.Paths) != 1 || c.Paths[0] != "a.md" {
			t.Fatalf("told %+v", c)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the watch never saw the folder come")
	}
}

func TestAFolderIsNotMadeThroughALinkOutOfTheProject(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("links need rights on Windows")
	}
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	project, outside := t.TempDir(), t.TempDir()
	if err := os.Symlink(outside, filepath.Join(project, "docs")); err != nil {
		t.Fatal(err)
	}
	if _, cerr := l.m.Call(Call{Key: e.Key, Project: project, Method: "files.write", Params: []byte(`{"folder": "docs/notes", "path": "a.md", "text": "x"}`)}); cerr == nil || cerr.Kind != KindPermission {
		t.Fatalf("written through the link: %v", cerr)
	}
	if entries, _ := os.ReadDir(outside); len(entries) != 0 {
		t.Fatalf("made %v outside", entries)
	}
}
