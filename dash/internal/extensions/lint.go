package extensions

import (
	"bufio"
	"bytes"
	"fmt"
	"io/fs"
	"path"
	"regexp"
	"slices"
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
	var literal []Problem     // calls whose literal arguments the broker would refuse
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
			for _, err := range literalRefusals(m, text) {
				literal = append(literal, Problem{File: name, Line: line, Problem: err.Message, Fix: err.fix})
			}
			for _, n := range names {
				if _, seen := first[n.name]; !seen && n.pattern.MatchString(text) {
					first[n.name] = use{name, line}
				}
			}
		}
		return nil
	})
	warnings := append([]Problem{}, literal...)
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
	// runs: "control" grants runs too: asking for controls alone uses it.
	if used["control"] {
		used["runs"] = true
	}
	// Actions use programs, triggers hear run events and secrets go to hosts, without a method call.
	if len(m.Actions) > 0 {
		used["programs"] = true
	}
	if len(m.On) > 0 {
		used["runs"] = true
	}
	for _, s := range m.Secrets {
		used["secrets"] = true
		if len(s.Hosts) > 0 {
			used["hosts"] = true
		}
	}
	for _, permission := range sortedKeys(grants) {
		if permission == "programs" || !Granted(ext, permission) || used[permission] {
			continue
		}
		warnings = append(warnings, Problem{File: ManifestName, Field: grants[permission][0],
			Problem: fmt.Sprintf("it asks for %s, and no page or script seems to use it", permission),
			Fix:     "remove it, so the consent card does not ask for it for nothing"})
	}
	// The app knows the commands of git, gh, glab and openspec, and some of forge's; for any other it takes the
	// manifest's word on which actions change something, and its card says so.
	for i, p := range m.Permissions.Programs {
		if !m.unsure(p) || refused(p) {
			continue
		}
		warnings = append(warnings, Problem{File: ManifestName, Field: pointer("/permissions/programs", i),
			Problem: fmt.Sprintf("the app does not know %s's commands, so it cannot tell which actions change something", p),
			Fix:     `mark each action that changes something with "changes": true; the consent card tells the user the app cannot check it`})
	}
	warnings = append(warnings, placeWarnings(m)...)
	warnings = append(warnings, iconWarnings(m)...)
	warnings = append(warnings, skillWarnings(fsys, m)...)
	warnings = append(warnings, broughtWarnings(fsys, m)...)
	sort.SliceStable(warnings, func(i, j int) bool { return warnings[i].File < warnings[j].File })
	return warnings
}

// What a skill may ask of its harness that an extension's agent, which only reads, does not get
// (scripts/forge_skillset.py).
var (
	skillAsks    = regexp.MustCompile(`^(allowed-tools|hooks)\s*:`)
	skillCommand = regexp.MustCompile("(^|\\s)!`[^`]+`|^\\s*```!")
)

// skillWarnings are the lines of the agents' skills that do not work in a chat.
func skillWarnings(fsys fs.FS, m *Manifest) []Problem {
	var out []Problem
	read := map[string]bool{}
	for _, name := range sortedKeys(m.Agents) {
		for _, folder := range m.Agents[name].Skills {
			file := path.Join(folder, "SKILL.md")
			data, err := readLimited(fsys, file, 1<<20)
			if err != nil || read[file] {
				continue
			}
			read[file] = true
			lines := strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n")
			front := len(lines) > 0 && strings.TrimPrefix(lines[0], "\uFEFF") == "---"
			for i, line := range lines {
				if front && i > 0 && line == "---" {
					front = false
				}
				if front {
					if asks := skillAsks.FindStringSubmatch(line); asks != nil {
						out = append(out, Problem{File: file, Line: i + 1,
							Problem: fmt.Sprintf("a skill with %s does not load in Claude Code: a chat's agent only reads, and nobody is there to allow it more", asks[1]),
							Fix:     "remove it: the agent changes things through the tools of its chat"})
					}
				} else if skillCommand.MatchString(line) {
					out = append(out, Problem{File: file, Line: i + 1,
						Problem: "the command in this line does not run as the skill loads: a chat's agent only reads",
						Fix:     "say what to look at, and the agent looks when it needs to"})
				}
			}
		}
	}
	return out
}

// roleOfHome is the role the app reads from an old home.
var roleOfHome = map[string]string{"center": "main", "right": "detail", "bottom": "stream", "left": "tool"}

