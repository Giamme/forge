package extensions

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
)

func TestIDFor(t *testing.T) {
	for name, want := range map[string]string{
		"GitHub viewer":          "github-viewer",
		"pr-board":               "pr-board",
		"  CI & workflows! ":     "ci-workflows",
		"3D board":               "d-board",
		"x":                      "",
		"日本":                     "",
		"Attività":               "attivita",
		"Über Straßen ☕ Œuvre":   "uber-strassen-oeuvre",
		"Cafe\u0301":             "cafe",
		strings.Repeat("ab", 40): strings.Repeat("ab", 16),
	} {
		if got := IDFor(name); got != want {
			t.Errorf("IDFor(%q) = %q, want %q", name, got, want)
		}
	}
}

func TestNewWritesAStarterThatPassesTheCheck(t *testing.T) {
	dir := t.TempDir()
	to, files, err := New(dir, `Tom's "<b>PR</b>" board`, "")
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(to) != "tom-s-b-pr-b-board" {
		t.Fatalf("folder %s", to)
	}
	slices.Sort(files)
	if !reflect.DeepEqual(files, []string{"README.md", "forge-extension.json", "index.html", "main.js", "style.css"}) {
		t.Fatalf("files %v", files)
	}
	m, problems := Check(os.DirFS(to), to)
	if len(problems) > 0 || m == nil {
		t.Fatalf("the starter has problems: %v", problems)
	}
	if m.Name != `Tom's "<b>PR</b>" board` || m.ID != "tom-s-b-pr-b-board" {
		t.Fatalf("manifest %q %q", m.ID, m.Name)
	}
	if len(m.Actions) != 2 || m.Actions["commits"].Changes || m.Actions["commit"].Changes || m.Permissions.Runs != RunsRead {
		t.Fatalf("two actions that read, and runs: %+v", m)
	}
	if w := Warnings(os.DirFS(to), m); len(w) > 0 {
		t.Fatalf("the starter has warnings: %v", w)
	}
	page, _ := os.ReadFile(filepath.Join(to, "index.html"))
	if strings.Contains(string(page), "<b>") || !strings.Contains(string(page), "&lt;b&gt;PR") {
		t.Fatalf("the name is not escaped in the page: %s", page)
	}

	// A plain id becomes its name; a folder that is there is left alone.
	to, _, err = New(dir, "ci-runs", "panel")
	if err != nil {
		t.Fatal(err)
	}
	if m, _ := Check(os.DirFS(to), to); m == nil || m.Name != "Ci runs" {
		t.Fatalf("name from an id: %+v", m)
	}
	if _, _, err := New(dir, "ci-runs", "panel"); !errors.Is(err, ErrExists) {
		t.Fatalf("a second new: %v", err)
	}
	for _, bad := range []string{"", "x", "two\nlines", strings.Repeat("n", 61)} {
		if _, _, err := New(dir, bad, ""); err == nil {
			t.Errorf("New(%q) passed", bad)
		}
	}
}

