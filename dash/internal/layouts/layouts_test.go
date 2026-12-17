package layouts

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var now = time.Unix(1_765_900_000, 0)

func layout(id, name string) Layout {
	return Layout{ID: id, Name: name, Panels: 1, Arrangement: json.RawMessage(`{"grid": {"root": {}}, "panels": {"tasks": {}}}`)}
}

func TestSavedLayoutsSurviveARestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "dash", "layouts.json")
	s, note := Open(path)
	if note != "" || len(s.List()) != 0 {
		t.Fatalf("a missing file is no layouts: %q %v", note, s.List())
	}
	saved, err := s.Put(layout("u-review1", "  Review desk "), now)
	if err != nil {
		t.Fatal(err)
	}
	if saved.Name != "Review desk" || saved.Saved != now.Unix() || string(saved.Arrangement) != `{"grid":{"root":{}},"panels":{"tasks":{}}}` {
		t.Fatalf("saved %+v", saved)
	}
	if _, err := s.Put(layout("u-night01", "Night watch"), now); err != nil {
		t.Fatal(err)
	}
	again, note := Open(path)
	if note != "" {
		t.Fatal(note)
	}
	got := again.List()
	if len(got) != 2 || got[0].ID != "u-review1" || got[1].Name != "Night watch" {
		t.Fatalf("after a restart: %+v", got)
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm()&0o077 != 0 && os.PathSeparator == '/' {
		t.Fatalf("the file is the user's alone: %v %v", info.Mode(), err)
	}
	data, _ := os.ReadFile(path)
	if !strings.HasPrefix(string(data), "{\n  \"version\": 1,") {
		t.Fatalf("the file says its version first:\n%s", data)
	}
}

func TestPutReplacesRenamesAndRefuses(t *testing.T) {
	s, _ := Open(filepath.Join(t.TempDir(), "layouts.json"))
	if _, err := s.Put(layout("u-review1", "Review desk"), now); err != nil {
		t.Fatal(err)
	}
	renamed := layout("u-review1", "Review")
	renamed.Arrangement = json.RawMessage(`{"grid": {}}`)
	if _, err := s.Put(renamed, now.Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	if got := s.List(); len(got) != 1 || got[0].Name != "Review" || string(got[0].Arrangement) != `{"grid":{}}` || got[0].Saved != now.Unix()+60 {
		t.Fatalf("replaced: %+v", got)
	}
	cases := []struct {
		layout Layout
		want   error
	}{
		{layout("u-other01", "review"), ErrTaken},
		{layout("review", "Mine"), ErrID},
		{layout("u-other01", ""), ErrName},
		{layout("u-other01", "two\nlines"), ErrName},
		{layout("u-other01", strings.Repeat("x", MaxName+1)), ErrName},
		{Layout{ID: "u-other01", Name: "Mine", Panels: 1, Arrangement: json.RawMessage(`[1]`)}, ErrNotJSON},
		{Layout{ID: "u-other01", Name: "Mine", Panels: 1, Arrangement: json.RawMessage(`{`)}, ErrNotJSON},
	}
	for _, c := range cases {
		if _, err := s.Put(c.layout, now); !errors.Is(err, c.want) {
			t.Errorf("Put(%q, %q) = %v, want %v", c.layout.ID, c.layout.Name, err, c.want)
		}
	}
	if err := s.Delete("u-review1"); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete("u-review1"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("deleting it twice: %v", err)
	}
	if len(s.List()) != 0 {
		t.Fatal("deleted")
	}
}

func TestAtMostMaxLayouts(t *testing.T) {
	s, _ := Open(filepath.Join(t.TempDir(), "layouts.json"))
	for i := 0; i < MaxLayouts; i++ {
		id := "u-" + strings.Repeat("a", 6) + string(rune('a'+i/26)) + string(rune('a'+i%26))
		if _, err := s.Put(layout(id, "Layout "+id), now); err != nil {
			t.Fatal(i, err)
		}
	}
	if _, err := s.Put(layout("u-onemore1", "One more"), now); !errors.Is(err, ErrTooMany) {
		t.Fatalf("the %dth: %v", MaxLayouts+1, err)
	}
}

func TestMigratesTheFirstFormat(t *testing.T) {
	path := filepath.Join(t.TempDir(), "layouts.json")
	// version 0: the list alone, without the panels version; a broken entry is left out
	old := `[{"id": "u-review1", "name": "Review desk", "arrangement": {"grid": {}}, "saved": 100},
	         {"id": "bad", "name": "Broken", "arrangement": {}}]`
	if err := os.WriteFile(path, []byte(old), 0o600); err != nil {
		t.Fatal(err)
	}
	s, note := Open(path)
	if note != "" {
		t.Fatal(note)
	}
	got := s.List()
	if len(got) != 1 || got[0].Panels != 1 || got[0].Saved != 100 {
		t.Fatalf("migrated: %+v", got)
	}
	if _, err := s.Put(layout("u-night01", "Night watch"), now); err != nil {
		t.Fatal(err)
	}
	var written file
	data, _ := os.ReadFile(path)
	if err := json.Unmarshal(data, &written); err != nil || written.Version != Version || len(written.Layouts) != 2 || written.Layouts[0].Panels != 1 {
		t.Fatalf("written back in the current format: %s", data)
	}
}

func TestLeavesALaterFormatAsItIs(t *testing.T) {
	path := filepath.Join(t.TempDir(), "layouts.json")
	later := `{"version": 9, "layouts": [{"id": "u-review1", "name": "Review desk", "panels": 3, "arrangement": {"grid": {}}, "saved": 100}], "more": true}`
	if err := os.WriteFile(path, []byte(later), 0o600); err != nil {
		t.Fatal(err)
	}
	s, note := Open(path)
	if note != ErrNewer.Error() || !s.ReadOnly() || len(s.List()) != 1 {
		t.Fatalf("read: %q %v", note, s.List())
	}
	if _, err := s.Put(layout("u-night01", "Night watch"), now); !errors.Is(err, ErrNewer) {
		t.Fatalf("put: %v", err)
	}
	if err := s.Delete("u-review1"); !errors.Is(err, ErrNewer) {
		t.Fatalf("delete: %v", err)
	}
	if data, _ := os.ReadFile(path); string(data) != later {
		t.Fatalf("the file changed:\n%s", data)
	}
}

func TestMovesABrokenFileAside(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "layouts.json")
	if err := os.WriteFile(path, []byte("{not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	s, note := Open(path)
	if !strings.Contains(note, "was moved to") || len(s.List()) != 0 {
		t.Fatalf("%q %v", note, s.List())
	}
	aside, _ := filepath.Glob(filepath.Join(dir, "layouts.json.broken-*"))
	if len(aside) != 1 {
		t.Fatalf("moved aside: %v", aside)
	}
	if _, err := s.Put(layout("u-review1", "Review desk"), now); err != nil {
		t.Fatal(err)
	}
}
