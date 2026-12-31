package extensions

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"
)

// The skills of an extension are folders on disk, one of the person's and one built into the app alike, named as they are
// installed; those of a repository's extension are for that repository.
func TestTheSkillsAnExtensionBringsAreFoldersOnDisk(t *testing.T) {
	config, project := t.TempDir(), t.TempDir()
	files := func(id string) fstest.MapFS {
		return fstest.MapFS{
			id + "/" + ManifestName:            {Data: []byte(`{"forge_dash_extension": 1, "id": "` + id + `", "name": "Probe", "panels": [{"id": "main", "title": "Probe", "page": "index.html"}], "skills": ["skills/how"]}`)},
			id + "/index.html":                 {Data: []byte("<!doctype html>")},
			id + "/skills/how/SKILL.md":        {Data: []byte("---\nname: how\ndescription: x\n---\n" + id)},
			id + "/skills/how/references/a.md": {Data: []byte("# A")},
		}
	}
	if err := copyFS(files("mine"), filepath.Join(config, "extensions")); err != nil {
		t.Fatal(err)
	}
	if err := copyFS(files("theirs"), filepath.Join(project, ProjectFolder)); err != nil {
		t.Fatal(err)
	}
	m, _ := Open(Options{Dir: filepath.Join(config, "extensions"), Consent: filepath.Join(config, "extensions.json"),
		Data: filepath.Join(config, "data"), BuiltIn: files("inside")})
	for key, repo := range map[string]string{
		"user:mine": "", "built-in:inside": "", "project:" + filepath.Join(project, ProjectFolder, "theirs"): project,
	} {
		brought, err := m.Skills(key, project)
		if err != nil || len(brought.Folders) != 1 || brought.Repo != repo {
			t.Errorf("%s: %+v %v", key, brought, err)
			continue
		}
		text, err := os.ReadFile(filepath.Join(brought.Folders[0], "SKILL.md"))
		if filepath.Base(brought.Folders[0]) != "how" || err != nil || string(text[len(text)-len(brought.Extension.ID):]) != brought.Extension.ID {
			t.Errorf("%s: %s holds %q %v", key, brought.Folders[0], text, err)
		}
		if _, err := os.Stat(filepath.Join(brought.Folders[0], "references", "a.md")); err != nil {
			t.Error(err)
		}
	}
	if _, err := m.Skills("user:nobody", ""); !errors.Is(err, ErrNotFound) {
		t.Errorf("one that is not there: %v", err)
	}
}

// What an extension's skill says is no part of its card: a new one turns nothing off, for it reaches the person's agents only
// when they take it (forge skills install --expect).
func TestAnotherSkillTurnsNoExtensionOff(t *testing.T) {
	dir := t.TempDir()
	at := filepath.Join(dir, "extensions", "probe")
	write := func(name, text string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(filepath.Join(at, name)), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(at, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	const plain = `{"forge_dash_extension": 1, "id": "probe", "name": "Probe", "panels": [{"id": "main", "title": "Probe", "page": "index.html"}]`
	write(ManifestName, plain+"}")
	write("index.html", "<!doctype html>")
	m, _ := Open(Options{Dir: filepath.Join(dir, "extensions"), Consent: filepath.Join(dir, "extensions.json")})
	e, _ := m.Find("user:probe", "")
	if _, err := m.Allow(e.Key, "", e.Digest); err != nil {
		t.Fatal(err)
	}
	write("skills/probe/SKILL.md", "---\nname: probe\ndescription: x\n---\n")
	write(ManifestName, plain+`, "skills": ["skills/probe"]}`)
	if e, _ = m.Find("user:probe", ""); !e.On() || !e.FilesChanged {
		t.Fatalf("with a skill it is %s, its files changed: %v", e.State, e.FilesChanged)
	}
}
