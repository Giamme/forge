package extensions

import (
	"bufio"
	"bytes"
	"fmt"
	"io/fs"
	"path"
	"regexp"
	"sort"
	"strings"
)

// Warnings reads the extension's pages and scripts for the bridge methods and events they use, and
// says which need a permission the manifest does not ask for (the call would be refused) and which
// permissions nothing seems to use (the consent card would ask for them for nothing). It reads text,
// not a running page, so a warning is a likely mistake, never a reason to refuse the extension.
func Warnings(fsys fs.FS, m *Manifest) []Problem {
	if m == nil {
		return []Problem{}
	}
	ext := Extension{Manifest: m}
	type use struct {
		file string
		line int
	}
	first := map[string]use{} // a method's or event's first use
	names := usedNames()
	files := 0
	_ = fs.WalkDir(fsys, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if name != "." && strings.HasPrefix(d.Name(), ".") {
			if d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		switch path.Ext(name) {
		case ".js", ".mjs", ".html":
		default:
			return nil
		}
		if files++; files > MaxFiles {
			return fs.SkipAll
		}
		data, err := readLimited(fsys, name, 1<<20)
		if err != nil {
			return nil
		}
		scanner := bufio.NewScanner(bytes.NewReader(data))
		scanner.Buffer(make([]byte, 64<<10), 1<<20)
		for line := 1; scanner.Scan(); line++ {
			text := scanner.Text()
			for _, n := range names {
				if _, seen := first[n.name]; !seen && n.pattern.MatchString(text) {
					first[n.name] = use{name, line}
				}
			}
		}
		return nil
	})
	warnings := []Problem{}
	used := map[string]bool{}
	for _, n := range names {
		at, ok := first[n.name]
		if !ok {
			continue
		}
		used[n.permission] = true
		if n.permission == "" || Granted(ext, n.permission) {
			continue
		}
		kind := "calls"
		if n.event {
			kind = "listens for"
		}
		warnings = append(warnings, Problem{File: at.file, Line: at.line,
			Problem: fmt.Sprintf("it %s %s, which needs the %s permission the manifest does not ask for", kind, n.name, n.permission),
			Fix:     grants[n.permission][1]})
	}
	// Actions use programs, triggers hear run events and secrets go to hosts, without a method call.
	if len(m.Actions) > 0 {
		used["programs"] = true
	}
	if len(m.On) > 0 {
		used["runs"] = true
	}
	if len(m.Secrets) > 0 {
		used["hosts"] = true
	}
	for _, permission := range sortedKeys(grants) {
		if permission == "programs" || !Granted(ext, permission) || used[permission] {
			continue
		}
		warnings = append(warnings, Problem{File: ManifestName, Field: grants[permission][0],
			Problem: fmt.Sprintf("it asks for %s, and no page or script seems to use it", permission),
			Fix:     "remove it, so the consent card does not ask for it for nothing"})
	}
	// The app knows the commands of git, gh and glab; for any other program it takes the manifest's
	// word on which actions change something, and its card says so.
	for i, p := range m.Permissions.Programs {
		if KnowsVerbs(p) || refused(p) {
			continue
		}
		warnings = append(warnings, Problem{File: ManifestName, Field: pointer("/permissions/programs", i),
			Problem: fmt.Sprintf("the app does not know %s's commands, so it cannot tell which actions change something", p),
			Fix:     `mark each action that changes something with "changes": true; the consent card tells the user the app cannot check it`})
	}
	sort.SliceStable(warnings, func(i, j int) bool { return warnings[i].File < warnings[j].File })
	return warnings
}

type usedName struct {
	name, permission string
	event            bool
	pattern          *regexp.Regexp
}

// usedNames are the bridge's methods and events as a script writes them: runs.list,
// forge.runs.list() or forge.ui.openUrl(), forge.act(…), forge.on('runs.changed', …).
func usedNames() []usedName {
	var out []usedName
	for _, m := range Bridge.Methods {
		if m.Name == "hello" {
			continue
		}
		group, member, dotted := strings.Cut(m.Name, ".")
		var pattern string
		if !dotted {
			pattern = `\bforge\.` + regexp.QuoteMeta(group) + `\s*\(|['"]` + regexp.QuoteMeta(group) + `['"]\s*,`
		} else {
			forms := []string{regexp.QuoteMeta(member)}
			if camel := camelCase(member); camel != member {
				forms = append(forms, regexp.QuoteMeta(camel))
			}
			pattern = `\b` + regexp.QuoteMeta(group) + `\.(` + strings.Join(forms, "|") + `)\b`
		}
		out = append(out, usedName{name: m.Name, permission: m.Permission, pattern: regexp.MustCompile(pattern)})
	}
	for _, e := range Bridge.Events {
		out = append(out, usedName{name: e.Name, permission: e.Permission, event: true,
			pattern: regexp.MustCompile(`['"]` + regexp.QuoteMeta(e.Name) + `['"]`)})
	}
	return out
}

func camelCase(s string) string {
	parts := strings.Split(s, "_")
	for i := 1; i < len(parts); i++ {
		if parts[i] != "" {
			parts[i] = strings.ToUpper(parts[i][:1]) + parts[i][1:]
		}
	}
	return strings.Join(parts, "")
}
