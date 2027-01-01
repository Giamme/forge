package extensions

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

// good is a manifest that uses every part of the contract and passes.
const good = `{
  "forge_dash_extension": 1,
  "id": "github",
  "name": "GitHub <b>",
  "about": "Pull requests and issues of the picked project.",
  "version": "0.1.0",
  "panels": [
    {"id": "prs", "title": "Pull requests", "page": "prs.html", "icon": "git-pull-request", "home": "right", "rail": true},
    {"id": "issues", "title": "Issues", "page": "pages/issues.html", "icon": "icons/issue.svg", "min_height": 120}
  ],
  "commands": [
    {"id": "open-prs", "title": "Show pull requests", "open": "prs"},
    {"id": "view", "title": "View pull request 1", "act": "pr-view", "fields": {"number": "1"}}
  ],
  "layouts": ["layouts/review.json"],
  "actions": {
    "pr-view": {"title": "View a pull request", "run": ["gh", "pr", "view", "{number}", "--json", "title"], "fields": {"number": {"pattern": "^[0-9]{1,8}$"}}},
    "comment": {"title": "Comment", "run": ["gh", "pr", "comment", "{number}", "--body-file", "-"], "stdin": "body",
      "fields": {"number": {"pattern": "^[0-9]{1,8}$"}, "body": {"pattern": "^[\\s\\S]+$"}}, "changes": true, "cwd": "project", "timeout": 60}
  },
  "permissions": {"runs": true, "notify": true, "programs": ["gh"], "hosts": ["api.github.com"], "folders": ["docs"]},
  "secrets": {"token": {"title": "A token", "header": "Authorization", "prefix": "Bearer ", "hosts": ["api.github.com"]}},
  "settings": {
    "state": {"type": "choice", "title": "Show", "options": ["open", "closed"], "default": "open"},
    "limit": {"type": "number", "title": "How many", "default": 30, "min": 1, "max": 100},
    "drafts": {"type": "switch", "title": "Drafts", "default": false}
  },
  "on": [{"event": "run.ended", "when": {"outcome": "done"}, "act": "pr-view", "fields": {"number": "{event.run}"}, "title": "Show the pull request"}],
  "background": "watch.html",
  "skills": ["skills/github-review"]
}`

