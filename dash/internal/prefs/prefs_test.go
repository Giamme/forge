package prefs

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestSetsSurviveAReopen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "forge", "dash", "prefs.json")
	s, note := Open(path)
	if note != "" || len(s.All()) != 0 {
		t.Fatalf("a missing file: %q %v", note, s.All())
	}
	if err := s.Set("theme", []byte(` "light" `)); err != nil {
		t.Fatal(err)
	}
	if err := s.Set("layout.home", []byte(`{"grid": [1, 2]}`)); err != nil {
		t.Fatal(err)
	}
	again, _ := Open(path)
	all := again.All()
	if string(all["theme"]) != `"light"` || string(all["layout.home"]) != `{"grid":[1,2]}` {
		t.Fatalf("%s", all)
	}
	if runtime.GOOS != "windows" {
		info, _ := os.Stat(path)
		if info.Mode().Perm() != 0o600 {
			t.Fatalf("mode %v", info.Mode().Perm())
		}
	}
	if err := again.Delete("theme"); err != nil {
		t.Fatal(err)
	}
	if err := again.Delete("theme"); err != nil {
		t.Fatalf("deleting a missing key: %v", err)
	}
	third, _ := Open(path)
	if _, ok := third.All()["theme"]; ok {
		t.Fatal("a deleted setting came back")
	}
}

func TestRefusesBadKeysValuesAndSizes(t *testing.T) {
	s, _ := Open(filepath.Join(t.TempDir(), "prefs.json"))
	for _, key := range []string{"", "Theme", "../x", "a/b", "1abc", strings.Repeat("a", 65)} {
		if err := s.Set(key, []byte(`1`)); !errors.Is(err, ErrKey) {
			t.Fatalf("key %q: %v", key, err)
		}
	}
	if err := s.Set("theme", []byte(`{not json`)); !errors.Is(err, ErrNotJSON) {
		t.Fatalf("bad JSON: %v", err)
	}
	big, _ := json.Marshal(strings.Repeat("x", MaxBytes))
	if err := s.Set("big", big); !errors.Is(err, ErrTooLarge) {
		t.Fatalf("too large: %v", err)
	}
	if len(s.All()) != 0 {
		t.Fatalf("a refused change was kept: %v", s.All())
	}
}

func TestABrokenFileIsMovedAsideNotLost(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "prefs.json")
	os.WriteFile(path, []byte("{broken"), 0o600)
	s, note := Open(path)
	if !strings.Contains(note, "moved to") || len(s.All()) != 0 {
		t.Fatalf("%q %v", note, s.All())
	}
	matches, _ := fs.Glob(os.DirFS(dir), "prefs.json.broken-*")
	if len(matches) != 1 {
		t.Fatalf("moved aside: %v", matches)
	}
	if data, _ := os.ReadFile(filepath.Join(dir, matches[0])); string(data) != "{broken" {
		t.Fatalf("the broken file changed: %q", data)
	}
}

func TestAStringSettingIsReadAsOne(t *testing.T) {
	s, _ := Open(filepath.Join(t.TempDir(), "prefs.json"))
	for key, value := range map[string]string{"harnesses.checks": `"off"`, "layout.home": `{"grid":[1]}`, "count": `3`} {
		if err := s.Set(key, []byte(value)); err != nil {
			t.Fatal(err)
		}
	}
	for key, want := range map[string]string{"harnesses.checks": "off", "layout.home": "", "count": "", "missing": ""} {
		if got := s.String(key); got != want {
			t.Errorf("String(%q) = %q, want %q", key, got, want)
		}
	}
}

func TestABooleanSettingIsReadAsOne(t *testing.T) {
	s, _ := Open(filepath.Join(t.TempDir(), "prefs.json"))
	for key, value := range map[string]string{"notifications.review": `false`, "notifications.task-failed": `true`, "count": `1`} {
		if err := s.Set(key, []byte(value)); err != nil {
			t.Fatal(err)
		}
	}
	for key, want := range map[string][2]bool{"notifications.review": {false, true}, "notifications.task-failed": {true, true},
		"count": {false, false}, "missing": {false, false}} {
		if value, ok := s.Bool(key); value != want[0] || ok != want[1] {
			t.Errorf("Bool(%q) = %v %v, want %v", key, value, ok, want)
		}
	}
}

func TestAFileThatCannotBeReadIsNotWrittenOver(t *testing.T) {
	path := filepath.Join(t.TempDir(), "prefs.json")
	if err := os.Mkdir(path, 0o755); err != nil { // stands for one without permission, which root can read
		t.Fatal(err)
	}
	s, note := Open(path)
	if !strings.Contains(note, "cannot be read") || len(s.All()) != 0 {
		t.Fatalf("%q %v", note, s.All())
	}
	for name, change := range map[string]func() error{
		"a change": func() error { return s.Set("theme", []byte(`"light"`)) }, "a reset": func() error { return s.Delete("theme") }} {
		if err := change(); err == nil || !strings.Contains(err.Error(), "cannot be read") {
			t.Fatalf("%s: %v", name, err)
		}
	}
	if info, err := os.Stat(path); err != nil || !info.IsDir() || len(s.All()) != 0 {
		t.Fatalf("something changed: %v %v %v", info, err, s.All())
	}
	// It can be read again: the change goes into what it holds.
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(`{"density": "compact"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := s.Set("theme", []byte(`"light"`)); err != nil {
		t.Fatal(err)
	}
	if again, _ := Open(path); string(again.All()["density"]) != `"compact"` || string(again.All()["theme"]) != `"light"` {
		t.Fatalf("holds %s", again.All())
	}
}

func TestAnEditByHandAndWhatTheAppDoesNotKnowStay(t *testing.T) {
	path := filepath.Join(t.TempDir(), "prefs.json")
	if err := os.WriteFile(path, []byte(`{"theme": "dark", "My note": ["why", "dark"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	s, note := Open(path)
	if _, ok := s.All()["My note"]; ok || note != "" {
		t.Fatalf("%q %s", note, s.All())
	}
	if err := s.Set("density", []byte(`"compact"`)); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), `"My note": ["why", "dark"]`) {
		t.Fatalf("a name the app does not know is gone: %s", data)
	}
	// Edited while the app runs, and by another copy of the app.
	if err := os.WriteFile(path, []byte(strings.Replace(string(data), `"theme": "dark"`, `"theme": "light"`, 1)), 0o600); err != nil {
		t.Fatal(err)
	}
	other, _ := Open(path)
	if err := other.Set("hour", []byte(`24`)); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete("density"); err != nil {
		t.Fatal(err)
	}
	all := s.All()
	if string(all["theme"]) != `"light"` || string(all["hour"]) != "24" || all["density"] != nil {
		t.Fatalf("holds %s", all)
	}
	// A half-finished edit goes aside, and the settings the app has stay.
	if err := os.WriteFile(path, []byte(`{"theme": `), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := s.Set("density", []byte(`"compact"`)); err != nil {
		t.Fatal(err)
	}
	if again, _ := Open(path); len(again.All()) != 3 || string(again.All()["theme"]) != `"light"` {
		t.Fatalf("holds %s", again.All())
	}
	if aside, _ := fs.Glob(os.DirFS(filepath.Dir(path)), filepath.Base(path)+".broken-*"); len(aside) != 1 {
		t.Fatalf("aside: %v", aside)
	}
}
