package extensions

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const keeping = `{"forge_dash_extension": 1, "id": "keeping", "name": "Keeping",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "capabilities": ["own-files", "large-files"]}`

func TestAnExtensionKeepsFilesOfItsOwnWithNoProject(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("keeping", keeping, "index.html")
	project := l.project
	l.project = "" // no project is picked

	// Nothing yet: an empty folder that says so.
	a, err := l.call(e.Key, "files.list", `{"folder": "~own", "deep": true}`)
	if got := resultOf[struct {
		Entries []FileEntry `json:"entries"`
		Missing bool        `json:"missing"`
	}](t, a); err != nil || len(got.Entries) != 0 || !got.Missing {
		t.Fatalf("before the first write: %+v %v", got, err)
	}
	if _, err := l.call(e.Key, "files.write", `{"folder": "~own", "path": "made/list.json", "text": "[1]"}`); err != nil {
		t.Fatal(err)
	}
	if _, err := l.m.PutFile(e.Key, "", Own, "made/one.png", strings.NewReader(strings.Repeat("p", FileMax+10)), false, false); err != nil {
		t.Fatal(err)
	}
	a, err = l.call(e.Key, "files.list", `{"folder": "~own", "deep": true}`)
	if err != nil {
		t.Fatal(err)
	}
	listed := resultOf[struct {
		Entries []FileEntry `json:"entries"`
	}](t, a).Entries
	if len(listed) != 3 || listed[1].Path != "made/list.json" || listed[1].Href != "~own/made/list.json" || listed[2].Size != FileMax+10 {
		t.Fatalf("listed %+v", listed)
	}
	a, err = l.call(e.Key, "files.read", `{"folder": "~own", "path": "made/list.json"}`)
	if got := resultOf[map[string]any](t, a); err != nil || got["text"] != "[1]" || got["href"] != "~own/made/list.json" {
		t.Fatalf("read %+v %v", got, err)
	}
	// A frame loads it at that address, and a tool's call does too, whatever project it is for.
	if file, err := l.m.OwnFile(e, "made/one.png"); err != nil {
		t.Fatal(err)
	} else {
		file.Close()
	}
	for _, bad := range []string{"", "made", "../store.json", "made/../../store.json", ".hidden", "made/none.png"} {
		if file, err := l.m.OwnFile(e, bad); err == nil {
			if info, _ := file.Stat(); info.Mode().IsRegular() {
				t.Errorf("%q is served", bad)
			}
			file.Close()
		}
	}
	// By the same rules as a project's folder.
	for _, bad := range []string{`{"folder": "~own", "path": "../store.json", "text": "x"}`, `{"folder": "~own", "path": ".x.json", "text": "x"}`, `{"folder": "~own", "path": "run.sh", "text": "x"}`} {
		if _, err := l.call(e.Key, "files.write", bad); err == nil {
			t.Errorf("%s was written", bad)
		}
	}
	// Taken out and put back.
	a, err = l.call(e.Key, "files.remove", `{"folder": "~own", "path": "made/one.png"}`)
	if err != nil {
		t.Fatal(err)
	}
	trash := resultOf[map[string]any](t, a)["trash"].(string)
	if _, err := l.m.OwnFile(e, "made/one.png"); err == nil {
		t.Fatal("it is still there")
	}
	if _, err := l.call(e.Key, "files.restore", `{"folder": "~own", "path": "made/one.png", "trash": "`+trash+`"}`); err != nil {
		t.Fatal(err)
	}
	// What only passed through is deleted, and takes no room in the trash; a project's file always goes there.
	trashed := func() int {
		entries, _ := os.ReadDir(filepath.Join(l.m.dataDir(e), trashFolder))
		return len(entries)
	}
	before := trashed()
	a, err = l.call(e.Key, "files.remove", `{"folder": "~own", "path": "made/one.png", "gone": true}`)
	if got := resultOf[map[string]any](t, a); err != nil || got["trash"] != nil || got["size"] != float64(FileMax+10) || trashed() != before {
		t.Fatalf("deleted for good: %+v %v, %d in the trash, before %d", got, err, trashed(), before)
	}
	if _, err := l.m.OwnFile(e, "made/one.png"); err == nil {
		t.Fatal("it is still there")
	}
	// None of it is in a project, and read-only mode changes nothing.
	if entries, _ := os.ReadDir(project); len(entries) != 0 {
		t.Fatalf("the project has %v", entries)
	}
	if _, err := l.m.PutFile(e.Key, "", Own, "made/two.png", strings.NewReader("p"), true, false); err == nil || err.Kind != KindPermission {
		t.Fatalf("read-only: %v", err)
	}
}