func writeExtension(t *testing.T, dir, manifest string, files ...string) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, ManifestName), []byte(manifest), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, name := range files {
		path := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("<!doctype html>"+name), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

var goodFiles = []string{"prs.html", "pages/issues.html", "icons/issue.svg", "layouts/review.json", "watch.html", "skills/github-review/SKILL.md"}

func TestSchemaUsesOnlyKnownKeywords(t *testing.T) {
	var root map[string]any
	if err := json.Unmarshal(SchemaJSON, &root); err != nil {
		t.Fatal(err)
	}
	var walk func(schema map[string]any, at string)
	walk = func(schema map[string]any, at string) {
		for key, value := range schema {
			if !knownKeywords[key] {
				t.Errorf("%s uses %q, which the check does not read", at, key)
			}
			switch key {
			case "properties":
				for name, child := range value.(map[string]any) {
					walk(child.(map[string]any), at+"/properties/"+name)
				}
			case "items", "propertyNames", "additionalProperties":
				if child, ok := value.(map[string]any); ok {
					walk(child, at+"/"+key)
				}
			}
		}
	}
	walk(root, "#")
	if _, err := loadSchema(); err != nil {
		t.Fatal(err)
	}
}

func TestAGoodManifestPasses(t *testing.T) {
	dir := t.TempDir()
	writeExtension(t, dir, good, goodFiles...)
	m, problems := CheckDir(dir)
	if len(problems) > 0 {
		t.Fatalf("problems: %v", problems)
	}
	if m.Permissions.Runs != RunsRead || len(m.On) != 1 || m.On[0].Fields["number"] != "{event.run}" {
		t.Fatalf("runs %q, on %+v", m.Permissions.Runs, m.On)
	}
	if m.ID != "github" || len(m.Panels) != 2 || m.Actions["comment"].Stdin != "body" || !m.Actions["comment"].Changes {
		t.Fatalf("manifest read as %+v", m)
	}
	// The smallest extension is valid and harmless.
	small := t.TempDir()
	writeExtension(t, small, `{"forge_dash_extension": 1, "id": "hi", "name": "Hi", "permissions": {}}`)
	if _, problems := CheckDir(small); len(problems) > 0 {
		t.Fatalf("problems: %v", problems)
	}
}

func TestTheCheckSaysWhatIsWrongAndHowToFixIt(t *testing.T) {
	base := map[string]any{}
	if err := json.Unmarshal([]byte(good), &base); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name  string
		edit  func(m map[string]any)
		field string
		want  string
		fix   string
	}{
		{"misspelt field", func(m map[string]any) { m["permisions"] = m["permissions"] }, "/permisions", "not a field of the manifest", `did you mean "permissions"`},
		{"a kind of file that is only read", func(m map[string]any) {
			m["permissions"].(map[string]any)["files"] = map[string]any{"read": []any{"bin", "mtl"}, "write": []any{"glb", "bin"}}
		}, "/permissions/files/write/1", "it must be one of", ""},
		{"unknown nested field", func(m map[string]any) { panel(m, 0)["onclick"] = "x" }, "/panels/0/onclick", "not a field", "remove it"},
		{"bad id", func(m map[string]any) { m["id"] = "GitHub" }, "/id", "does not match", "lower-case"},
		{"the app's own address", func(m map[string]any) { m["id"] = "manage" }, "/id", "the app's own page of extensions", "another id"},
		{"missing name", func(m map[string]any) { delete(m, "name") }, "/name", "missing", `add "name"`},
		{"a name that turns what follows it", func(m map[string]any) { m["name"] = "GitHub\u202e" }, "/name", "it has the letter U+202E", "take it out"},
		{"a title that steers a terminal", func(m map[string]any) { action(m, "comment")["title"] = "Comment\x1b[2K" }, "/actions/comment/title", "it has the letter U+001B", "take it out"},
		{"page not there", func(m map[string]any) { panel(m, 0)["page"] = "gone.html" }, "/panels/0/page", `"gone.html" is not in the folder`, ""},
		{"page leaves the folder", func(m map[string]any) { panel(m, 0)["page"] = "../x.html" }, "/panels/0/page", "is not a path inside the folder", ""},
		{"same panel id", func(m map[string]any) { panel(m, 1)["id"] = "prs" }, "/panels/1/id", "another panel", ""},
		{"command opens nothing known", func(m map[string]any) { command(m, 0)["open"] = "nope" }, "/commands/0/open", `no panel "nope"`, ""},
		{"command does nothing", func(m map[string]any) { delete(command(m, 0), "open") }, "/commands/0", "neither opens", ""},
		{"command context for no panel", func(m map[string]any) { command(m, 1)["context"] = map[string]any{"new": true} }, "/commands/1/context", "for the panel that opens", ""},
		{"command context too deep", func(m map[string]any) { command(m, 0)["context"] = map[string]any{"new": []any{1}} }, "/commands/0/context/new", "", ""},
		{"panel needs nothing known", func(m map[string]any) { panel(m, 0)["needs"] = "sun" }, "/panels/0/needs", "", ""},
		{"command needs nothing known", func(m map[string]any) { command(m, 0)["needs"] = "sun" }, "/commands/0/needs", "", ""},
		{"command field unknown", func(m map[string]any) { command(m, 1)["fields"] = map[string]any{"nope": "1"} }, "/commands/1/fields/nope", `has no field "nope"`, ""},
		{"program not listed", func(m map[string]any) { action(m, "pr-view")["run"] = []any{"git", "log"} }, "/actions/pr-view/run/0", "not listed in permissions.programs", `add "git"`},
		{"program is a path", func(m map[string]any) { action(m, "pr-view")["run"] = []any{"/usr/bin/gh"} }, "/actions/pr-view/run/0", "is a path", ""},
		{"a shell", func(m map[string]any) {
			action(m, "pr-view")["run"] = []any{"bash", "-c", "x"}
			m["permissions"].(map[string]any)["programs"] = []any{"gh", "bash"}
		}, "/actions/pr-view/run/0", "runs whatever it is given", ""},
		{"a field after -c", func(m map[string]any) { action(m, "pr-view")["run"] = []any{"gh", "pr", "view", "-c", "{number}"} }, "/actions/pr-view/run/4", "run whatever the field holds", "no field after -c"},
		{"a field in --exec", func(m map[string]any) { action(m, "pr-view")["run"] = []any{"gh", "pr", "view", "--exec={number}"} }, "/actions/pr-view/run/3", "run whatever the field holds", ""},
		{"a field in an alias", func(m map[string]any) { action(m, "pr-view")["run"] = []any{"gh", "alias", "set", "x", "{number}"} }, "/actions/pr-view/run/4", "run whatever the field holds", ""},
		{"placeholder not a field", func(m map[string]any) { action(m, "pr-view")["run"] = []any{"gh", "pr", "view", "{num}", "{number}"} }, "/actions/pr-view/run/3", "{num} is not one of", ""},
		{"field never used", func(m map[string]any) {
			action(m, "pr-view")["fields"].(map[string]any)["extra"] = map[string]any{}
		}, "/actions/pr-view/fields/extra", "never uses it", "put {extra} in run"},
		{"pattern not anchored", func(m map[string]any) {
			action(m, "pr-view")["fields"] = map[string]any{"number": map[string]any{"pattern": "[0-9]+"}}
		}, "/actions/pr-view/fields/number/pattern", "match the whole value", "^"},
		{"pattern Go cannot read", func(m map[string]any) {
			action(m, "pr-view")["fields"] = map[string]any{"number": map[string]any{"pattern": "^[0-9]{1,5000}$"}}
		}, "/actions/pr-view/fields/number/pattern", "not a pattern the app reads", "1000 at most"},
		{"controls without control", func(m map[string]any) {
			m["permissions"].(map[string]any)["controls"] = []any{"control.answer"}
		}, "/permissions/controls", `need "runs": "control"`, ""},
		{"a control off the set", func(m map[string]any) {
			m["permissions"].(map[string]any)["runs"] = "control"
			m["permissions"].(map[string]any)["controls"] = []any{"runs.rm"}
		}, "/permissions/controls/0", "does not match", ""},
		{"a control the app does not have", func(m map[string]any) {
			m["permissions"].(map[string]any)["runs"] = "control"
			m["permissions"].(map[string]any)["controls"] = []any{"control.answer", "control.nope"}
		}, "/permissions/controls/1", "is not a command an extension may ask for", "control.answer"},
		{"control with no controls", func(m map[string]any) { m["permissions"].(map[string]any)["runs"] = "control" }, "/permissions/runs", "no controls listed", `"runs": "read"`},
		{"trigger on an unknown event", func(m map[string]any) { m["on"].([]any)[0].(map[string]any)["event"] = "run.started" }, "/on/0/event", "must be one of", ""},
		{"trigger acts an unknown action", func(m map[string]any) { m["on"].([]any)[0].(map[string]any)["act"] = "nope" }, "/on/0/act", `no action "nope"`, ""},
		{"trigger fills an unknown field", func(m map[string]any) {
			m["on"].([]any)[0].(map[string]any)["fields"] = map[string]any{"nope": "1"}
		}, "/on/0/fields/nope", `has no field "nope"`, ""},
		{"trigger without runs", func(m map[string]any) { delete(m["permissions"].(map[string]any), "runs") }, "/on", "need the runs permission", ""},
		{"secret to an unlisted host", func(m map[string]any) {
			m["secrets"].(map[string]any)["token"].(map[string]any)["hosts"] = []any{"evil.example.com"}
		}, "/secrets/token/hosts/0", "not listed in permissions.hosts", ""},
		{"host with a scheme", func(m map[string]any) { m["permissions"].(map[string]any)["hosts"] = []any{"https://api.github.com"} }, "/permissions/hosts/0", "does not match", "host name only"},
		{"choice without options", func(m map[string]any) {
			delete(m["settings"].(map[string]any)["state"].(map[string]any), "options")
		}, "/settings/state/options", "needs its options", ""},
		{"wrong type", func(m map[string]any) { m["panels"] = "prs" }, "/panels", "must be a list, not text", ""},
		{"timeout too long", func(m map[string]any) { action(m, "comment")["timeout"] = 9999 }, "/actions/comment/timeout", "above 600", ""},
		{"a mislabelled read", func(m map[string]any) { action(m, "pr-view")["run"] = []any{"gh", "pr", "merge", "{number}"} }, "/actions/pr-view/run",
			`pr-view runs "gh pr merge", which changes something`, `"changes": true`},
		{"a field picks the verb", func(m map[string]any) { action(m, "pr-view")["run"] = []any{"gh", "pr", "{number}"} }, "/actions/pr-view/run",
			"a field picks what gh does", "one action per command"},
		{"a field names an option", func(m map[string]any) { action(m, "pr-view")["run"] = []any{"gh", "api", "--{number}", "repos/a/b"} }, "/actions/pr-view/run",
			"a field picks what gh does", "give an option its value behind a ="},
		{"a read that writes a file", func(m map[string]any) {
			action(m, "pr-view")["run"] = []any{"git", "diff", "--output=x", "{number}"}
		}, "/actions/pr-view/run", `pr-view runs "git diff --output", which changes something or can`, `"changes": true`},
		{"a token printed", func(m map[string]any) {
			action(m, "comment")["run"] = []any{"gh", "auth", "token"}
			action(m, "comment")["fields"] = map[string]any{}
			delete(action(m, "comment"), "stdin")
		}, "/actions/comment/run", `runs "gh auth token", which prints a sign-in token`, ""},
		{"duplicate program", func(m map[string]any) { m["permissions"].(map[string]any)["programs"] = []any{"gh", "gh"} }, "/permissions/programs", "are the same", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var m map[string]any
			raw, _ := json.Marshal(base)
			_ = json.Unmarshal(raw, &m)
			c.edit(m)
			text, _ := json.MarshalIndent(m, "", "  ")
			dir := t.TempDir()
			writeExtension(t, dir, string(text), goodFiles...)
			_, problems := CheckDir(dir)
			for _, p := range problems {
				if p.Field == c.field && strings.Contains(p.Problem, c.want) && strings.Contains(p.Fix, c.fix) {
					return
				}
			}
			t.Fatalf("want %s: %q (fix %q); got %v", c.field, c.want, c.fix, problems)
		})
	}
}

