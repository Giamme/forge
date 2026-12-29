package opened

import (
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func store(t *testing.T) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "forge", "dash", "projects.json")
	s := New(path)
	at := time.Unix(1700000000, 0)
	s.now = func() time.Time { at = at.Add(time.Second); return at }
	return s, path
}

func text(t *testing.T, path string) string {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return strings.Join(strings.Fields(string(data)), "")
}

func TestAFolderIsKeptOnceWithWhenItWasOpenedLast(t *testing.T) {
	s, path := store(t)
	for _, root := range []string{"/code/shop", "/code/app", "/code/shop"} {
		if err := s.Add(root); err != nil {
			t.Fatal(err)
		}
	}
	if got, want := text(t, path), `{"folders":[{"root":"/code/app","opened":1700000002},{"root":"/code/shop","opened":1700000003}]}`; got != want {
		t.Fatalf("got %s, want %s", got, want)
	}
	for _, root := range []string{"/code/app", "/code/never", "/code/shop"} {
		if err := s.Remove(root); err != nil {
			t.Fatal(err)
		}
	}
	if got := text(t, path); got != `{"folders":[]}` {
		t.Fatalf("got %s", got)
	}
}

func TestAChangeBeginsWithWhatIsInTheFileThen(t *testing.T) {
	s, path := store(t)
	if err := s.Add("/code/shop"); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(`{"folders": [{"root": "/by/hand", "opened": 5}]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := s.Add("/code/app"); err != nil {
		t.Fatal(err)
	}
	if got := text(t, path); !strings.Contains(got, "/by/hand") || strings.Contains(got, "/code/shop") {
		t.Fatalf("got %s", got)
	}
}

func TestAFileThatIsNoListIsMovedAsideAndOneThatCannotBeReadStays(t *testing.T) {
	s, path := store(t)
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := s.Add("/code/shop"); err != nil {
		t.Fatal(err)
	}
	if aside, _ := fs.Glob(os.DirFS(filepath.Dir(path)), filepath.Base(path)+".broken-*"); len(aside) != 1 {
		t.Fatalf("moved aside: %v", aside)
	}
	if err := os.WriteFile(path, make([]byte, MaxBytes+1), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := s.Add("/code/app"); err == nil || !strings.Contains(err.Error(), "nothing is saved") {
		t.Fatalf("a file that is too large was written over: %v", err)
	}
}