// The starter of an app passes the check as it is, whatever the name, and shows what an app may be: a page
// of its own, a background page that answers tools and marks, and a chat whose agent and skill are there.
func TestNewWritesAnAppThatPassesTheCheck(t *testing.T) {
	dir := t.TempDir()
	to, files, err := New(dir, `Tom's "<b>notes</b>"`, "app")
	if err != nil {
		t.Fatal(err)
	}
	slices.Sort(files)
	if !reflect.DeepEqual(files, []string{"README.md", "agents/writer.md", "background.html", "background.js", "forge-extension.json", "index.html", "main.js", "notes.js", "skills/tom-s-b-notes-b/SKILL.md", "skills/writing/SKILL.md", "style.css"}) {
		t.Fatalf("files %v", files)
	}
	m, problems := Check(os.DirFS(to), to)
	if len(problems) > 0 || m == nil {
		t.Fatalf("the starter has problems: %v", problems)
	}
	if w := Warnings(os.DirFS(to), m); len(w) > 0 {
		t.Fatalf("the starter has warnings: %v", w)
	}
	if m.App == nil || m.App.Open != m.Panels[0].ID || !slices.Equal(m.App.Detail, []string{m.Chats[0].ID}) {
		t.Fatalf("the app %+v", m.App)
	}
	// Every tool the manifest offers, and the piece with a state, has its handler.
	background, _ := os.ReadFile(filepath.Join(to, "background.js"))
	for name, tool := range m.Tools {
		if tool.Handler != HandlerPage || !strings.Contains(string(background), "\n  "+name+": async (") {
			t.Errorf("the tool %s: %+v", name, tool)
		}
	}
	if !strings.Contains(string(background), "forge.pieces.handle('noted'") {
		t.Error("the background page says nothing for the mark")
	}
	// The skill is called as its chat's AI sees it.
	agent, _ := os.ReadFile(filepath.Join(to, m.Agents["writer"].File))
	if !strings.Contains(string(agent), "`"+m.ID+"-writing`") {
		t.Errorf("the agent's skill: %s", agent)
	}
	for _, name := range files {
		if text, _ := os.ReadFile(filepath.Join(to, name)); strings.Contains(string(text), "__ID__") || strings.Contains(string(text), "__NAME__") {
			t.Errorf("%s has a blank left to fill", name)
		}
	}

	if _, _, err := New(dir, "other", "game"); err == nil || !strings.Contains(err.Error(), "panel or app") {
		t.Fatalf("a starter there is none of: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "other")); err == nil {
		t.Fatal("it left a folder")
	}
}

// The schema `forge dash ext schema` prints is the code's own: the manifest's schema the check reads,
// the method table the broker reads, the slots, and the kit's elements as elements.js defines them.
func TestSchemaTextIsTheCodesOwn(t *testing.T) {
	var got struct {
		Version  int             `json:"forge_dash_extension"`
		Manifest json.RawMessage `json:"manifest"`
		Bridge   API             `json:"bridge"`
		Kit      struct {
			Components []struct {
				Tag        string            `json:"tag"`
				About      string            `json:"about"`
				Attributes map[string]string `json:"attributes"`
				Example    string            `json:"example"`
			} `json:"components"`
		} `json:"kit"`
		Icons string `json:"icons"`
		Slots []Slot `json:"slots"`
	}
	if err := json.Unmarshal(SchemaText(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Version != Version {
		t.Fatalf("version %d", got.Version)
	}
	var a, b any
	_ = json.Unmarshal(got.Manifest, &a)
	_ = json.Unmarshal(SchemaJSON, &b)
	if !reflect.DeepEqual(a, b) {
		t.Fatal("the manifest's schema is not schema.json")
	}
	if !reflect.DeepEqual(got.Bridge, Bridge) {
		t.Fatal("the bridge is not the broker's method table")
	}
	if !reflect.DeepEqual(got.Slots, Slots) {
		t.Fatal("the slots are not the check's own")
	}
	if icons := strings.Fields(got.Icons); len(icons) < 300 || !slices.Contains(icons, "layers") || !slices.IsSorted(icons) {
		t.Fatalf("icons: %q", got.Icons)
	}
	var defined []string
	for _, name := range []string{"elements.js", "controls.js", "ramp.js"} {
		source, err := os.ReadFile(filepath.Join("kit", name))
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range regexp.MustCompile(`\bdefine\(\s*'(fd-[a-z-]+)'`).FindAllStringSubmatch(string(source), -1) {
			defined = append(defined, m[1])
		}
	}
	var listed []string
	for _, c := range got.Kit.Components {
		listed = append(listed, c.Tag)
		if c.About == "" || !strings.HasPrefix(c.Example, "<"+c.Tag) {
			t.Errorf("%s: about and an example of itself", c.Tag)
		}
	}
	slices.Sort(defined)
	slices.Sort(listed)
	if len(defined) != 29 || !reflect.DeepEqual(defined, listed) {
		t.Fatalf("elements.js, controls.js and ramp.js define %v, components.json lists %v", defined, listed)
	}
}

func TestInstallCopiesACheckedExtension(t *testing.T) {
	from, _, err := New(t.TempDir(), "board", "")
	if err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(from, ".env"), []byte("SECRET=1"), 0o600)
	_ = os.MkdirAll(filepath.Join(from, ".git"), 0o700)
	_ = os.WriteFile(filepath.Join(from, ".git", "HEAD"), []byte("ref"), 0o600)
	links := runtime.GOOS != "windows"
	if links {
		_ = os.Symlink("/etc/passwd", filepath.Join(from, "passwd"))
	}
	dir := filepath.Join(t.TempDir(), "extensions")
	done, problems, err := Install(from, dir, false)
	if err != nil || len(problems) > 0 {
		t.Fatalf("install: %v %v", err, problems)
	}
	if done.ID != "board" || done.Key != "user:board" || done.Files != 5 || done.Dir != filepath.Join(dir, "board") {
		t.Fatalf("installed %+v", done)
	}
	want := []string{".env", ".git"}
	if links {
		want = append(want, "passwd")
	}
	slices.Sort(done.Skipped)
	if !reflect.DeepEqual(done.Skipped, want) {
		t.Fatalf("skipped %v", done.Skipped)
	}
	for _, gone := range []string{".env", ".git", "passwd"} {
		if _, err := os.Lstat(filepath.Join(done.Dir, gone)); err == nil {
			t.Errorf("%s was copied", gone)
		}
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 {
		t.Fatalf("the folder holds more than the extension: %v", entries)
	}

	if _, _, err := Install(from, dir, false); !errors.Is(err, ErrInstalled) {
		t.Fatalf("a second install: %v", err)
	}
	_ = os.WriteFile(filepath.Join(from, "more.js"), []byte("//"), 0o600)
	done, _, err = Install(from, dir, true)
	if err != nil || !done.Replaced || done.Files != 6 {
		t.Fatalf("replace: %v %+v", err, done)
	}
	if _, _, err := Install(done.Dir, dir, true); err == nil {
		t.Fatal("an extension replaced itself")
	}

	_ = os.WriteFile(filepath.Join(from, ManifestName), []byte(`{"forge_dash_extension": 1, "id": "board"}`), 0o600)
	if _, problems, err := Install(from, dir, true); !errors.Is(err, ErrHasProblems) || len(problems) == 0 {
		t.Fatalf("a broken one: %v %v", err, problems)
	}
	if _, err := os.Stat(filepath.Join(dir, "board", "more.js")); err != nil {
		t.Fatal("a broken one replaced the installed one")
	}
}

func TestWarningsReadThePagesCode(t *testing.T) {
	dir := t.TempDir()
	write := func(name, text string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write(ManifestName, `{"forge_dash_extension": 1, "id": "probe", "name": "Probe",
		"panels": [{"id": "main", "title": "Probe", "page": "index.html"}],
		"permissions": {"hosts": ["api.github.com"], "programs": ["gh"]}}`)
	write("index.html", `<script type="module" src="main.js"></script>`)
	write("main.js", "import { forge } from './~kit/forge-kit.js'\n\nawait forge.ui.notify({title: 'x'})\nforge.on('runs.changed', () => {})\nforge.ui.openUrl({url: 'https://x'})\n")
	m, problems := Check(os.DirFS(dir), dir)
	if m == nil {
		t.Fatalf("no manifest: %v", problems)
	}
	// A program no action runs is a problem: the card would name it for nothing.
	if len(problems) != 1 || problems[0].Field != "/permissions/programs/0" {
		t.Fatalf("problems %v", problems)
	}
	var got []string
	for _, w := range Warnings(os.DirFS(dir), m) {
		got = append(got, w.String())
	}
	want := []string{
		`forge-extension.json /permissions/hosts: it asks for hosts, and no page or script seems to use it (remove it, so the consent card does not ask for it for nothing)`,
		`main.js:3: it calls ui.notify, which needs the notify permission the manifest does not ask for (add "notify": true to permissions)`,
		`main.js:4: it listens for runs.changed, which needs the runs permission the manifest does not ask for (add "runs": "read" to permissions)`,
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("warnings:\n%s", strings.Join(got, "\n"))
	}
}

// A chat's agent only reads: what its skill asks for beyond that is refused or does not run, which the
// author of the skill sees nowhere else.
func TestWarningsNameWhatASkillDoesNotGetInAChat(t *testing.T) {
	files := fstest.MapFS{
		ManifestName: {Data: []byte(`{"forge_dash_extension": 1, "id": "probe", "name": "Probe",
			"panels": [{"id": "main", "title": "Probe", "page": "index.html"}],
			"agents": {
				"writer": {"title": "Writer", "file": "writer.md", "skills": ["skills/writing", "skills/plain"]},
				"reader": {"title": "Reader", "file": "writer.md", "skills": ["skills/writing"]}
			},
			"chats": [
				{"id": "writer", "title": "Write", "agent": "writer"},
				{"id": "reader", "title": "Read", "agent": "reader"}
			]}`)},
		"index.html": {Data: []byte("<!doctype html>")},
		"writer.md":  {Data: []byte("Write.")},
		"skills/writing/SKILL.md": {Data: []byte("---\r\nname: writing\r\nallowed-tools: Bash(git *)\r\nhooks:\r\n  Stop: []\r\n---\r\n" +
			"What changed: !`git diff`\r\n```!\r\ngit log\r\n```\r\nWell!`done`\r\n")},
		"skills/plain/SKILL.md": {Data: []byte("---\nname: plain\ndescription: On hooks\n---\nallowed-tools: none here\n\n    `!important` in CSS\n")},
	}
	m, problems := Check(files, "")
	if len(problems) > 0 {
		t.Fatalf("problems %v", problems)
	}
	var got []string
	for _, w := range Warnings(files, m) {
		got = append(got, fmt.Sprintf("%s:%d %s", w.File, w.Line, strings.Join(strings.Fields(w.Problem)[:4], " ")))
	}
	want := []string{
		"skills/writing/SKILL.md:3 a skill with allowed-tools", "skills/writing/SKILL.md:4 a skill with hooks",
		"skills/writing/SKILL.md:7 the command in this", "skills/writing/SKILL.md:8 the command in this",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("warnings:\n%s", strings.Join(got, "\n"))
	}
}

// An icon the app has none for is a warning, with the names near it: the app draws a puzzle piece there.
func TestWarningsNameTheIconsThatAreNotThere(t *testing.T) {
	dir := t.TempDir()
	for name, text := range map[string]string{
		ManifestName: `{"forge_dash_extension": 1, "id": "probe", "name": "Probe",
			"app": {"icon": "ship", "open": "main"},
			"panels": [
				{"id": "main", "title": "Probe", "page": "index.html", "role": "main", "icon": "pull-request"},
				{"id": "side", "title": "Side", "page": "index.html", "role": "detail", "icon": "git-octopus"},
				{"id": "own", "title": "Own", "page": "index.html", "role": "detail", "icon": "mark.svg"}
			],
			"pieces": [{"id": "key", "slot": "app.header", "kind": "key", "title": "Open", "icon": "zzz", "open": "side"}]}`,
		"index.html": `<p>Probe</p>`,
		"mark.svg":   `<svg xmlns="http://www.w3.org/2000/svg"/>`,
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	m, problems := Check(os.DirFS(dir), dir)
	if m == nil || len(problems) != 0 {
		t.Fatalf("problems %v", problems)
	}
	got := map[string]string{}
	for _, w := range Warnings(os.DirFS(dir), m) {
		got[w.Field] = w.Problem + " | " + w.Fix
	}
	if len(got) != 2 || !strings.Contains(got["/panels/1/icon"], `"git-octopus" | there is git-branch, `) || !strings.HasPrefix(got["/pieces/0/icon"], `there is no icon named "zzz" | forge dash ext schema`) {
		t.Fatalf("warnings %v", got)
	}
}
