package extensions

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
)

// The parts that make an extension an app of its own (round 2, contracts 6 to 8, 10 and 11): what the
// check reads in them, and that they are in what the user accepts.

const studio = `{"forge_dash_extension": 1, "id": "studio", "name": "Studio",
  "capabilities": ["wasm", "workers"],
  "app": {"icon": "palette", "open": "canvas", "detail": ["designer", "inspect"], "drawer": ["notes"], "detail_open": true},
  "panels": [
    {"id": "canvas", "title": "Canvas", "page": "index.html", "role": "main"},
    {"id": "inspect", "title": "Inspect", "page": "index.html", "role": "detail"},
    {"id": "notes", "title": "Notes", "page": "index.html", "role": "stream"}],
  "background": "background.html",
  "permissions": {"programs": ["git"], "folders": ["design"]},
  "actions": {"log": {"title": "Read the history", "run": ["git", "log", "-n", "{count}"], "fields": {"count": {"pattern": "^[0-9]{1,3}$"}}}},
  "tools": {
    "history": {"action": "log", "description": "Read the history.", "fields": {"count": "How many commits"}},
    "add_frame": {"handler": "page", "title": "Add a frame", "description": "Put a new frame on the page.", "changes": "document", "timeout": 60,
      "input": {"type": "object", "required": ["name"], "additionalProperties": false, "properties": {
        "name": {"type": "string", "minLength": 1, "maxLength": 60, "description": "Its name"},
        "width": {"type": "integer", "minimum": 1, "default": 390}}}},
    "read_page": {"handler": "page", "description": "Read the page as text."}},
  "agents": {"designer": {"title": "Designer", "about": "Draws with you", "file": "agents/designer.md", "skills": ["skills/design"]}},
  "chats": [{"id": "designer", "title": "Designer", "agent": "designer", "tools": ["add_frame", "read_page"], "starters": ["Draw a login page"]}],
  "pieces": [
    {"id": "open", "slot": "run.header", "kind": "key", "title": "Open in Studio", "icon": "palette", "open": "canvas"},
    {"id": "count", "slot": "project.row", "kind": "mark", "title": "Pages"}],
  "models": [{"id": "tiny", "title": "Tiny", "license": "MIT", "needs": ["gpu"], "files": [
    {"path": "config.json"},
    {"path": "tiny.onnx", "url": "https://models.example.com/tiny.onnx", "size": 12,
     "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}]}]}`

var studioFiles = []string{"index.html", "background.html", "agents/designer.md", "skills/design/SKILL.md", "config.json"}

func studioFS(manifest string) fstest.MapFS {
	fsys := fsWith(manifest)
	for _, name := range studioFiles {
		fsys[name] = &fstest.MapFile{Data: []byte("x")}
	}
	return fsys
}

func TestTheCheckReadsAnApp(t *testing.T) {
	m, problems := Check(studioFS(studio), "")
	if len(problems) > 0 {
		t.Fatalf("problems: %v", problems)
	}
	if !m.Can(CapWasm) || !m.Can(CapWorkers) || m.Can(CapFullscreen) {
		t.Fatalf("capabilities %v", m.Capabilities)
	}
	if m.App == nil || m.App.Open != "canvas" || !m.App.DetailOpen || len(m.App.Detail) != 2 {
		t.Fatalf("app %+v", m.App)
	}
	if got := m.ChatTools("designer"); len(got) != 2 {
		t.Fatalf("the chat's tools: %v", got)
	}
	if model, ok := m.ModelNamed("tiny"); !ok || model.Bytes() != 12 || len(model.Hosts()) != 1 || model.Hosts()[0] != "models.example.com" {
		t.Fatalf("the model: %+v", model)
	}
}

