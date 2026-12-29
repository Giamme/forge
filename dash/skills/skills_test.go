package skills_test

import (
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/extensions"
)

// The skills for working with a built-in extension from outside the app, and that extension.
var companions = map[string]string{"forge-design-board": "design", "forge-architecture": "architecture", "forge-svg-studio": "svg"}

type tool struct {
	Action string                     `json:"action"`
	Fields map[string]json.RawMessage `json:"fields"`
	Input  struct {
		Properties map[string]json.RawMessage `json:"properties"`
		Required   []string                   `json:"required"`
	} `json:"input"`
}

func toolsOf(t *testing.T, extension string) map[string]tool {
	t.Helper()
	text, err := fs.ReadFile(extensions.BuiltInFS(), extension+"/forge-extension.json")
	if err != nil {
		t.Fatal(err)
	}
	var manifest struct {
		Tools map[string]tool `json:"tools"`
	}
	if err := json.Unmarshal(text, &manifest); err != nil || len(manifest.Tools) == 0 {
		t.Fatalf("the manifest of %s: %d tools, %v", extension, len(manifest.Tools), err)
	}
	return manifest.Tools
}

// Every tool that such a skill names is there, and so is every field it gives one in a shell.
func TestTheSkillsNameToolsThatAreThere(t *testing.T) {
	call := regexp.MustCompile(`(?m)^forge dash ext call ([a-z]+)__([a-z_]+)(.*)$`)
	field := regexp.MustCompile(` ([a-z_]+)=`)
	for skill, extension := range companions {
		files, err := filepath.Glob(filepath.Join(skill, "*.md"))
		if err != nil || len(files) == 0 {
			t.Fatalf("%s: %v", skill, err)
		}
		tools := toolsOf(t, extension)
		named := map[string]bool{}
		for _, file := range files {
			text, err := os.ReadFile(file)
			if err != nil {
				t.Fatal(err)
			}
			for _, m := range regexp.MustCompile(`\b`+extension+`__([a-z_]+)`).FindAllStringSubmatch(string(text), -1) {
				named[m[1]] = true
				if _, ok := tools[m[1]]; !ok {
					t.Errorf("%s names the tool %s__%s, which is not there", file, extension, m[1])
				}
			}
			for _, m := range call.FindAllStringSubmatch(string(text), -1) {
				of := tools[m[2]]
				for _, f := range field.FindAllStringSubmatch(m[3], -1) {
					if of.Input.Properties[f[1]] == nil && of.Fields[f[1]] == nil {
						t.Errorf("%s gives %s__%s the field %s, which it does not take", file, m[1], m[2], f[1])
					}
				}
				// Fields as JSON are on the next line.
				if strings.Contains(m[3], "--fields -") {
					at := strings.Index(string(text), m[0]) + len(m[0]) + 1
					body, _, _ := strings.Cut(string(text)[at:], "\nJSON")
					given := map[string]json.RawMessage{}
					if err := json.Unmarshal([]byte(body), &given); err != nil {
						t.Errorf("%s: the fields of %s__%s: %v", file, m[1], m[2], err)
					}
					for name := range given {
						if of.Input.Properties[name] == nil {
							t.Errorf("%s gives %s__%s the field %s, which it does not take", file, m[1], m[2], name)
						}
					}
					for _, name := range of.Input.Required {
						if given[name] == nil {
							t.Errorf("%s leaves out %s of %s__%s", file, name, m[1], m[2])
						}
					}
				}
			}
		}
		if len(named) < 5 {
			t.Errorf("%s names %d of the tools of %s", skill, len(named), extension)
		}
	}
}

// What SVG Studio's own agent knows of drawing, an AI outside the app reads in the skill's references: the same
// words. UPDATE_SKILLS=1 go test ./skills writes them.
func TestTheSVGSkillKnowsWhatTheIllustratorKnows(t *testing.T) {
	for page, skill := range map[string]string{"drawing": "draw", "icons": "icons", "tracing": "trace"} {
		own, err := fs.ReadFile(extensions.BuiltInFS(), "svg/skills/"+skill+"/SKILL.md")
		if err != nil {
			t.Fatal(err)
		}
		parts := strings.SplitN(string(own), "---\n", 3)
		if len(parts) != 3 {
			t.Fatalf("svg/skills/%s has no front matter", skill)
		}
		heading, rest, _ := strings.Cut(strings.TrimLeft(parts[2], "\n"), "\n")
		want := heading + "\n\n`look`, `draw` and the others are the tools `svg__look`, `svg__draw` and so on.\n" + rest
		path := filepath.Join("forge-svg-studio", "references", page+".md")
		if os.Getenv("UPDATE_SKILLS") != "" {
			if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, []byte(want), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		if got, err := os.ReadFile(path); err != nil || strings.ReplaceAll(string(got), "\r\n", "\n") != strings.ReplaceAll(want, "\r\n", "\n") {
			t.Errorf("%s is not what svg/skills/%s/SKILL.md says (%v): UPDATE_SKILLS=1 go test ./skills writes it", path, skill, err)
		}
	}
}