func TestOnlyWhoAsksKeepsFilesOfItsOwn(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	for method, call := range map[string]string{"files.list": `{"folder": "~own"}`, "files.write": `{"folder": "~own", "path": "a.json", "text": "1"}`, "files.watch": `{"folder": "~own"}`} {
		if _, err := l.call(e.Key, method, call); err == nil || err.Kind != KindPermission {
			t.Errorf("%s: %v", method, err)
		}
	}
	if _, err := l.m.PutFile(e.Key, l.project, Own, "a.png", strings.NewReader("p"), false, false); err == nil || err.Kind != KindPermission {
		t.Errorf("files.put: %v", err)
	}
	if file, err := l.m.OwnFile(e, "a.json"); err == nil {
		file.Close()
		t.Error("one is served")
	}
	problems := l.one(e.Key, "").Runtime
	if len(problems) == 0 || problems[0].Field != "/capabilities" {
		t.Errorf("the problem names no field: %+v", problems)
	}
	// And with it, a folder of the project still has to be asked for.
	e = l.on("keeping", keeping, "index.html")
	if _, err := l.call(e.Key, "files.write", `{"folder": "design", "path": "a.json", "text": "1"}`); err == nil || err.Kind != KindPermission {
		t.Errorf("a folder it does not list: %v", err)
	}
	e = l.on("filing", filing, "index.html")
	if _, err := l.call(e.Key, "files.write", `{"folder": "design", "path": "a.json", "text": "1"}`); err != nil {
		t.Fatal(err)
	}
	if _, err := l.call(e.Key, "files.remove", `{"folder": "design", "path": "a.json", "gone": true}`); err == nil || err.Kind != KindInvalid {
		t.Errorf("a project's file deleted for good: %v", err)
	}
}

func TestOwnFilesHaveRoomForSoMuch(t *testing.T) {
	l := newLab(t, nil)
	l.m.ownMost = 100
	e := l.on("keeping", keeping, "index.html")
	send := func(name string, size int) *CallError {
		_, err := l.m.PutFile(e.Key, "", Own, name, strings.NewReader(strings.Repeat("p", size)), false, false)
		return err
	}
	if err := send("a.png", 60); err != nil {
		t.Fatal(err)
	}
	if err := send("b.png", 41); err == nil || err.Kind != KindTooLarge || !strings.Contains(err.Message, "own files take") {
		t.Fatalf("past the limit: %v", err)
	}
	if _, err := l.call(e.Key, "files.write", `{"folder": "~own", "path": "b.json", "text": "`+strings.Repeat("7", 41)+`"}`); err == nil || err.Kind != KindTooLarge {
		t.Fatalf("past the limit, as text: %v", err)
	}
	// What a write replaces makes room for it.
	if err := send("a.png", 100); err != nil {
		t.Fatal(err)
	}
	if got := l.m.OwnFiles(); len(got) != 1 || got[0].Files != 1 || got[0].Bytes != 100 {
		t.Fatalf("it keeps %+v", got)
	}
}

