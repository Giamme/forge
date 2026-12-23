package extensions

import (
	"bytes"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
	"time"
)

// The app looks at every extension's folder each two seconds and at each call. What the check said is
// kept until the manifest or a file it names changes, and then it is what a first check would say.

func TestAnExtensionIsCheckedAgainOnlyWhenItChanged(t *testing.T) {
	l := newLab(t, nil)
	dir := filepath.Join(l.m.Folder(), "studio")
	writeExtension(t, dir, studio, studioFiles...)
	first := l.one("user:studio", "")
	if first.Manifest == nil || len(first.Problems) > 0 {
		t.Fatalf("problems: %v", first.Problems)
	}
	if again := l.one("user:studio", ""); again.Manifest != first.Manifest {
		t.Fatal("nothing changed, and it was checked again")
	}

	path := func(name string) string { return filepath.Join(dir, filepath.FromSlash(name)) }
	do := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	write := func(name, text string) {
		t.Helper()
		do(os.WriteFile(path(name), []byte(text), 0o644))
	}
	// A time and a size of a file are not its text: an archive gives every version the same time.
	rewrite := func(old, new string) {
		t.Helper()
		info, err := os.Stat(path(ManifestName))
		do(err)
		data, err := os.ReadFile(path(ManifestName))
		do(err)
		if len(old) != len(new) || !bytes.Contains(data, []byte(old)) {
			t.Fatalf("%q cannot stand for %q here", new, old)
		}
		do(os.WriteFile(path(ManifestName), bytes.Replace(data, []byte(old), []byte(new), 1), 0o644))
		do(os.Chtimes(path(ManifestName), time.Time{}, info.ModTime()))
	}
	steps := []struct {
		name string
		do   func()
		says string // in a problem; "" for none
	}{
		{"another name, the same size and time", func() { rewrite(`"name": "Studio"`, `"name": "Studia"`) }, ""},
		{"an action that is not there", func() { rewrite(`"action": "log"`, `"action": "lag"`) }, `no action "lag"`},
		{"the action again", func() { rewrite(`"action": "lag"`, `"action": "log"`) }, ""},
		{"a page goes", func() { do(os.Remove(path("index.html"))) }, `"index.html" is not in the folder`},
		{"a folder in its place", func() { do(os.Mkdir(path("index.html"), 0o755)) }, "is a folder, not a file"},
		{"the page again", func() { do(os.Remove(path("index.html"))); write("index.html", "x") }, ""},
		{"long instructions", func() { write("agents/designer.md", strings.Repeat("x", MaxAgentFile+1)) }, "the instructions are over 64 KB"},
		{"short ones again", func() { write("agents/designer.md", "x") }, ""},
		{"a skill without its file", func() { do(os.Remove(path("skills/design/SKILL.md"))) }, "has no SKILL.md"},
		{"the skill again", func() { write("skills/design/SKILL.md", "x") }, ""},
		{"a model's file goes", func() { do(os.Remove(path("config.json"))) }, "is not in the folder"},
		{"and comes back", func() { write("config.json", "x") }, ""},
		{"a manifest that is not JSON", func() { write(ManifestName, "{") }, "it is not JSON"},
		{"no manifest", func() { do(os.Remove(path(ManifestName))) }, "there is no " + ManifestName},
		{"the manifest again", func() { write(ManifestName, studio) }, ""},
	}
	if runtime.GOOS != "windows" { // where a link needs a privilege
		outside := filepath.Join(t.TempDir(), "outside.html")
		do(os.WriteFile(outside, []byte("x"), 0o644))
		steps = append(steps, struct {
			name string
			do   func()
			says string
		}{"a page that leads outside", func() { do(os.Remove(path("index.html"))); do(os.Symlink(outside, path("index.html"))) }, "leads outside the folder"})
	}
	for _, step := range steps {
		step.do()
		got := l.one("user:studio", "")
		manifest, problems := CheckDir(dir)
		if !reflect.DeepEqual(got.Problems, problems) {
			t.Errorf("%s: the list says %v, a first check %v", step.name, got.Problems, problems)
		}
		if step.says == "" {
			if len(problems) > 0 || !reflect.DeepEqual(got.Manifest, manifest) {
				t.Errorf("%s: problems %v, manifest %+v", step.name, problems, got.Manifest)
			}
		} else if len(problems) == 0 || !strings.Contains(problems[0].Problem, step.says) {
			t.Errorf("%s: %v does not say %q", step.name, problems, step.says)
		}
	}
}

func TestAProblemOfTheListStaysOutOfWhatIsKept(t *testing.T) {
	// The list adds its own findings to a check's (another extension with the id, a folder too large).
	// They go when their cause goes.
	l := newLab(t, nil)
	hi := `{"forge_dash_extension": 1, "id": "hi", "name": "Hi", "panels": [{"id": "a", "title": "A", "page": "a.html"}]}`
	writeExtension(t, filepath.Join(l.m.Folder(), "one"), hi, "a.html")
	writeExtension(t, filepath.Join(l.m.Folder(), "two"), hi)
	for range 3 {
		if got := l.one("user:two", ""); len(got.Problems) != 2 {
			t.Fatalf("problems %v", got.Problems)
		}
	}
	if err := os.RemoveAll(filepath.Join(l.m.Folder(), "one")); err != nil {
		t.Fatal(err)
	}
	if got := l.one("user:two", ""); len(got.Problems) != 1 || !strings.Contains(got.Problems[0].Problem, "is not in the folder") {
		t.Fatalf("problems %v", got.Problems)
	}
}
