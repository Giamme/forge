package extensions

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"
)

func TestADraftStartsWithTheSkillAndIsLoadedUntilRemoved(t *testing.T) {
	config := t.TempDir()
	prefs := filepath.Join(config, "prefs.json")
	skill := fstest.MapFS{"SKILL.md": {Data: []byte("# skill")}, "examples/a/main.js": {Data: []byte("forge.runs.list()")}}
	opts := Options{Dir: Dir(prefs), Consent: ConsentPath(prefs), Drafts: DraftsDir(prefs), Skill: skill}
	m, _ := Open(opts)

	e, err := m.NewDraft("CI board", "")
	if err != nil {
		t.Fatal(err)
	}
	want := filepath.Join(DraftsDir(prefs), "ci-board")
	if e.Dir != want || e.Source != SourceDev || !e.Draft || e.State != StateConsent || len(e.Problems) > 0 {
		t.Fatalf("the draft: %+v", e)
	}
	if data, err := os.ReadFile(filepath.Join(want, SkillFolder, "SKILL.md")); err != nil || string(data) != "# skill" {
		t.Fatalf("the skill: %q %v", data, err)
	}
	// The skill's own pages are not the extension's: no warning comes from them.
	if warnings := Warnings(os.DirFS(want), e.Manifest); len(warnings) > 0 {
		t.Fatalf("warnings: %+v", warnings)
	}
	second, err := m.NewDraft("CI board", "")
	if err != nil || second.Dir != want+"-2" {
		t.Fatalf("a second draft of the name: %+v %v", second, err)
	}
	if app, err := m.NewDraft("Notes", "app"); err != nil || app.Manifest == nil || app.Manifest.App == nil {
		t.Fatalf("a draft of an app: %+v %v", app, err)
	}
	if _, err := m.NewDraft("!", ""); err == nil {
		t.Fatal("a name with no id started a draft")
	}

	// A new start of the app loads the drafts again.
	again, _ := Open(opts)
	if found, ok := again.Find(devKey(want), ""); !ok || found.State != StateConsent {
		t.Fatalf("after a restart: %v %+v", ok, found)
	}
	// Removed, a draft's folder goes; a dev folder elsewhere is never deleted.
	if err := again.Remove(devKey(want)); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(want); !os.IsNotExist(err) {
		t.Fatalf("the draft's folder stayed: %v", err)
	}
	if _, ok := again.Find(devKey(want), ""); ok {
		t.Fatal("the removed draft is still listed")
	}
	elsewhere := t.TempDir()
	_ = os.WriteFile(filepath.Join(elsewhere, ManifestName), []byte(`{"forge_dash_extension": 1, "id": "else", "name": "Else"}`), 0o644)
	if _, err := again.AddDev(elsewhere); err != nil {
		t.Fatal(err)
	}
	if err := again.Remove(devKey(elsewhere)); !errors.Is(err, ErrNotRemoved) {
		t.Fatalf("removed a dev folder outside the drafts: %v", err)
	}

	none, _ := Open(Options{Dir: Dir(prefs), Consent: ConsentPath(prefs)})
	if _, err := none.NewDraft("x board", ""); !errors.Is(err, ErrNoDrafts) {
		t.Fatalf("no drafts folder: %v", err)
	}
}