func TestFramesAreToldOfTheirOwnFiles(t *testing.T) {
	l := newLab(t, nil)
	var told []FilesChange
	l.m.opts.FilesChanged = func(c FilesChange) { told = append(told, c) }
	e := l.on("keeping", keeping, "index.html")
	write := func(name string) {
		t.Helper()
		if _, err := l.call(e.Key, "files.write", `{"folder": "~own", "path": "`+name+`", "text": "1"}`); err != nil {
			t.Fatal(err)
		}
	}
	write("a.json")
	if len(told) != 0 {
		t.Fatalf("told with nobody watching: %+v", told)
	}
	if _, err := l.call(e.Key, "files.watch", `{"folder": "~own"}`); err != nil {
		t.Fatal(err)
	}
	write("b.json")
	if _, err := l.call(e.Key, "files.move", `{"folder": "~own", "path": "b.json", "to": "c/d.json"}`); err != nil {
		t.Fatal(err)
	}
	if _, err := l.m.PutFile(e.Key, l.project, Own, "e.png", strings.NewReader("p"), false, true); err != nil {
		t.Fatal(err)
	}
	if err := l.m.RemoveOwnFiles("keeping"); err != nil {
		t.Fatal(err)
	}
	var paths []string
	for _, c := range told {
		if c.Key != e.Key || c.Project != "" || c.Folder != Own {
			t.Errorf("told %+v", c)
		}
		paths = append(paths, strings.Join(c.Paths, " "))
	}
	if got := strings.Join(paths, ","); got != "b.json,b.json c/d.json,e.png," {
		t.Fatalf("told of %q", got)
	}
}

func TestWhatARemovedExtensionKeptCanStillBeDeleted(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("keeping", keeping, "index.html")
	if _, err := l.call(e.Key, "files.write", `{"folder": "~own", "path": "a.json", "text": "12345"}`); err != nil {
		t.Fatal(err)
	}
	put(t, filepath.Join(l.m.opts.Data, "Not An Id", ownFolder, "a.json"), "1")
	if got := l.m.OwnFiles(); len(got) != 1 || got[0] != (OwnFiles{ID: "keeping", Extension: e.Key, Name: "Keeping", Files: 1, Bytes: 5}) {
		t.Fatalf("kept %+v", got)
	}
	if err := l.m.Remove(e.Key); err != nil {
		t.Fatal(err)
	}
	if got := l.m.OwnFiles(); len(got) != 1 || got[0] != (OwnFiles{ID: "keeping", Files: 1, Bytes: 5}) {
		t.Fatalf("kept after it was removed: %+v", got)
	}
	for _, bad := range []string{"", "..", "../keeping", "Not An Id", "nobody"} {
		if err := l.m.RemoveOwnFiles(bad); err == nil {
			t.Errorf("%q was deleted", bad)
		}
	}
	if err := l.m.RemoveOwnFiles("keeping"); err != nil {
		t.Fatal(err)
	}
	if got := l.m.OwnFiles(); len(got) != 0 {
		t.Fatalf("still there: %+v", got)
	}
}

// The store's 5 MB are the store's: what an extension took out of a project waits in its trash, and more than 5 MB
// of that once left it no room to store a value.
func TestTheTrashAndOwnFilesTakeNoRoomInTheStore(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("keeping", strings.Replace(keeping, `"capabilities"`, `"permissions": {"folders": ["design"]}, "capabilities"`, 1), "index.html")
	six := strings.Repeat("p", 6<<20)
	for _, folder := range []string{"design", Own} {
		if _, err := l.m.PutFile(e.Key, l.project, folder, "six.png", strings.NewReader(six), false, false); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := l.call(e.Key, "files.remove", `{"folder": "design", "path": "six.png"}`); err != nil {
		t.Fatal(err)
	}
	if _, err := l.call(e.Key, "store.set", `{"key": "a", "value": 1}`); err != nil {
		t.Fatalf("the store has room: %v", err)
	}
	for i := range 6 {
		_, err := l.call(e.Key, "store.set", `{"key": "big`+string(rune('a'+i))+`", "scope": "project", "value": "`+strings.Repeat("v", 900<<10)+`"}`)
		if full := i == 5; (err != nil) != full {
			t.Fatalf("value %d: %v", i, err)
		}
	}
}
