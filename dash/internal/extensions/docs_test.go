package extensions

import (
	"io/fs"
	"os"
	"path"
	"regexp"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/skills"
)

// The guide and the forge-extension skill show parts of manifests and of pages. Each is held here to the
// schema and to the kit, so that what a person or an AI copies from them works.
func shownTexts(t *testing.T) map[string]string {
	guide, err := os.ReadFile("../../../docs/extensions.md")
	if err != nil {
		t.Fatal(err)
	}
	prose, _, _ := strings.Cut(string(guide), ReferenceStart)
	texts := map[string]string{"docs/extensions.md": prose}
	skill := skills.Extension()
	err = fs.WalkDir(skill, ".", func(name string, d fs.DirEntry, err error) error {
		if err == nil && path.Ext(name) == ".md" {
			var data []byte
			data, err = fs.ReadFile(skill, name)
			texts["forge-extension/"+name] = string(data)
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return texts
}

var fenced = regexp.MustCompile("(?s)```json\n(.*?)\n\\s*```")

func TestTheShownManifestsPassTheSchema(t *testing.T) {
	schema, err := loadSchema()
	if err != nil {
		t.Fatal(err)
	}
	shown := 0
	for file, text := range shownTexts(t) {
		for _, block := range fenced.FindAllStringSubmatch(text, -1) {
			shown++
			// A block is some of a manifest's keys, or one of its tools.
			part := strings.TrimSpace(block[1])
			if strings.HasPrefix(part, `"tag":`) || strings.HasPrefix(part, `"write":`) {
				part = `"tools": {` + part + `}`
			}
			value := decode([]byte(`{"forge_dash_extension": 1, "id": "shown", "name": "Shown", ` + part + `}`))
			if value == nil {
				t.Errorf("%s: not JSON:\n%s", file, part)
				continue
			}
			problems := []Problem{}
			schema.validate(value, "", &problems)
			for _, p := range problems {
				t.Errorf("%s: %s in\n%s", file, p, part)
			}
		}
	}
	if shown < 8 {
		t.Errorf("only %d manifests are shown: the fence of the blocks changed", shown)
	}
}

var (
	called  = regexp.MustCompile(`\b(?:forge|call)\.([a-z]+)(?:\.([a-zA-Z_]+))?\b`)
	heard   = regexp.MustCompile(`forge\.on\('([a-z._]+)'`)
	linked  = regexp.MustCompile(`\]\(([^)#:]+)\)`)
	member  = regexp.MustCompile(`^( {2}| {4})([a-zA-Z_]+)(?:(?:<[^(]*>)?\(|: (\{)?)`)
	element = regexp.MustCompile("`(fd-[a-z]+)`")
)

func TestTheShownCodeNamesWhatTheKitHas(t *testing.T) {
	types, err := fs.ReadFile(Kit, "forge-kit.d.ts")
	if err != nil {
		t.Fatal(err)
	}
	_, forge, _ := strings.Cut(string(types), "export interface Forge {")
	forge, _, _ = strings.Cut(forge, "\n}\n")
	known, group := map[string]bool{"by": true, "talk": true, "signal": true, "changes": true}, ""
	for _, line := range strings.Split(forge, "\n") {
		if m := member.FindStringSubmatch(line); m != nil {
			if m[1] == "  " {
				known[m[2]] = true
				group = m[2]
			} else {
				known[group+"."+m[2]] = true
			}
		}
	}
	kit, api := string(componentsJSON), string(apiJSON)
	for file, text := range shownTexts(t) {
		for _, m := range called.FindAllStringSubmatch(text, -1) {
			name := m[1]
			if m[2] != "" {
				name += "." + m[2]
			}
			if !known[name] && m[1] != "ended" {
				t.Errorf("%s shows %s, which the kit does not have", file, m[0])
			}
		}
		for _, m := range heard.FindAllStringSubmatch(text, -1) {
			if !strings.Contains(api, `"name": "`+m[1]+`"`) {
				t.Errorf("%s listens to %s, which is no event", file, m[1])
			}
		}
		for _, m := range element.FindAllStringSubmatch(text, -1) {
			if !strings.Contains(kit, `"tag": "`+m[1]+`"`) {
				t.Errorf("%s names %s, which is no element of the kit", file, m[1])
			}
		}
		if !strings.HasPrefix(file, "forge-extension/") {
			continue
		}
		for _, m := range linked.FindAllStringSubmatch(text, -1) {
			to := path.Join(path.Dir(strings.TrimPrefix(file, "forge-extension/")), m[1])
			if _, err := fs.Stat(skills.Extension(), to); err != nil {
				t.Errorf("%s links to %s, which is not there", file, m[1])
			}
		}
	}
}
