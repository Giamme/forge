package userfile

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestAStateFileThatIsNoGoodGoesAside(t *testing.T) {
	now := time.Date(2026, 12, 23, 4, 5, 6, 0, time.UTC)
	parse := func(data []byte) error {
		if string(data) != "good" {
			return errors.New("no version")
		}
		return nil
	}
	f := open(t, "plans.json")
	if note := f.Load(parse, now); note != "" {
		t.Fatalf("no file: %q", note)
	}
	if err := os.WriteFile(f.Path, []byte("good"), 0o600); err != nil {
		t.Fatal(err)
	}
	if note := f.Load(parse, now); note != "" {
		t.Fatalf("a good one: %q", note)
	}

	put := map[string]func() error{
		"zeros":    func() error { return os.WriteFile(f.Path, make([]byte, 64), 0o600) },
		"empty":    func() error { return os.WriteFile(f.Path, nil, 0o600) },
		"a folder": func() error { return os.Mkdir(f.Path, 0o700) },
	}
	for name, do := range put {
		if err := os.RemoveAll(f.Path); err != nil {
			t.Fatal(err)
		}
		if err := do(); err != nil {
			t.Fatal(err)
		}
		before, _ := fs.Glob(os.DirFS(filepath.Dir(f.Path)), filepath.Base(f.Path)+".broken-*")
		note := f.Load(parse, now)
		after, _ := fs.Glob(os.DirFS(filepath.Dir(f.Path)), filepath.Base(f.Path)+".broken-*")
		if !strings.Contains(note, "it was moved to "+f.Path+".broken-20261223-040506") || len(after) != len(before)+1 {
			t.Errorf("%s: %q, aside %v", name, note, after)
		}
		if err := f.Replace([]byte("good")); err != nil {
			t.Errorf("%s: a new one: %v", name, err)
		}
	}
}

func TestALineTooLongIsPassedOverAndThoseAfterItAreNot(t *testing.T) {
	path := filepath.Join(t.TempDir(), "commands.jsonl")
	text := "one\n" + strings.Repeat("x", maxLine+1) + "\n\ntwo\r\n" + strings.Repeat("y", 200<<10) + "\n" + string(make([]byte, 3*maxLine)) + "\nthree"
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
	var got []string
	if err := EachLine(path, func(line []byte) { got = append(got, string(line)) }); err != nil {
		t.Fatal(err)
	}
	if len(got) != 4 || got[0] != "one" || got[1] != "two" || len(got[2]) != 200<<10 || got[3] != "three" {
		t.Fatalf("%d lines", len(got))
	}
	if err := EachLine(filepath.Join(t.TempDir(), "none"), func([]byte) { t.Error("a line of no file") }); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("no file: %v", err)
	}
}

func TestALineIsAddedWholeAndOnItsOwn(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state", "commands.jsonl")
	add := func(text string) {
		t.Helper()
		size, err := AddLine(path, []byte(text))
		info, _ := os.Stat(path)
		if err != nil || info == nil || info.Size() != size {
			t.Fatalf("%q: %d %v, the file is %v", text, size, err, info)
		}
	}
	add("one")
	if info, _ := os.Stat(path); info.Mode().Perm()&0o077 != 0 && runtime.GOOS != "windows" {
		t.Errorf("the log is the user's alone: %v", info.Mode())
	}
	cut, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := cut.WriteString(`{"cut sho`); err != nil {
		t.Fatal(err)
	}
	cut.Close()
	add("two")
	add("three")
	if data, _ := os.ReadFile(path); string(data) != "one\n{\"cut sho\ntwo\nthree\n" {
		t.Fatalf("%q", data)
	}
	if _, err := AddLine(t.TempDir(), []byte("x")); err == nil {
		t.Fatal("a line was added to a folder")
	}
}
