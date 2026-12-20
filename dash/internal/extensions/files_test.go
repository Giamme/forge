package extensions

import (
	"encoding/base64"
	"encoding/json"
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
	// A folder the project does not have yet says so.
	if _, err := l.call(e.Key, "files.list", `{"folder": "docs/notes"}`); err == nil || err.Kind != KindUnavailable {
		t.Fatalf("a missing folder: %v", err)
	}
	// No project picked: nothing.
	if _, err := l.m.Call(Call{Key: e.Key, Method: "files.list", Params: json.RawMessage(`{"folder": "design"}`)}); err == nil {
		t.Fatal("listed with no project")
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
	f, err := l.m.ProjectFile(e, "design/frames/home.html")
	if err != nil {
		t.Fatal(err)
	}
	f.Close()
	for _, bad := range []string{"design/../outside.txt", "src/a.txt", "design", "docs/notes/x.md"} {
		if f, err := l.m.ProjectFile(e, bad); err == nil {
			f.Close()
			t.Errorf("served %s", bad)
		}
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