func panel(m map[string]any, i int) map[string]any { return m["panels"].([]any)[i].(map[string]any) }
func command(m map[string]any, i int) map[string]any {
	return m["commands"].([]any)[i].(map[string]any)
}
func action(m map[string]any, name string) map[string]any {
	return m["actions"].(map[string]any)[name].(map[string]any)
}

func TestTheCheckReadsBrokenFiles(t *testing.T) {
	dir := t.TempDir()
	writeExtension(t, dir, "{\n  \"forge_dash_extension\": 1,\n  \"id\": \"x\"\n  \"name\": \"y\"\n}")
	_, problems := CheckDir(dir)
	if len(problems) != 1 || problems[0].Line != 3 || !strings.Contains(problems[0].Problem, "a comma is missing") {
		t.Fatalf("got %v", problems)
	}
	// The mistakes a hand makes most are said in words, each with what to do.
	const plain = `{"forge_dash_extension": 1, "id": "xy", "name": "y"}`
	for text, want := range map[string]string{
		"":                               "forge-extension.json: it is empty",
		"{\n  \"id\": \"xy\",\n}\n":      "forge-extension.json:2: it is not JSON: a comma stands before the closing } (take that comma out)",
		"// mine\n" + plain:              "forge-extension.json:1: it is not JSON: it has a comment, and JSON takes none (take the comment out)",
		"{\n  'id': 1\n}":                `forge-extension.json:2: it is not JSON: ' stands where a text begins (write every text and name between " and ")`,
		"{\n  \"id\": 1\n  \"name\": 2}": "forge-extension.json:2: it is not JSON: a comma is missing (put a comma at the end of the line)",
		"\xff\xfe{\x00}\x00":             "forge-extension.json: it is written in UTF-16 (save it as UTF-8)",
	} {
		writeExtension(t, dir, text)
		if _, problems := CheckDir(dir); len(problems) != 1 || problems[0].String() != want {
			t.Errorf("%q: %v, want %s", text, problems, want)
		}
	}
	// What an editor puts in front of a UTF-8 file is not a mistake.
	writeExtension(t, dir, "\xef\xbb\xbf"+plain)
	if m, problems := CheckDir(dir); m == nil || len(problems) != 0 {
		t.Errorf("with a byte order mark: %v", problems)
	}
	// A name that stands twice would count once, and not where one reads it.
	writeExtension(t, dir, `{"forge_dash_extension": 1, "id": "xy", "name": "y", "permissions": {"runs": "read"}, "panels": [
		{"id": "a", "title": "A", "page": "index.html"}, {"id": "b", "title": "B", "id": "c", "page": "index.html"}], "permissions": {}}`, "index.html")
	_, problems = CheckDir(dir)
	var fields []string
	for _, p := range problems {
		if strings.Contains(p.Problem, "more than once") {
			fields = append(fields, p.Field)
		}
	}
	if strings.Join(fields, " ") != "/panels/1/id /permissions" {
		t.Errorf("what stands twice: %v", problems)
	}
	writeExtension(t, dir, `{"forge_dash_extension": 0, "id": "xy", "name": "y"}`)
	if _, problems := CheckDir(dir); len(problems) != 1 || problems[0].Newer || !strings.Contains(problems[0].Problem, fmt.Sprintf("takes version 1 to %d of", Version)) {
		t.Fatalf("got %v", problems)
	}
	// Of one for a newer app only that is said: what else it holds is nothing this app could judge.
	writeExtension(t, dir, fmt.Sprintf(`{"forge_dash_extension": %d, "id": "xy", "name": "y", "holograms": []}`, Version+1))
	if _, problems := CheckDir(dir); len(problems) != 1 || !problems[0].Newer || !strings.Contains(problems[0].String(), "made for a newer forge") ||
		!strings.Contains(problems[0].Fix, fmt.Sprintf("write the manifest for version 1 to %d", Version)) {
		t.Fatalf("got %v", problems)
	}
	// Each version up to the newest is taken, and an extension that needs nothing new stays at the first.
	for _, v := range []int{1, Version} {
		writeExtension(t, dir, fmt.Sprintf(`{"forge_dash_extension": %d, "id": "xy", "name": "y"}`, v))
		if m, problems := CheckDir(dir); len(problems) != 0 || m.Version != v {
			t.Fatalf("version %d: %v", v, problems)
		}
	}
	empty := t.TempDir()
	if _, problems := CheckDir(empty); len(problems) != 1 || !strings.Contains(problems[0].Fix, "forge dash ext new") {
		t.Fatalf("got %v", problems)
	}
	writeExtension(t, dir, `{"forge_dash_extension": 1, "id": "xy", "name": "`+strings.Repeat("a", MaxManifest)+`"}`)
	if _, problems := CheckDir(dir); len(problems) != 1 || !strings.Contains(problems[0].Problem, "over 256 KB") {
		t.Fatalf("got %v", problems)
	}
}

