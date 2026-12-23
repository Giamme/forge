package userfile

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func open(t *testing.T, parts ...string) *File {
	t.Helper()
	return &File{Path: filepath.Join(append([]string{t.TempDir()}, parts...)...), Name: "the settings file", Most: 1 << 10}
}

func put(t *testing.T, path, text string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func text(t *testing.T, path string) string {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestAMissingFileIsNoneAndAnEmptyOneIsEmpty(t *testing.T) {
	f := open(t, "forge", "dash", "prefs.json")
	if data, err := f.Read(); data != nil || err != nil {
		t.Fatalf("a missing file: %q %v", data, err)
	}
	if err := f.Replace([]byte("{}")); err != nil { // makes its folders
		t.Fatal(err)
	}
	put(t, f.Path, "")
	if data, err := f.Read(); data == nil || len(data) != 0 || err != nil {
		t.Fatalf("an empty file: %v %v", data, err)
	}
}

func TestWhatCannotBeReadIsSaid(t *testing.T) {
	folder := open(t, "prefs.json")
	if err := os.Mkdir(folder.Path, 0o755); err != nil {
		t.Fatal(err)
	}
	large := open(t, "prefs.json")
	put(t, large.Path, strings.Repeat("x", 1<<10+1))
	cases := map[string]*File{"it is a folder": folder, "it is over 1 KB": large}
	if runtime.GOOS != "windows" && os.Geteuid() != 0 {
		closed := open(t, "prefs.json")
		put(t, closed.Path, "{}")
		if err := os.Chmod(closed.Path, 0); err != nil {
			t.Fatal(err)
		}
		cases["permission denied"] = closed
	}
	for says, f := range cases {
		data, err := f.Read()
		var unread *UnreadError
		if data != nil || !errors.As(err, &unread) {
			t.Fatalf("%s: read as %q, %v", says, data, err)
		}
		if want := "the settings file (" + f.Path + ") cannot be read: " + says + "; nothing is saved"; !strings.HasPrefix(err.Error(), want) {
			t.Errorf("%q does not start with %q", err, want)
		}
	}
}

func TestAByteOrderMarkIsNotPartOfTheText(t *testing.T) {
	f := open(t, "prefs.json")
	put(t, f.Path, "\xef\xbb\xbf{\"theme\": \"dark\"}")
	if data, err := f.Read(); string(data) != `{"theme": "dark"}` || err != nil {
		t.Fatalf("%q %v", data, err)
	}
}

func TestAFileIsReplacedWhole(t *testing.T) {
	f := open(t, "prefs.json")
	put(t, f.Path, "old")
	if err := f.Replace([]byte("new")); err != nil {
		t.Fatal(err)
	}
	if got := text(t, f.Path); got != "new" {
		t.Fatalf("holds %q", got)
	}
	if info, _ := os.Stat(f.Path); runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Fatalf("mode %v", info.Mode())
	}
	if entries, _ := os.ReadDir(filepath.Dir(f.Path)); len(entries) != 1 {
		t.Fatalf("left behind: %v", entries)
	}
}

func TestItKnowsWhenAnotherWroteTheFile(t *testing.T) {
	f := open(t, "prefs.json")
	is := func(want bool, when string) {
		t.Helper()
		if f.Changed() != want {
			t.Errorf("%s: changed is %v", when, !want)
		}
	}
	read := func() {
		t.Helper()
		if _, err := f.Read(); err != nil {
			t.Fatal(err)
		}
	}
	read()
	is(false, "no file, as before")
	put(t, f.Path, "one")
	is(true, "a file came")
	read()
	is(false, "read")
	if err := f.Replace([]byte("two")); err != nil {
		t.Fatal(err)
	}
	is(false, "written here")
	put(t, f.Path, "three")
	is(true, "edited")
	read()
	info, err := os.Stat(f.Path)
	if err != nil {
		t.Fatal(err)
	}
	other := f.Path + ".new" // the way editors save: another file with the name, here with its size and time too
	put(t, other, "3hree")
	if err := os.Chtimes(other, time.Time{}, info.ModTime()); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(other, info.Mode()); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(other, f.Path); err != nil {
		t.Fatal(err)
	}
	is(true, "another file in its place")
	read()
	if err := os.Remove(f.Path); err != nil {
		t.Fatal(err)
	}
	is(true, "gone")
}

func TestABrokenFileGoesAsideAndNoneIsLost(t *testing.T) {
	f := open(t, "prefs.json")
	now := time.Date(2026, 12, 23, 4, 5, 6, 0, time.UTC)
	for i, want := range []string{f.Path + ".broken-20261223-040506", f.Path + ".broken-20261223-040506-2"} {
		put(t, f.Path, "{broken")
		if aside, err := f.Aside(now); aside != want || err != nil {
			t.Fatalf("time %d: %q %v", i, aside, err)
		}
		if got := text(t, want); got != "{broken" {
			t.Fatalf("time %d: holds %q", i, got)
		}
	}
}

func link(t *testing.T, to, at string) {
	t.Helper()
	if err := os.Symlink(to, at); err != nil {
		if runtime.GOOS == "windows" {
			t.Skip("symbolic links need a privilege on Windows")
		}
		t.Fatal(err)
	}
}

// A settings file is often a link into a folder of dotfiles that is kept in git.
func TestALinkedFileStaysLinked(t *testing.T) {
	home, err := filepath.EvalSymlinks(t.TempDir()) // the temp folder has another name of its own on macOS and Windows
	if err != nil {
		t.Fatal(err)
	}
	config, dotfiles := filepath.Join(home, ".config"), filepath.Join(home, "dotfiles")
	for _, dir := range []string{filepath.Join(dotfiles, "config", "dash"), config} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	link(t, filepath.Join(dotfiles, "config", "dash"), filepath.Join(config, "dash")) // the folder is a link too
	link(t, "../../prefs.json", filepath.Join(dotfiles, "config", "dash", "prefs.json"))
	f := &File{Path: filepath.Join(config, "dash", "prefs.json"), Name: "the settings file", Most: 1 << 10}
	target := filepath.Join(dotfiles, "prefs.json")
	still := func() {
		t.Helper()
		if info, err := os.Lstat(f.Path); err != nil || info.Mode()&os.ModeSymlink == 0 {
			t.Fatalf("it is no link any more: %v %v", info, err)
		}
	}

	// The link was made first, and what it leads to is not there yet.
	if data, err := f.Read(); data != nil || err != nil {
		t.Fatalf("%q %v", data, err)
	}
	for _, want := range []string{"one", "two"} {
		if err := f.Replace([]byte(want)); err != nil {
			t.Fatal(err)
		}
		still()
		if got := text(t, target); got != want {
			t.Fatalf("the file it leads to holds %q, not %q", got, want)
		}
	}
	if aside, err := f.Aside(time.Now()); err != nil || filepath.Dir(aside) != dotfiles {
		t.Fatalf("aside %q %v", aside, err)
	}
	still()
}

func TestAWriteThatFailsSaysWhyAndTouchesNothing(t *testing.T) {
	f := open(t, "prefs.json")
	link(t, filepath.Join(filepath.Dir(f.Path), "away", "prefs.json"), f.Path) // the share it is on is not there
	err := f.Replace([]byte("new"))
	if err == nil || !errors.Is(err, os.ErrNotExist) || !strings.HasPrefix(err.Error(), "the settings file ("+f.Path+") cannot be written: ") {
		t.Fatalf("%v", err)
	}
	if strings.Contains(err.Error(), ".tmp") {
		t.Errorf("it names a file nobody knows: %v", err)
	}
	circle := open(t, "prefs.json")
	link(t, circle.Path, circle.Path)
	if err := circle.Replace([]byte("new")); err == nil || !strings.Contains(err.Error(), "circle") {
		t.Fatalf("%v", err)
	}
	if _, err := circle.Read(); err == nil {
		t.Fatal("a link to itself was read")
	}
}
