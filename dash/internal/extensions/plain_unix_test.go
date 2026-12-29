//go:build unix

package extensions

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"
)

// soon fails the test when do has not answered in a while, instead of waiting for ever with it.
func soon[T any](t *testing.T, what string, do func() T) T {
	t.Helper()
	answer := make(chan T, 1)
	go func() { answer <- do() }()
	select {
	case got := <-answer:
		return got
	case <-time.After(10 * time.Second):
		t.Fatalf("%s: no answer", what)
		panic("unreachable")
	}
}

func pipe(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := syscall.Mkfifo(path, 0o600); err != nil {
		t.Fatal(err)
	}
}

// To open a pipe is to wait for its other end, and to read a terminal's device to wait for what nobody will write. A
// project that somebody cloned can hold a link to such a device; the app looks for the extensions of every project
// that is opened, and all of them wait for that look.
func TestADeviceOrAPipeInAnExtensionsPlaceHoldsNothingUp(t *testing.T) {
	l := newLab(t, nil)
	fine := l.on("plain", plain, "index.html")
	own := filepath.Join(l.project, ProjectFolder)
	for name, place := range map[string]func(manifest string){
		"pipe": func(manifest string) { pipe(t, manifest) },
		"link": func(manifest string) {
			if err := os.MkdirAll(filepath.Dir(manifest), 0o755); err != nil {
				t.Fatal(err)
			}
			target := filepath.Join(t.TempDir(), "device")
			pipe(t, target)
			if err := os.Symlink(target, manifest); err != nil {
				t.Fatal(err)
			}
		},
	} {
		place(filepath.Join(own, name, ManifestName))
		e := soon(t, name, func() Extension { return l.one("project:"+filepath.Join(own, name), l.project) })
		if e.State != StateProblems || len(e.Problems) != 1 || !strings.Contains(e.Problems[0].Problem, "not a plain file") {
			t.Errorf("%s: %+v", name, e)
		}
	}
	if e := soon(t, "the others", func() Extension { return l.one(fine.Key, l.project) }); !e.On() {
		t.Errorf("an extension that is on: %+v", e)
	}
}

func TestAPipeAmongAnExtensionsFilesIsNotRead(t *testing.T) {
	l := newLab(t, nil)
	dir := filepath.Join(l.m.Folder(), "xy")
	writeExtension(t, dir, `{"forge_dash_extension": 1, "id": "xy", "name": "y", "panels": [{"id": "a", "title": "A", "page": "a.html"}]}`)
	pipe(t, filepath.Join(dir, "a.html"))
	e := soon(t, "the check and the hash", func() Extension { return l.one("user:xy", "") })
	if len(e.Problems) != 1 || !strings.Contains(e.Problems[0].Problem, "is not a plain file") {
		t.Errorf("got %+v", e.Problems)
	}
	if err := soon(t, "the page", func() error { _, err := OpenInside(dir, "a.html"); return err }); !errors.Is(err, errNotPlain) {
		t.Errorf("opened: %v", err)
	}
	if err := soon(t, "the folder", func() error { _, err := OpenInside(dir, "."); return err }); !errors.Is(err, errNotPlain) {
		t.Errorf("opened the folder: %v", err)
	}
	file, err := OpenInside(dir, ManifestName)
	if err != nil {
		t.Fatal(err)
	}
	file.Close()
}