func TestAPageLinkedOutsideTheFolderIsAProblem(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("symbolic links need a privilege on Windows")
	}
	outside := filepath.Join(t.TempDir(), "secret.html")
	if err := os.WriteFile(outside, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	writeExtension(t, dir, `{"forge_dash_extension": 1, "id": "xy", "name": "y", "panels": [{"id": "a", "title": "A", "page": "a.html"}]}`)
	if err := os.Symlink(outside, filepath.Join(dir, "a.html")); err != nil {
		t.Fatal(err)
	}
	_, problems := CheckDir(dir)
	if len(problems) != 1 || !strings.Contains(problems[0].Problem, "outside the folder") {
		t.Fatalf("got %v", problems)
	}
}

type lab struct {
	t       *testing.T
	config  string
	project string
	m       *Manager
	told    []List
}

func newLab(t *testing.T, builtIn fstest.MapFS) *lab {
	l := &lab{t: t, config: t.TempDir(), project: t.TempDir()}
	prefs := filepath.Join(l.config, "prefs.json")
	opts := Options{Dir: Dir(prefs), Consent: ConsentPath(prefs), Publish: func(list List) { l.told = append(l.told, list) },
		Now: func() time.Time { return time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC) }}
	if builtIn != nil {
		opts.BuiltIn = builtIn
	}
	m, note := Open(opts)
	if note != "" {
		t.Fatal(note)
	}
	t.Cleanup(m.Close)
	l.m = m
	return l
}

