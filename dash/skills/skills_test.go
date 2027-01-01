package skills_test

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/extensions"
)

// The extensions that this repository keeps, by their folders from here, and the skill that each brings for an agent in a
// terminal. What the extension's own agent knows of the work, that agent reads in the skill's references, in the same words:
// pages says which of its skills each comes from, and like how its tools are called there. Model writes its own from its code.
var brought = []struct {
	folder, skill string
	like          [2]string
	pages         map[string]string
}{
	{"../internal/extensions/builtin/design", "forge-design-board", [2]string{}, nil},
	{"../internal/extensions/builtin/architecture", "forge-architecture", [2]string{}, nil},
	{"../internal/extensions/builtin/svg", "forge-svg-studio", [2]string{"look", "draw"}, map[string]string{"drawing": "draw", "icons": "icons", "tracing": "trace"}},
	{"../internal/extensions/builtin/ci", "forge-ci", [2]string{"why", "log"}, map[string]string{"failed-check": "failed-check", "workflow-file": "workflow-file"}},
	{"../internal/extensions/builtin/github", "forge-github", [2]string{"read", "changes"}, map[string]string{"review": "review", "issues": "issues", "pull-request": "pull-request"}},
	{"../extensions/imagine", "forge-imagine", [2]string{"see", "keep"}, map[string]string{"pictures": "pictures"}},
	{"../extensions/speak", "forge-speak", [2]string{"check", "record"}, map[string]string{"voice": "voice"}},
	{"../extensions/model", "forge-model", [2]string{}, nil},
	{"../extensions/openspec", "forge-openspec", [2]string{}, nil},
}

// Every extension of the repository brings a skill, and all that it names of the extension's tools is there.
func TestEachExtensionBringsASkillThatNamesWhatIsThere(t *testing.T) {
	folders, err := filepath.Glob("../extensions/*/forge-extension.json")
	builtin, _ := filepath.Glob("../internal/extensions/builtin/*/forge-extension.json")
	if err != nil || len(folders)+len(builtin) != len(brought) {
		t.Errorf("the repository has %d extensions, and %d are held to their skills here (%v)", len(folders)+len(builtin), len(brought), err)
	}
	for _, b := range brought {
		files := os.DirFS(b.folder)
		m, problems := extensions.Check(files, b.folder)
		if m == nil || len(problems) > 0 {
			t.Errorf("%s: %v", b.folder, problems)
			continue
		}
		if len(m.Skills) != 1 || m.Skills[0] != "skills/"+b.skill {
			t.Errorf("%s brings %v", m.ID, m.Skills)
			continue
		}
		// Only what is about the skill: the scripts, which take long to read, are for `forge dash ext check`.
		only, err := fs.Sub(files, m.Skills[0])
		if err != nil {
			t.Fatal(err)
		}
		for _, w := range extensions.SkillWarnings(only, m.Skills[0], m) {
			t.Errorf("%s: %s", m.ID, w)
		}
		text, err := fs.ReadFile(files, m.Skills[0]+"/SKILL.md")
		if err != nil {
			t.Fatal(err)
		}
		named := map[string]bool{}
		for _, name := range regexp.MustCompile(`\b`+m.ID+`__[a-z_]+`).FindAllString(string(text), -1) {
			named[name] = true
		}
		if len(named) < 5 {
			t.Errorf("%s names %d of the tools of %s", b.skill, len(named), m.ID)
		}
		for _, link := range regexp.MustCompile("(?:\\]\\(|`)(references/[a-z-]+\\.md)").FindAllStringSubmatch(string(text), -1) {
			if _, err := fs.Stat(files, m.Skills[0]+"/"+link[1]); err != nil {
				t.Errorf("%s leads to %s: %v", b.skill, link[1], err)
			}
		}
	}
}

// The references of a skill say what the extension's own agent reads. UPDATE_SKILLS=1 go test ./skills writes them.
func TestTheReferencesSayWhatTheExtensionsOwnAgentKnows(t *testing.T) {
	for _, b := range brought {
		id := filepath.Base(b.folder)
		for page, skill := range b.pages {
			own, err := os.ReadFile(filepath.Join(b.folder, "skills", skill, "SKILL.md"))
			if err != nil {
				t.Fatal(err)
			}
			parts := strings.SplitN(strings.ReplaceAll(string(own), "\r\n", "\n"), "---\n", 3)
			if len(parts) != 3 {
				t.Fatalf("%s/skills/%s has no front matter", id, skill)
			}
			heading, rest, _ := strings.Cut(strings.TrimLeft(parts[2], "\n"), "\n")
			want := heading + fmt.Sprintf("\n\n`%s`, `%s` and the others are the tools `%s__%s`, `%s__%s` and so on.\n",
				b.like[0], b.like[1], id, b.like[0], id, b.like[1]) + rest
			path := filepath.Join(b.folder, "skills", b.skill, "references", page+".md")
			if os.Getenv("UPDATE_SKILLS") != "" {
				if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte(want), 0o644); err != nil {
					t.Fatal(err)
				}
			}
			if got, err := os.ReadFile(path); err != nil || strings.ReplaceAll(string(got), "\r\n", "\n") != want {
				t.Errorf("%s is not what %s/skills/%s/SKILL.md says (%v): UPDATE_SKILLS=1 go test ./skills writes it", path, id, skill, err)
			}
		}
	}
}