// placeWarnings are the panels whose place is said the old way (home without role), and the scopes
// the app cannot use (a scope is for a page's tab, so it needs role main).
func placeWarnings(m *Manifest) []Problem {
	var out []Problem
	if len(m.Panels)+len(m.Commands)+len(m.Layouts)+len(m.Chats)+len(m.Pieces)+len(m.Tools)+len(m.On)+len(m.Models) == 0 {
		out = append(out, Problem{File: ManifestName, Problem: "it adds nothing to the app: no panel, command, piece, chat, tool, trigger, workspace or model",
			Fix: "declare what it adds: a panel is a page of its own (forge dash ext new NAME writes one)"})
	}
	for i, p := range m.Panels {
		at := pointer("/panels", i)
		if p.Home != "" && p.Role == "" {
			out = append(out, Problem{File: ManifestName, Field: at + "/home",
				Problem: fmt.Sprintf("panel %s says where it opens with home, which the app reads as role %q", p.ID, roleOfHome[p.Home]),
				Fix:     fmt.Sprintf(`say "role": %q instead`, roleOfHome[p.Home])})
		}
		role := p.Role
		if role == "" {
			role = roleOfHome[p.Home]
		}
		switch {
		case p.Scope == "" || p.Role == "main":
		case role != "" && role != "main":
			out = append(out, Problem{File: ManifestName, Field: at + "/scope",
				Problem: fmt.Sprintf("panel %s has scope %s but is a %s panel: only a main panel is a tab of a %s page, so the scope is not used", p.ID, p.Scope, role, p.Scope),
				Fix:     `give it "role": "main", or leave the scope out`})
		case p.Home == "":
			out = append(out, Problem{File: ManifestName, Field: at + "/scope",
				Problem: fmt.Sprintf("panel %s has scope %s without a role", p.ID, p.Scope),
				Fix:     `say "role": "main": a scope is for a tab of a page`})
		}
	}
	return out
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
	// The kit's forge.local(id) is a program to talk to, with methods of its own.
	out = append(out, usedName{name: "local.fetch", permission: "local", pattern: regexp.MustCompile(`\bforge\.local\s*\(`)})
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

// A call written with literal arguments: forge.act('name', {field: …}), forge.runs.control({kind: '…'}),
// forge.net.fetch({url: 'https://host/…', secret: '…'}). The words are the broker's own refusals.
var (
	literalAct     = regexp.MustCompile(`\bforge\.act\(\s*['"]([^'"]{1,128})['"]\s*(?:,\s*\{([^}]*)\})?`)
	literalControl = regexp.MustCompile(`\bruns\.control\(\s*\{[^}]*\bkind\s*:\s*['"]([^'"]{1,64})['"]`)
	literalFetch   = regexp.MustCompile(`\bnet\.fetch\(\s*\{([^}]*)\}`)
	literalURL     = regexp.MustCompile(`\burl\s*:\s*['"\x60]https://([^/'"\x60:?#$]+)`)
	literalLocal   = regexp.MustCompile(`\bforge\.local\(\s*['"]([^'"]{1,64})['"]`)
	literalSecret  = regexp.MustCompile(`\bsecret\s*:\s*['"]([^'"]{1,64})['"]`)
	literalKey     = regexp.MustCompile(`(?:^|,)\s*['"]?([A-Za-z_][A-Za-z0-9_-]*)['"]?\s*:`)
)

// literalRefusals is what the broker would refuse in one line of a page or script.
func literalRefusals(m *Manifest, text string) []*CallError {
	var out []*CallError
	for _, call := range literalAct.FindAllStringSubmatch(text, -1) {
		a, ok := m.Actions[call[1]]
		if !ok {
			out = append(out, NoAction(call[1]))
			continue
		}
		for _, key := range literalKey.FindAllStringSubmatch(call[2], -1) {
			if _, declared := a.Fields[key[1]]; !declared {
				out = append(out, NoField(call[1], key[1]))
			}
		}
	}
	for _, call := range literalControl.FindAllStringSubmatch(text, -1) {
		if ControlKind(call[1]) && !slices.Contains(m.Permissions.Controls, call[1]) {
			out = append(out, ControlOff(call[1]))
		}
	}
	for _, call := range literalLocal.FindAllStringSubmatch(text, -1) {
		if _, ok := m.LocalNamed(call[1]); !ok {
			out = append(out, NoLocal(call[1]))
		}
	}
	for _, call := range literalFetch.FindAllStringSubmatch(text, -1) {
		if u := literalURL.FindStringSubmatch(call[1]); u != nil && !slices.Contains(m.Permissions.Hosts, strings.ToLower(u[1])) {
			out = append(out, HostOff(u[1]))
		}
		if s := literalSecret.FindStringSubmatch(call[1]); s != nil {
			if _, ok := m.Secrets[s[1]]; !ok {
				out = append(out, NoSecret(s[1]))
			}
		}
	}
	return out
}