func (l *lab) one(key, project string) Extension {
	l.t.Helper()
	e, ok := l.m.Find(key, project)
	if !ok {
		l.t.Fatalf("no extension %s in %+v", key, l.m.List(project))
	}
	return e
}

func TestNothingIsOnWithoutConsent(t *testing.T) {
	builtIn := fstest.MapFS{
		"ci/" + ManifestName: {Data: []byte(`{"forge_dash_extension": 1, "id": "ci", "name": "CI", "panels": [{"id": "runs", "title": "Runs", "page": "runs.html"}]}`)},
		"ci/runs.html":       {Data: []byte("<!doctype html>")},
	}
	l := newLab(t, builtIn)
	writeExtension(t, filepath.Join(l.m.Folder(), "github"), good, goodFiles...)
	writeExtension(t, filepath.Join(l.project, ProjectFolder, "board"), `{"forge_dash_extension": 1, "id": "board", "name": "Board"}`)
	list := l.m.List(l.project)
	if len(list.Extensions) != 3 {
		t.Fatalf("found %+v", list.Extensions)
	}
	want := map[string]string{"built-in:ci": TrustBuiltIn, "user:github": TrustFolder,
		"project:" + filepath.Join(l.project, ProjectFolder, "board"): TrustFolder}
	for _, e := range list.Extensions {
		if trust, ok := want[e.Key]; !ok || e.Trust != trust {
			t.Errorf("%s: trust %s", e.Key, e.Trust)
		}
		if e.State != StateConsent || e.On() || len(e.Problems) > 0 {
			t.Errorf("%s: state %s, problems %v", e.Key, e.State, e.Problems)
		}
	}
	// Without a project, a project's own are not listed.
	if got := len(l.m.List("").Extensions); got != 2 {
		t.Fatalf("listed %d without a project", got)
	}
	if _, err := os.Stat(ConsentPath(filepath.Join(l.config, "prefs.json"))); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("listing wrote the consent file")
	}
}

