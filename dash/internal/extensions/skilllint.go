package extensions

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"path"
	"regexp"
	"slices"
	"strings"
)

var (
	skillKey = regexp.MustCompile(`^(name|description)\s*:\s*(.*)$`)
	// skillCall is a call of a tool in a shell, and its fields after it: FIELD=VALUE, or --fields with JSON.
	skillCall   = regexp.MustCompile(`forge dash ext call ([a-z][a-z0-9-]*)__([a-z0-9_]+)([^\n` + "`" + `]*)`)
	skillQuoted = regexp.MustCompile(`'[^']*'|"(?:[^"\\]|\\.)*"`)
	skillField  = regexp.MustCompile(`(?:^|\s)([A-Za-z_][A-Za-z0-9_-]*)=`)
	skillJSON   = regexp.MustCompile(`--fields\s+(?:'([^']*)'|-\s*<<-?\s*'?([A-Za-z]+)'?)`)
	skillName   = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}$`)
)

// broughtWarnings are about the skills an extension brings for the person's agents (manifest skills): that there is none for its
// tools, that one names a tool or a field which is not there, and that harnesses would not agree on what it is called.
func broughtWarnings(fsys fs.FS, m *Manifest) []Problem {
	var out []Problem
	if len(m.Tools) > 0 && len(m.Skills) == 0 {
		out = append(out, Problem{File: ManifestName, Field: "/skills",
			Problem: "it has tools for AIs, and no skill that tells an agent in a terminal how to work with them",
			Fix:     fmt.Sprintf(`write skills/%s/SKILL.md (when to use it, the order of work, the main mistakes, what to do while the app is closed), and list it: "skills": ["skills/%s"]`, m.ID, m.ID)})
	}
	for _, folder := range m.Skills {
		if skill, err := fs.Sub(fsys, folder); err == nil {
			out = append(out, SkillWarnings(skill, folder, m)...)
		}
	}
	return out
}

// SkillWarnings are about one skill of an extension, whose files are in skill and whose folder in the extension is folder.
func SkillWarnings(skill fs.FS, folder string, m *Manifest) []Problem {
	var out []Problem
	_ = fs.WalkDir(skill, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || path.Ext(name) != ".md" {
			return nil
		}
		data, err := readLimited(skill, name, 1<<20)
		if err != nil {
			return nil
		}
		file, text := path.Join(folder, name), strings.ReplaceAll(string(data), "\r\n", "\n")
		if name == "SKILL.md" {
			out = append(out, headWarnings(file, path.Base(folder), text)...)
		}
		out = append(out, namedWarnings(file, text, m)...)
		return nil
	})
	return out
}

// headOf is the name and the description in a skill's front matter.
func headOf(text string) map[string]string {
	said := map[string]string{}
	text = strings.ReplaceAll(strings.TrimPrefix(text, "\uFEFF"), "\r\n", "\n")
	if head, ok := strings.CutPrefix(text, "---\n"); ok {
		head, _, _ = strings.Cut(head, "\n---")
		for _, line := range strings.Split(head, "\n") {
			if key := skillKey.FindStringSubmatch(line); key != nil {
				said[key[1]] = strings.Trim(strings.TrimSpace(key[2]), `"'`)
			}
		}
	}
	return said
}

// headWarnings are about what a skill's front matter says of it. Some harnesses call a skill by that name, and some by its folder.
func headWarnings(file, folder, text string) []Problem {
	said := headOf(text)
	var out []Problem
	switch {
	case !skillName.MatchString(folder) || folder == "forge":
		out = append(out, Problem{File: file, Problem: fmt.Sprintf("forge installs no skill called %q", folder),
			Fix: "name its folder with lowercase letters, digits and dashes, and not forge"})
	case said["name"] != folder:
		out = append(out, Problem{File: file, Problem: fmt.Sprintf("its name is %q and its folder %q: some harnesses call a skill by the one, some by the other", said["name"], folder),
			Fix: "begin it with --- and name: " + folder})
	}
	if said["description"] == "" {
		out = append(out, Problem{File: file, Problem: "it has no description, which is all that an agent sees of a skill before it takes it up",
			Fix: "add description: what it is for, and when to use it"})
	}
	return out
}

// namedWarnings are the tools of the extension that a page of its skill names and that are not there, and the fields it gives them.
func namedWarnings(file, text string, m *Manifest) []Problem {
	var out []Problem
	add := func(at int, problem, fix string) {
		p := Problem{File: file, Line: 1 + strings.Count(text[:at], "\n"), Problem: problem, Fix: fix}
		if !slices.Contains(out, p) {
			out = append(out, p)
		}
	}
	named := regexp.MustCompile(`(?:^|[^A-Za-z0-9_-])(` + regexp.QuoteMeta(m.ID+ToolSeparator) + `([a-z][a-z0-9_]*))`)
	for _, at := range named.FindAllStringSubmatchIndex(text, -1) {
		if _, ok := m.Tools[text[at[4]:at[5]]]; !ok {
			add(at[2], fmt.Sprintf("it names the tool %s, which is not there", text[at[2]:at[3]]), "name one of its tools: "+strings.Join(sortedKeys(m.Tools), ", "))
		}
	}
	for _, at := range skillCall.FindAllStringSubmatchIndex(text, -1) {
		tool, ok := m.Tools[text[at[4]:at[5]]]
		if text[at[2]:at[3]] != m.ID || !ok {
			continue
		}
		name, rest := text[at[2]:at[5]], text[at[6]:at[7]]
		takes, needs := toolFields(m, tool)
		check := func(field string) {
			if !slices.Contains(takes, field) {
				add(at[0], fmt.Sprintf("it gives %s the field %s, which it does not take", name, field), "it takes "+strings.Join(takes, ", "))
			}
		}
		line, _, _ := strings.Cut(skillQuoted.ReplaceAllString(rest, `""`), " #") // what follows is a comment
		for _, field := range skillField.FindAllStringSubmatch(line, -1) {
			check(field[1])
		}
		body, ok := jsonOf(rest, text[at[7]:])
		if !ok {
			continue
		}
		given := map[string]json.RawMessage{}
		if err := json.Unmarshal([]byte(body), &given); err != nil {
			add(at[0], fmt.Sprintf("the fields it gives %s are not JSON: %v", name, err), "")
			continue
		}
		for _, field := range sortedKeys(given) {
			check(field)
		}
		for _, field := range needs {
			if given[field] == nil {
				add(at[0], fmt.Sprintf("it leaves out %s, which %s needs", field, name), "")
			}
		}
	}
	return out
}

// jsonOf is the JSON that a call in a shell gives its --fields: on its own line in quotes, or on the lines after it.
func jsonOf(rest, after string) (string, bool) {
	how := skillJSON.FindStringSubmatch(rest)
	switch {
	case how == nil:
		return "", false
	case how[2] == "":
		return how[1], true
	}
	body, _, ok := strings.Cut(strings.TrimPrefix(after, "\n"), "\n"+how[2])
	return body, ok
}

// toolFields are the fields that a tool takes, and those that it needs.
func toolFields(m *Manifest, tool Tool) (takes, needs []string) {
	if tool.Action != "" {
		return sortedKeys(m.Actions[tool.Action].Fields), nil
	}
	var input struct {
		Properties map[string]json.RawMessage `json:"properties"`
		Required   []string                   `json:"required"`
	}
	_ = json.Unmarshal(tool.Input, &input)
	return sortedKeys(input.Properties), input.Required
}