func TestTheCheckSaysWhatIsWrongInAnApp(t *testing.T) {
	change := func(old, new string) string {
		if !strings.Contains(studio, old) {
			t.Fatalf("the manifest has no %s", old)
		}
		return strings.Replace(studio, old, new, 1)
	}
	for _, c := range []struct{ manifest, want string }{
		{change(`"open": "canvas", "detail"`, `"open": "inspect", "detail"`), `/app/open: the panel "inspect" is not the page's main one`},
		{change(`"open": "canvas", "detail"`, `"open": "gone", "detail"`), `/app/open: there is no panel "gone" in this extension`},
		{change(`"open": "canvas", "detail"`, `"open": "canvas", "opens": ["svg"], "detail"`), `/app/opens/0: it opens .svg files and may not read them`},
		{change(`"open": "canvas", "detail"`, `"open": "canvas", "opens": ["js"], "detail"`), `/app/opens/0`},
		{change(`["designer", "inspect"]`, `["designer", "gone"]`), `/app/detail/1: there is no panel or chat "gone" in this extension`},
		{change(`"drawer": ["notes"]`, `"drawer": ["inspect"]`), `/app/drawer/0: "inspect" is in the detail pane too`},
		{change(`["wasm", "workers"]`, `["gpu"]`), `/capabilities/0`},
		{change(`["wasm", "workers"]`, `["wasm", "threads"]`), `/capabilities: threads shares memory with workers, and the page may start none`},
		{change(`"id": "designer", "title": "Designer", "agent": "designer"`, `"id": "notes", "title": "Designer", "agent": "gone"`), `/chats/0/agent: there is no agent "gone" in this extension`},
		{change(`"id": "designer", "title": "Designer", "agent": "designer"`, `"id": "notes", "title": "Designer", "agent": "designer"`), `/chats/0/id: a panel has the id "notes" too`},
		{change(`["add_frame", "read_page"]`, `["erase"]`), `/chats/0/tools/0: there is no tool "erase" in this extension`},
		{change(`"skills/design"`, `"skills/none"`), `/agents/designer/skills/0: the skill folder "skills/none" has no SKILL.md`},
		{change(`"agents/designer.md"`, `"agents/none.md"`), `/agents/designer/file`},
		{change(`"handler": "page", "description": "Read the page as text."`, `"handler": "page", "action": "log", "description": "Read."`), `/tools/read_page`},
		{change(`"width": {"type": "integer"`, `"width": {"type": "number", "format": "px"`), `/tools/add_frame/input`},
		{change(`"slot": "project.row", "kind": "mark"`, `"slot": "project.row", "kind": "section"`), `/pieces/1/kind: project.row takes no section`},
		{change(`"open": "canvas"}`, `"open": "canvas", "act": "log"}`), `/pieces/0: a key or a menu entry does one thing`},
		{change(`"open": "canvas"}`, `"act": "log"}`), `/pieces/0/fields: the action's field "count" is not filled`},
		{change(`"open": "canvas"}`, `"act": "log", "fields": {"count": "{context.finding}"}}`), `/pieces/0/fields/count: {context.finding} is nothing run.header gives`},
		{change(`"kind": "mark", "title": "Pages"}`, `"kind": "mark", "title": "Pages", "state": true}`), `/pieces/1/state: a mark takes no state`},
		{change(`"slot": "project.row", "kind": "mark", "title": "Pages"}`, `"slot": "composer", "kind": "provider", "title": "Pages", "open": "inspect", "state": true}`), `/pieces/1/state: a provider takes no state`},
		{change(`"path": "tiny.onnx"`, `"path": "tiny.pth"`), `/models/0/files/1/path: tiny.pth is a pickle, not a model's data`},
		{change(`"path": "tiny.onnx"`, `"path": "tiny.js"`), `/models/0/files/1/path: tiny.js is a script, not a model's data`},
		{change(`{"path": "config.json"}`, `{"path": "gone.json"}`), `/models/0/files/0/path`},
		{change(`"size": 12,`, ``), `/models/0/files/1/size: a file the app fetches needs its size`},
		{change(`https://models.example.com/`, `https://models.example.com:8443/`), `/models/0/files/1/url: the address is not one the app fetches from`},
		{change(`"background": "background.html",`, ``), `/pieces/1: a mark's state comes from the background page, and there is none`},
		{change(`"background": "background.html",`, ``), `/tools/add_frame/handler`},
	} {
		_, problems := Check(studioFS(c.manifest), "")
		var said []string
		for _, p := range problems {
			said = append(said, p.Field+": "+p.Problem)
		}
		if all := strings.Join(said, "\n"); !strings.Contains(all, c.want) {
			t.Errorf("no %q in\n%s", c.want, all)
		}
	}
}