func TestConsentFollowsWhatTheExtensionAsks(t *testing.T) {
	l := newLab(t, nil)
	dir := filepath.Join(l.m.Folder(), "github")
	writeExtension(t, dir, good, goodFiles...)
	e := l.one("user:github", "")
	if _, err := l.m.SetOn(e.Key, "", true); !errors.Is(err, ErrNoConsent) {
		t.Fatalf("turned on without consent: %v", err)
	}
	if _, err := l.m.Allow(e.Key, "", "sha256-of-something-else"); !errors.Is(err, ErrStale) {
		t.Fatalf("allowed with another card's digest: %v", err)
	}
	e, err := l.m.Allow(e.Key, "", e.Digest)
	if err != nil || e.State != StateOn {
		t.Fatalf("allow: %v, %s", err, e.State)
	}
	info, err := os.Stat(ConsentPath(filepath.Join(l.config, "prefs.json")))
	if err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Fatalf("consent file mode %v", info.Mode())
	}
	// A new file that asks nothing new keeps it on, and says the files changed.
	if err := os.WriteFile(filepath.Join(dir, "prs.html"), []byte("<!doctype html>new"), 0o644); err != nil {
		t.Fatal(err)
	}
	if e = l.one("user:github", ""); e.State != StateOn || !e.FilesChanged {
		t.Fatalf("after a page change: %s, files changed %v", e.State, e.FilesChanged)
	}
	// A new host turns it off until the new card is accepted, and the card can show what was allowed.
	writeExtension(t, dir, strings.Replace(good, `"hosts": ["api.github.com"]`, `"hosts": ["api.github.com", "example.com"]`, 1))
	e = l.one("user:github", "")
	if e.State != StateChanged || e.On() || !strings.Contains(string(e.Asks), "example.com") || strings.Contains(string(e.Allowed), "example.com") {
		t.Fatalf("after a new host: %s asks %s allowed %s", e.State, e.Asks, e.Allowed)
	}
	if _, err := l.m.SetOn(e.Key, "", true); !errors.Is(err, ErrStale) {
		t.Fatalf("turned on a changed extension: %v", err)
	}
	if e, err = l.m.Allow(e.Key, "", e.Digest); err != nil || e.State != StateOn {
		t.Fatalf("allow the host: %v %s", err, e.State)
	}
	// So does a new trigger, and a control.
	writeExtension(t, dir, strings.Replace(strings.Replace(good, `"title": "Show the pull request"}]`, `"title": "Show the pull request"}, {"event": "task.failed", "act": "pr-view", "fields": {"number": "7"}, "title": "Again"}]`, 1),
		`"hosts": ["api.github.com"]`, `"hosts": ["api.github.com", "example.com"]`, 1))
	if e = l.one("user:github", ""); e.State != StateChanged || !strings.Contains(string(e.Asks), "task.failed") {
		t.Fatalf("after a new trigger: %s", e.State)
	}
	if e, err = l.m.Allow(e.Key, "", e.Digest); err != nil || e.State != StateOn || len(e.Allowed) != 0 {
		t.Fatalf("allow again: %v %s", err, e.State)
	}
	if e, err = l.m.SetOn(e.Key, "", false); err != nil || e.State != StateOff {
		t.Fatalf("off: %v %s", err, e.State)
	}
	// The consent outlives the app.
	reopened, note := Open(l.m.opts)
	if note != "" {
		t.Fatal(note)
	}
	if e, _ := reopened.Find("user:github", ""); e.State != StateOff {
		t.Fatalf("after reopening: %s", e.State)
	}
	// A broken one cannot be allowed.
	writeExtension(t, dir, `{"forge_dash_extension": 1, "id": "github", "name": "x", "nope": 1}`)
	e = l.one("user:github", "")
	if _, err := l.m.Allow(e.Key, "", e.Digest); !errors.Is(err, ErrProblems) || e.State != StateProblems {
		t.Fatalf("allowed with problems: %v %s", err, e.State)
	}
}

