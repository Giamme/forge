package app

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/extensions"
)

// skillLab is an app after an update of forge: an extension that is built in was allowed before it, and one of the person's too.
// A script stands in for forge: its dry run says that the copies are what holder says, and an update leaves a mark.
type skillLab struct {
	m      *extensions.Manager
	keeper skillKeeper
	log    *command.Log
	told   []string
	locked bool
}

func newSkillLab(t *testing.T, holder string) *skillLab {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("a shell script stands in for forge")
	}
	files := func(id, text string) fstest.MapFS {
		return fstest.MapFS{
			id + "/" + extensions.ManifestName: {Data: []byte(`{"forge_dash_extension": 1, "id": "` + id + `", "name": "Draw", "panels": [{"id": "main", "title": "Main", "page": "index.html"}], "skills": ["skills/forge-draw"]}`)},
			id + "/index.html":                 {Data: []byte("<!doctype html>")},
			id + "/skills/forge-draw/SKILL.md": {Data: []byte(text)},
		}
	}
	config := t.TempDir()
	mine := filepath.Join(config, "extensions", "mine")
	for name, file := range files("mine", "before") {
		at := filepath.Join(filepath.Dir(mine), filepath.FromSlash(name))
		if err := errors.Join(os.MkdirAll(filepath.Dir(at), 0o755), os.WriteFile(at, file.Data, 0o644)); err != nil {
			t.Fatal(err)
		}
	}
	open := func(text string) *extensions.Manager {
		m, _ := extensions.Open(extensions.Options{Dir: filepath.Dir(mine), Consent: filepath.Join(config, "extensions.json"),
			Data: filepath.Join(config, "data"), BuiltIn: files("draw", text)})
		return m
	}
	before := open("before")
	for _, key := range []string{"built-in:draw", "user:mine"} {
		e, _ := before.Find(key, "")
		if _, err := before.Allow(key, "", e.Digest); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(mine, "skills", "forge-draw", "SKILL.md"), []byte("after"), 0o644); err != nil {
		t.Fatal(err)
	}
	script := filepath.Join(t.TempDir(), "forge")
	body := `#!/bin/sh
case "$*" in
  "skills install --extension draw --from "*"/skills/forge-draw --dry-run --json")
    echo '{"targets": [{"folder": "/h/.claude/skills/forge-draw", "holder": "` + holder + `"}], "copies": []}' ;;
  "skills update --extension draw --from "*) echo '{"done": ["/h/.claude/skills/forge-draw"], "skipped": []}' ;;
  *) echo "forge skills: $*" >&2; exit 1 ;;
esac
`
	if err := os.WriteFile(script, []byte(body), 0o755); err != nil {
		t.Fatal(err)
	}
	l := &skillLab{m: open("after"), log: command.OpenLog("")}
	runner := command.New(command.Options{Program: []string{script}, Shown: "forge", Env: os.Environ(), Dir: t.TempDir(), Log: l.log,
		Extensions: extensionActs{l.m}, Locked: func() bool { return l.locked }})
	t.Cleanup(runner.Close)
	l.keeper = skillKeeper{m: l.m, skills: ForgeSkills{forgeReader{program: []string{script}, env: os.Environ()}}, runner: runner,
		readOnly: func() bool { return l.locked }, logger: log.New(io.Discard, "", 0), every: 5 * time.Millisecond,
		tell: func(id, name, key, title, meta string) { l.told = append(l.told, id+": "+meta) }}
	return l
}

// An update of forge brings another skill for a built-in extension: the copy that nobody changed follows, through a command that
// the log keeps, and the bell says so. The skill of an extension from elsewhere waits for the person.
func TestTheSkillOfABuiltInExtensionComesAlongWithForge(t *testing.T) {
	l := newSkillLab(t, "stale")
	l.keeper.follow(context.Background())
	entries := l.log.Recent()
	if len(entries) != 1 || entries[0].Kind != "skills.update" || entries[0].Extension != "draw" || entries[0].State != command.Done ||
		!strings.HasPrefix(entries[0].Line, "forge skills update --extension draw --from ") {
		t.Fatalf("the log has %+v", entries)
	}
	if len(l.told) != 1 || l.told[0] != "draw: /h/.claude/skills/forge-draw" {
		t.Errorf("told %q", l.told)
	}
}

func TestASkillThatIsNotStaleIsLeftAlone(t *testing.T) {
	for _, holder := range []string{"none", "current", "changed", "hand", "other"} {
		l := newSkillLab(t, holder)
		l.keeper.follow(context.Background())
		if entries := l.log.Recent(); len(entries) != 0 || len(l.told) != 0 {
			t.Errorf("%s: ran %+v, told %q", holder, entries, l.told)
		}
	}
}

func TestAReadOnlyAppBringsNoSkillAlong(t *testing.T) {
	l := newSkillLab(t, "stale")
	l.locked = true
	l.keeper.follow(context.Background())
	if entries := l.log.Recent(); len(entries) != 0 || len(l.told) != 0 {
		t.Errorf("ran %+v, told %q", entries, l.told)
	}
}

func TestThePageReadsWhereASkillWouldGo(t *testing.T) {
	l := newSkillLab(t, "none")
	brought, err := l.m.Skills("built-in:draw", "")
	if err != nil {
		t.Fatal(err)
	}
	answer, err := l.keeper.skills.Read(context.Background(), brought)
	if err != nil || !json.Valid(answer) || !strings.Contains(string(answer), "/h/.claude/skills/forge-draw") {
		t.Errorf("%s %v", answer, err)
	}
	other, _ := l.m.Skills("user:mine", "")
	if _, err := l.keeper.skills.Read(context.Background(), other); err == nil || !strings.Contains(err.Error(), "forge skills: skills install --extension mine") {
		t.Errorf("what forge says of one it cannot install: %v", err)
	}
}