func TestLargeFilesNeedsAFolder(t *testing.T) {
	_, problems := Check(fsWith(`{"forge_dash_extension": 1, "id": "big", "name": "Big", "capabilities": ["large-files"],
		"panels": [{"id": "main", "title": "Main", "page": "index.html"}]}`), "")
	if len(problems) != 1 || problems[0].Field != "/capabilities" {
		t.Fatalf("problems %v", problems)
	}
}

// Each part of an app is on the card, and an extension that uses none keeps its digest.
func TestAnAppsPartsAreInTheDigestOnlyWhenUsed(t *testing.T) {
	l := newLab(t, nil)
	plain := l.on("networked", networked, "index.html")
	for _, part := range []string{"capabilities", "app", "agents", "chats", "pieces", "models"} {
		if strings.Contains(string(plain.Asks), `"`+part+`"`) {
			t.Fatalf("%s in the asks of an extension without it: %s", part, plain.Asks)
		}
	}
	e := l.on("studio", studio, studioFiles...)
	var asks map[string]json.RawMessage
	if err := json.Unmarshal(e.Asks, &asks); err != nil {
		t.Fatal(err)
	}
	for _, part := range []string{"capabilities", "app", "agents", "chats", "pieces", "models"} {
		if len(asks[part]) == 0 {
			t.Fatalf("no %s in the asks: %s", part, e.Asks)
		}
	}
	// A new capability is a new card.
	data := strings.Replace(studio, `["wasm", "workers"]`, `["wasm", "workers", "clipboard"]`, 1)
	if err := os.WriteFile(filepath.Join(l.m.Folder(), "studio", ManifestName), []byte(data), 0o600); err != nil {
		t.Fatal(err)
	}
	if again := l.one(e.Key, ""); again.State != StateChanged || again.Digest == e.Digest {
		t.Fatalf("after a capability came: %s", again.State)
	}
}

func TestAPageToolIsCheckedAgainstItsInput(t *testing.T) {
	l := newLab(t, nil)
	l.on("studio", studio, studioFiles...)
	tools := l.m.Tools("")
	if len(tools) != 3 {
		t.Fatalf("the tools: %+v", tools)
	}
	add, history, read := tools[0], tools[1], tools[2]
	if !add.Page || !add.Document || !add.Changes || add.Seconds != 60 || add.Name != "studio__add_frame" ||
		!read.Page || read.Document || read.Seconds != 120 || history.Page {
		t.Fatalf("the tools: %+v", tools)
	}
	if read.Input["type"] != "object" {
		t.Fatalf("a tool with no input takes an empty object: %+v", read.Input)
	}
	info, ok := l.m.FindTool("studio__add_frame", "")
	if !ok {
		t.Fatal("the tool is not found")
	}
	for _, c := range []struct {
		input map[string]any
		only  bool
		kind  string
	}{
		{map[string]any{"name": "Login"}, false, ""},
		{map[string]any{"name": "Login", "width": float64(390)}, false, ""},
		{map[string]any{}, false, KindInvalid},
		{map[string]any{"name": ""}, false, KindInvalid},
		{map[string]any{"name": "Login", "width": 0.5}, false, KindInvalid},
		{map[string]any{"name": "Login", "colour": "red"}, false, KindInvalid},
		{map[string]any{"name": "Login"}, true, KindUnavailable},
	} {
		err := l.m.PreparePageTool(info, "", c.input, c.only)
		if (err == nil) != (c.kind == "") || err != nil && err.Kind != c.kind {
			t.Errorf("%v (read-only %v): %v, want %q", c.input, c.only, err, c.kind)
		}
	}
}

// The page draws the slots Go knows: the list the page tests against (web/src/workbench/slots.json).
func TestTheSlotsAreThePages(t *testing.T) {
	want, err := json.MarshalIndent(Slots, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	want = append(want, '\n')
	file := filepath.FromSlash("../../web/src/workbench/slots.json")
	if os.Getenv("UPDATE_DOCS") != "" {
		if err := os.WriteFile(file, want, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(want) {
		t.Fatalf("%s is not Slots: UPDATE_DOCS=1 go test ./internal/extensions -run Slots rewrites it", file)
	}
}