// What a page follows ends as its extension is turned off, so one that was off for a blink has other pages after it.
func TestAnExtensionThatIsBackOnHasAnotherAddress(t *testing.T) {
	l := newLab(t, nil)
	writeExtension(t, filepath.Join(l.m.Folder(), "github"), good, goodFiles...)
	e := l.one("user:github", "")
	was, err := l.m.Allow(e.Key, "", e.Digest)
	if err != nil || was.Frame == "" {
		t.Fatalf("allowed: %v %q", err, was.Frame)
	}
	if e = l.one(e.Key, l.project); e.Frame != was.Frame {
		t.Fatalf("on, it had %s, and then %s", was.Frame, e.Frame)
	}
	if e, err = l.m.SetOn(e.Key, "", false); err != nil || e.Frame != "" {
		t.Fatalf("off: %v %q", err, e.Frame)
	}
	if e, err = l.m.SetOn(e.Key, "", true); err != nil || e.Frame == "" {
		t.Fatalf("on again: %v %q", err, e.Frame)
	}
	served := func(frame string) bool {
		_, ok := l.m.Frame(e.ID, strings.Split(frame, "/")[3])
		return ok
	}
	if served(was.Frame) || !served(e.Frame) {
		t.Fatalf("the address of before is served %v, the one of now %v", served(was.Frame), served(e.Frame))
	}
}

func TestAProjectsConsentIsForThatClone(t *testing.T) {
	l := newLab(t, nil)
	other := t.TempDir()
	for _, root := range []string{l.project, other} {
		writeExtension(t, filepath.Join(root, ProjectFolder, "board"), `{"forge_dash_extension": 1, "id": "board", "name": "Board"}`)
	}
	key := "project:" + filepath.Join(l.project, ProjectFolder, "board")
	e := l.one(key, l.project)
	if _, err := l.m.Allow(key, l.project, e.Digest); err != nil {
		t.Fatal(err)
	}
	for _, e := range l.m.List(other).Extensions {
		if e.State != StateConsent {
			t.Fatalf("another clone is %s", e.State)
		}
	}
}

// A host of its own keeps an extension's pages apart from those of every other, one with the same id in another project
// too, whatever a valid id is.
func TestEachExtensionHasAHostOfItsOwn(t *testing.T) {
	l := newLab(t, nil)
	const id = "xn--an-id-as-long-as-one-may-be0"
	label := regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$`)
	hosts := map[string]bool{}
	for _, root := range []string{l.project, t.TempDir()} {
		dir := filepath.Join(root, ProjectFolder, id)
		writeExtension(t, dir, `{"forge_dash_extension": 1, "id": "`+id+`", "name": "Long"}`)
		e := l.one("project:"+dir, root)
		if e.Host != "" || len(e.Problems) != 0 {
			t.Fatalf("before it is on: %q %v", e.Host, e.Problems)
		}
		e, err := l.m.Allow(e.Key, root, e.Digest)
		if err != nil {
			t.Fatal(err)
		}
		if !label.MatchString(e.Host) || e.Host[2:4] == "--" {
			t.Errorf("%q is no name of a host", e.Host)
		}
		hosts[e.Host] = true
	}
	if len(hosts) != 2 {
		t.Errorf("two extensions share a host: %v", hosts)
	}
}

func TestTheFirstOfAnIDWins(t *testing.T) {
	l := newLab(t, nil)
	writeExtension(t, filepath.Join(l.m.Folder(), "github"), good, goodFiles...)
	dev := t.TempDir()
	writeExtension(t, dev, good, goodFiles...)
	if _, err := l.m.AddDev(dev); err != nil {
		t.Fatal(err)
	}
	list := l.m.List("")
	if len(list.Extensions) != 2 || list.Extensions[0].Source != SourceDev || list.Extensions[0].State != StateConsent {
		t.Fatalf("got %+v", list.Extensions)
	}
	// The installed one stands back for the copy being written, which is no mistake of its own.
	installed := list.Extensions[1]
	if installed.State != StateReplaced || installed.ReplacedBy != list.Extensions[0].Key || len(installed.Problems) != 0 {
		t.Fatalf("second: %s %v", installed.State, installed.Problems)
	}
	if _, err := l.m.Allow(installed.Key, "", installed.Digest); !errors.Is(err, ErrReplaced) {
		t.Errorf("allowed while it stands back: %v", err)
	}
	l.m.DropDev(dev)
	if list := l.m.List(""); len(list.Extensions) != 1 || list.Extensions[0].State != StateConsent {
		t.Fatalf("after dropping: %+v", list.Extensions)
	}
	// Two that are both installed cannot both have it: the second says so.
	writeExtension(t, filepath.Join(l.m.Folder(), "github-2"), good, goodFiles...)
	if second := l.m.List("").Extensions[1]; second.State != StateProblems || !strings.Contains(second.Problems[0].Problem, `another extension has the id "github"`) {
		t.Fatalf("two installed: %s %v", second.State, second.Problems)
	}
}

func TestRemoveDeletesOnlyTheExtensionsFolders(t *testing.T) {
	l := newLab(t, fstest.MapFS{"ci/" + ManifestName: {Data: []byte(`{"forge_dash_extension": 1, "id": "ci", "name": "CI"}`)}})
	dir := filepath.Join(l.m.Folder(), "github")
	writeExtension(t, dir, good, goodFiles...)
	e := l.one("user:github", "")
	if _, err := l.m.Allow(e.Key, "", e.Digest); err != nil {
		t.Fatal(err)
	}
	if err := l.m.Remove("built-in:ci"); !errors.Is(err, ErrNotRemoved) {
		t.Fatalf("removed a built-in one: %v", err)
	}
	if err := l.m.Remove("user:github"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("the folder is still there")
	}
	data, _ := os.ReadFile(ConsentPath(filepath.Join(l.config, "prefs.json")))
	if strings.Contains(string(data), "user:github") {
		t.Fatalf("the consent is still there: %s", data)
	}
	if runtime.GOOS == "windows" {
		return
	}
	// A linked folder loses only its link.
	mine := t.TempDir()
	writeExtension(t, mine, good, goodFiles...)
	if err := os.Symlink(mine, filepath.Join(l.m.Folder(), "mine")); err != nil {
		t.Fatal(err)
	}
	if err := l.m.Remove("user:mine"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(mine, ManifestName)); err != nil {
		t.Fatal("the linked folder's files went too")
	}
}

func TestABrokenConsentFileTurnsEverythingOff(t *testing.T) {
	config := t.TempDir()
	prefs := filepath.Join(config, "prefs.json")
	if err := os.WriteFile(ConsentPath(prefs), []byte("{nope"), 0o600); err != nil {
		t.Fatal(err)
	}
	m, note := Open(Options{Dir: Dir(prefs), Consent: ConsentPath(prefs)})
	if !strings.Contains(note, "moved to") || len(m.consent) != 0 {
		t.Fatalf("note %q", note)
	}
}

func TestTheListGoesOutOnlyWhenItChanges(t *testing.T) {
	l := newLab(t, nil)
	if data, _ := json.Marshal(l.m.List("")); !strings.Contains(string(data), `"extensions":[]`) {
		t.Fatalf("an empty list is not a list: %s", data)
	}
	l.m.publish()
	l.m.publish()
	if len(l.told) != 1 {
		t.Fatalf("told %d times", len(l.told))
	}
	writeExtension(t, filepath.Join(l.m.Folder(), "hi"), `{"forge_dash_extension": 1, "id": "hi", "name": "Hi"}`)
	l.m.publish()
	if len(l.told) != 2 || len(l.told[1].Extensions) != 1 {
		t.Fatalf("told %+v", l.told)
	}
}
