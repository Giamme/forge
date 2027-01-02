package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/launcher"
	"github.com/Giamme/forge/dash/internal/paths"
)

// sandbox points the settings and state folders at a new temporary folder.
func sandbox(t *testing.T) {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, "config"))
	t.Setenv("XDG_STATE_HOME", filepath.Join(home, "state"))
	// Where the harnesses of whoever runs the tests keep their skills: no test comes near them.
	for _, own := range []string{"CLAUDE_CONFIG_DIR", "CODEX_HOME", "GROK_HOME"} {
		t.Setenv(own, "")
	}
}

func runCLI(args ...string) (int, string, string) {
	var out, errOut bytes.Buffer
	code := Main(args, &out, &errOut)
	return code, out.String(), errOut.String()
}

func TestExtCommandsWithoutTheApp(t *testing.T) {
	sandbox(t)
	work := t.TempDir()

	code, out, _ := runCLI("ext", "schema")
	var schema map[string]json.RawMessage
	if code != 0 || json.Unmarshal([]byte(out), &schema) != nil || schema["manifest"] == nil || schema["bridge"] == nil || schema["kit"] == nil {
		t.Fatalf("schema: %d %.200q", code, out)
	}
	if code, out, _ = runCLI("ext", "schema", "--types"); code != 0 || !strings.Contains(out, "export declare const forge: Forge") {
		t.Fatalf("the kit's types: %d %.200q", code, out)
	}
	code, out, _ = runCLI("ext", "dir", "--json")
	var dir struct{ Dir string }
	if code != 0 || json.Unmarshal([]byte(out), &dir) != nil || !strings.HasSuffix(dir.Dir, filepath.Join("forge", "dash", "extensions")) {
		t.Fatalf("dir: %d %q", code, out)
	}

	// new, then check passes.
	code, out, _ = runCLI("ext", "new", "GitHub viewer", "--in", work, "--json")
	var made struct {
		Dir   string
		ID    string
		Files []string
	}
	if code != 0 || json.Unmarshal([]byte(out), &made) != nil || made.ID != "github-viewer" || len(made.Files) != 5 {
		t.Fatalf("new: %d %q", code, out)
	}
	if code, out, _ := runCLI("ext", "check", made.Dir); code != 0 || !strings.Contains(out, `an extension the app takes (github-viewer, "GitHub viewer")`) {
		t.Fatalf("check: %d %q", code, out)
	}
	// --live with no app running says why it saw nothing, and is not a pass.
	if code, out, _ := runCLI("ext", "check", "--live", made.Dir); code != launcher.ExitState || !strings.Contains(out, "in the app: the app is not running") {
		t.Fatalf("check --live without the app: %d %q", code, out)
	}
	if code, _, errOut := runCLI("ext", "new", "GitHub viewer", "--in", work); code != launcher.ExitState || !strings.Contains(errOut, "not empty") {
		t.Fatalf("new over it: %d %q", code, errOut)
	}

	// --template app writes the starter of an app, and no other is taken.
	code, out, _ = runCLI("ext", "new", "Notes", "--template", "app", "--in", work, "--json")
	if code != 0 || !strings.Contains(out, "background.js") {
		t.Fatalf("new --template app: %d %q", code, out)
	}
	if code, out, _ := runCLI("ext", "check", filepath.Join(work, "notes")); code != 0 {
		t.Fatalf("check the app: %d %q", code, out)
	}
	if code, _, errOut := runCLI("ext", "new", "Game", "--template", "game", "--in", work); code != launcher.ExitUsage || !strings.Contains(errOut, "panel or app") {
		t.Fatalf("new --template game: %d %q", code, errOut)
	}

	// A broken one: exit 5, and each problem as a record.
	broken := filepath.Join(work, "broken")
	_ = os.MkdirAll(broken, 0o700)
	_ = os.WriteFile(filepath.Join(broken, extensions.ManifestName), []byte(`{"forge_dash_extension": 1, "id": "broken", "name": "Broken",
  "panels": [{"id": "main", "title": "Main", "page": "missing.html"}], "permissions": {}}`), 0o600)
	code, out, _ = runCLI("ext", "check", "--json", made.Dir, filepath.Join(broken, extensions.ManifestName))
	var checks map[string]checked
	if code != ExitProblems || json.Unmarshal([]byte(out), &checks) != nil {
		t.Fatalf("check broken: %d %q", code, out)
	}
	bad := checks[filepath.Join(broken, extensions.ManifestName)]
	if bad.OK || len(bad.Problems) != 1 || bad.Problems[0].Field != "/panels/0/page" || bad.Dir != broken || !checks[made.Dir].OK {
		t.Fatalf("check results: %+v", checks)
	}
	if code, _, errOut := runCLI("ext", "add", broken); code != ExitProblems || !strings.Contains(errOut, "missing.html") {
		t.Fatalf("add broken: %d %q", code, errOut)
	}

	// add, list, enable (it has no consent), rm.
	if code, out, _ := runCLI("ext", "add", made.Dir); code != 0 || !strings.Contains(out, "runs only once the card is accepted") {
		t.Fatalf("add: %d %q", code, out)
	}
	code, out, _ = runCLI("ext", "list", "--json")
	var list extensions.List
	if code != 0 || json.Unmarshal([]byte(out), &list) != nil {
		t.Fatalf("list: %d %.400q", code, out)
	}
	// Whoever plans hears of the app's own, and nothing that a stranger wrote before somebody read it.
	code, out, _ = runCLI("ext", "list", "--for-planning", "--project", t.TempDir())
	if code != 0 || !strings.Contains(out, "- Design (`design`, skill `forge-design-board`, not turned on): ") || strings.Contains(out, list.Extensions[0].ID+"`") && list.Extensions[0].Source != extensions.SourceBuiltIn {
		t.Errorf("for planning: %d %q", code, out)
	}
	// The one added, and those that come with the app: each waits for its card.
	var added, builtIn int
	for _, e := range list.Extensions {
		if e.State != extensions.StateConsent {
			t.Fatalf("listed %s in state %s", e.Key, e.State)
		}
		if strings.HasPrefix(e.Key, "built-in:") {
			builtIn++
		} else if e.ID == "github-viewer" {
			added++
		}
	}
	if added != 1 || builtIn < 5 || added+builtIn != len(list.Extensions) {
		t.Fatalf("listed %d of the app's and %d added, of %d", builtIn, added, len(list.Extensions))
	}
	if code, _, errOut := runCLI("ext", "enable", "github-viewer"); code != launcher.ExitState || !strings.Contains(errOut, "accept its card") {
		t.Fatalf("enable: %d %q", code, errOut)
	}
	if code, out, _ := runCLI("ext", "enable", "nothing", "--json"); code != launcher.ExitState || !strings.Contains(out, `"error"`) {
		t.Fatalf("enable nothing: %d %q", code, out)
	}
	if code, out, _ := runCLI("ext", "rm", "user:github-viewer"); code != 0 || !strings.Contains(out, "Removed GitHub viewer") {
		t.Fatalf("rm: %d %q", code, out)
	}
	if _, err := os.Stat(filepath.Join(dir.Dir, "github-viewer")); err == nil {
		t.Fatal("rm left the folder")
	}

	// A repository is named plainly, and fetched only then (the extensions package tests fetching).
	if code, _, errOut := runCLI("ext", "add", "owner/repo@--upload-pack=x"); code != launcher.ExitUsage || !strings.Contains(errOut, "not a branch") {
		t.Fatalf("add a repository with an option for its ref: %d %q", code, errOut)
	}
	if code, _, errOut := runCLI("ext", "add", "owner/repo", "--path", "../up"); code != launcher.ExitUsage || !strings.Contains(errOut, "--path") {
		t.Fatalf("add with a path out of the repository: %d %q", code, errOut)
	}
	if code, _, errOut := runCLI("ext", "add", made.Dir, "--path", "x"); code != launcher.ExitUsage || !strings.Contains(errOut, "--path is for a repository") {
		t.Fatalf("add a folder with --path: %d %q", code, errOut)
	}
	if code, out, _ := runCLI("ext", "update"); code != 0 || !strings.Contains(out, "No extension here was installed from a repository") {
		t.Fatalf("update with none from a repository: %d %q", code, out)
	}
	if code, _, errOut := runCLI("ext", "update", "built-in:github"); code != launcher.ExitState || !strings.Contains(errOut, "not installed from a repository") {
		t.Fatalf("update a built-in one: %d %q", code, errOut)
	}
	// A bare name is the index's: an empty index has none.
	empty := filepath.Join(t.TempDir(), "extensions.json")
	_ = os.WriteFile(empty, []byte(`{"version": 1, "extensions": []}`), 0o600)
	t.Setenv(extensions.IndexVariable, empty)
	if code, _, errOut := runCLI("ext", "add", "nothing"); code != launcher.ExitUsage || !strings.Contains(errOut, "the index has no extension nothing") {
		t.Fatalf("add from the index: %d %q", code, errOut)
	}
	if code, out, _ := runCLI("ext", "index"); code != 0 || !strings.Contains(out, "lists no extension yet") {
		t.Fatalf("index: %d %q", code, out)
	}
	if code, _, _ := runCLI("ext", "update", "--ref", "main"); code != launcher.ExitUsage {
		t.Fatalf("update --ref with no extension: %d", code)
	}
	if code, _, errOut := runCLI("ext", "dev", made.Dir); code != launcher.ExitNotRunning || !strings.Contains(errOut, "forge dash open") {
		t.Fatalf("dev with no app: %d %q", code, errOut)
	}
	// Words that other tools have for a command do the same, and an unknown one is answered with those there are.
	if code, out, _ := runCLI("ext", "install", made.Dir); code != 0 || !strings.Contains(out, "Added GitHub viewer") {
		t.Fatalf("install: %d %q", code, out)
	}
	if code, out, _ := runCLI("ext", "uninstall", "github-viewer"); code != 0 || !strings.Contains(out, "Removed GitHub viewer") {
		t.Fatalf("uninstall: %d %q", code, out)
	}
	if _, _, errOut := runCLI("ext", "nope"); !strings.Contains(errOut, "unknown ext command: nope. There are new, check, dev, add,") {
		t.Errorf("an unknown command says %q", errOut)
	}
	for _, args := range [][]string{{"ext"}, {"ext", "nope"}, {"ext", "new"}, {"ext", "check"}, {"ext", "rm", "a", "b"}, {"ext", "list", "--bogus"}} {
		if code, _, _ := runCLI(args...); code != launcher.ExitUsage {
			t.Errorf("%v: exit %d", args, code)
		}
	}
}

// fakeApp answers as the running app: its health, its list, and the routes ext uses, keeping what
// they were sent.
type fakeApp struct {
	mu     sync.Mutex
	sent   []string
	list   extensions.List
	models string // its answer about them, as it is
}

func (f *fakeApp) start(t *testing.T) {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("GET /app/health", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(launcher.Health{App: "forge-dash", PID: os.Getpid()})
	})
	mux.HandleFunc("GET /app/extensions", func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		_ = json.NewEncoder(w).Encode(f.list)
	})
	mux.HandleFunc("GET /app/extensions/models", func(w http.ResponseWriter, r *http.Request) { _, _ = io.WriteString(w, f.models) })
	mux.HandleFunc("POST /app/extensions/{verb}", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-Forge-Dash-Token") != "secret" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		text, _ := json.Marshal(body)
		f.mu.Lock()
		f.sent = append(f.sent, r.PathValue("verb")+" "+string(text))
		f.mu.Unlock()
		switch r.PathValue("verb") {
		case "enable":
			w.WriteHeader(http.StatusConflict)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "the extension was not changed", "detail": extensions.ErrProblems.Error()})
		case "dev":
			_ = json.NewEncoder(w).Encode(extensions.Extension{Key: "dev:x", State: extensions.StateConsent})
		default:
			_ = json.NewEncoder(w).Encode(map[string]bool{"ok": true})
		}
	})
	server := httptest.NewServer(mux)
	t.Cleanup(server.Close)
	_, port, _ := net.SplitHostPort(server.Listener.Addr().String())
	n, _ := strconv.Atoi(port)
	dir, err := paths.StateDir()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := launcher.WriteState(dir, &launcher.State{PID: os.Getpid(), Port: n, Token: "secret"}); err != nil {
		t.Fatal(err)
	}
}

func (f *fakeApp) calls() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.sent...)
}

func TestExtCommandsGoThroughTheRunningApp(t *testing.T) {
	sandbox(t)
	app := &fakeApp{list: extensions.List{Dir: "/x", Extensions: []extensions.Extension{
		{Key: "user:board", ID: "board", Name: "Board", State: extensions.StateOff, Dir: "/x/board"},
		{Key: "built-in:ci", ID: "ci", Name: "CI", State: extensions.StateProblems, Problems: []extensions.Problem{{File: "forge-extension.json", Problem: "another extension has the id"}}},
		{Key: "dev:x", ID: "x", Name: "X", State: extensions.StateOn, Dir: "/x/x",
			Runtime: []extensions.Problem{{File: ".", Method: "main.html", Problem: "main.js:1: a mistake", Fix: "mend it"}}},
	}}}
	app.start(t)

	if code, out, _ := runCLI("ext", "list"); code != 0 || !strings.Contains(out, "user:board") || !strings.Contains(out, "CI (another extension has the id)") {
		t.Fatalf("list: %d %q", code, out)
	}
	if code, _, errOut := runCLI("ext", "enable", "board"); code != ExitProblems || !strings.Contains(errOut, "has problems") {
		t.Fatalf("enable: %d %q", code, errOut)
	}
	if code, _, _ := runCLI("ext", "rm", "board"); code != 0 {
		t.Fatalf("rm: %d", code)
	}
	if got := app.calls(); len(got) != 2 || got[0] != `enable {"key":"user:board","project":""}` || got[1] != `remove {"key":"user:board"}` {
		t.Fatalf("the app was sent %q", got)
	}

	// dev: loads the folder, loads it again at a save, lets it go when stopped.
	devEvery = 20 * time.Millisecond
	t.Cleanup(func() { devEvery = 500 * time.Millisecond })
	folder, _, err := extensions.New(t.TempDir(), "board", "")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	var out printed
	var errOut bytes.Buffer
	done := make(chan int)
	go func() { done <- ext(ctx, []string{"dev", folder, "--json"}, &out, &errOut) }()
	// Each load is a line, and what went wrong in the app with the files it loaded is one after it, told once.
	waitFor := func(lines int) {
		t.Helper()
		for deadline := time.Now().Add(20 * time.Second); len(out.lines()) < lines; {
			if time.Now().After(deadline) {
				t.Fatalf("dev printed %q; the app was sent %q", out.lines(), app.calls())
			}
			time.Sleep(10 * time.Millisecond)
		}
	}
	waitFor(2)
	if err := os.WriteFile(filepath.Join(folder, "main.js"), []byte("// saved again\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	waitFor(4)
	time.Sleep(3 * devEvery)
	cancel()
	if code := <-done; code != 0 {
		t.Fatalf("dev: %d %q", code, errOut.String())
	}
	got := app.calls()[2:]
	named, err := json.Marshal(folder)
	if err != nil {
		t.Fatal(err)
	}
	load := `dev {"dir":` + string(named) + `}`
	if len(got) != 3 || got[0] != load || got[1] != load || got[2] != `dev {"dir":`+string(named)+`,"drop":true}` {
		t.Fatalf("dev sent %q", got)
	}
	lines := out.lines()
	var first struct {
		Key   string
		State string
		Check checked
	}
	var met struct {
		Key     string
		Problem extensions.Problem
	}
	if len(lines) != 4 || json.Unmarshal([]byte(lines[0]), &first) != nil || first.Key != "dev:x" || !first.Check.OK ||
		json.Unmarshal([]byte(lines[1]), &met) != nil || met.Key != "dev:x" || met.Problem.Problem != "main.js:1: a mistake" {
		t.Fatalf("dev printed %q", lines)
	}
}

// printed is an output that is read while it is written.
type printed struct {
	mu   sync.Mutex
	text strings.Builder
}

func (p *printed) Write(b []byte) (int, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.text.Write(b)
}

func (p *printed) lines() []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return strings.FieldsFunc(p.text.String(), func(r rune) bool { return r == '\n' })
}

// passTheCheck fails when one of these folders is not an extension without a problem and without a warning.
func passTheCheck(t *testing.T, folders []string) {
	t.Helper()
	code, out, _ := runCLI(append([]string{"ext", "check", "--json"}, folders...)...)
	var checks map[string]checked
	if code != 0 || json.Unmarshal([]byte(out), &checks) != nil {
		t.Fatalf("check: %d %s", code, out)
	}
	for path, r := range checks {
		if !r.OK || len(r.Warnings) > 0 {
			t.Errorf("%s: %+v", path, r)
		}
	}
}

// The index's list says what an install brings along: what a model weighs and its license, the programs of this computer
// it talks to, its tools for AIs. An index with none of it, as before those fields, is listed all the same.
func TestTheIndexIsListedWithWhatEachBringsAlong(t *testing.T) {
	sandbox(t)
	file := filepath.Join(t.TempDir(), "extensions.json")
	entry := func(id, more string) string {
		return `{"id": "` + id + `", "name": "` + strings.ToUpper(id) + `", "repo": "acme/tools", "path": "` + id + `", "commit": "` + strings.Repeat("c", 40) + `"` + more + `}`
	}
	index := `{"version": 1, "extensions": [` + strings.Join([]string{
		entry("imagine", `, "tools": 14,
			"models": [{"id": "bonsai", "title": "Bonsai", "license": "Apache-2.0", "size": 3867865900, "hosts": ["huggingface.co"], "needs": ["gpu"]},
			           {"id": "small", "title": "Small", "license": "MIT", "size": 0, "hosts": []}],
			"local": [{"id": "comfyui", "title": "ComfyUI", "port": 8188, "optional": true}]`),
		entry("plain", ""),
		entry("later", `, "contract": `+strconv.Itoa(extensions.Version+1)),
	}, ",") + `]}`
	if err := os.WriteFile(file, []byte(index), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv(extensions.IndexVariable, file)
	code, out, _ := runCLI("ext", "index")
	if code != 0 || !strings.Contains(out, "PLAIN\n") || !strings.Contains(out, "LATER (needs a newer forge)\n") {
		t.Fatalf("index: %d %q", code, out)
	}
	for _, line := range []string{
		"Model: Bonsai, Apache-2.0, 3.9 GB from huggingface.co once you ask for it; needs a graphics card\n",
		"Model: Small, MIT, in its folder\n",
		"Talks to ComfyUI on this computer, port 8188, while you run it; works without it, too\n",
		"14 tools for your AI\n",
	} {
		if strings.Count(out, line) != 1 {
			t.Errorf("%q is not in\n%s", line, out)
		}
	}
	var listed struct{ Extensions []extensions.IndexEntry }
	code, out, _ = runCLI("ext", "index", "--json")
	if code != 0 || json.Unmarshal([]byte(out), &listed) != nil || len(listed.Extensions) != 3 || !listed.Extensions[2].Newer || listed.Extensions[0].Models[0].Size != 3867865900 {
		t.Fatalf("index --json: %d %q", code, out)
	}
}

// A person sees in a terminal what the models weigh, and an AI what is here before it asks for a tool that needs one.
func TestTheModelsAreListedWithWhatOfEachIsHere(t *testing.T) {
	sandbox(t)
	if code, out, _ := runCLI("ext", "models"); code != 0 || out != "No extension that is on brings a model.\n" {
		t.Fatalf("with no app and no extension: %d %q", code, out)
	}
	app := &fakeApp{models: `{"models": [
		{"extension": "user:speak", "id": "kale", "title": "Kale voices", "license": "Apache-2.0", "size": 111000000, "have": 111000000, "state": "ready"},
		{"extension": "user:imagine", "id": "bonsai", "title": "Bonsai", "license": "Apache-2.0", "needs": ["gpu"], "memory": 4000,
			"size": 3900000000, "have": 0, "state": "missing", "hosts": ["huggingface.co"]},
		{"extension": "user:one", "id": "a", "title": "A", "license": "MIT", "size": 2000000, "have": 1000000, "rate": 500000, "state": "getting"},
		{"extension": "user:one", "id": "b", "title": "B", "license": "MIT", "size": 2000000, "have": 1000000, "state": "paused"},
		{"extension": "user:one", "id": "c", "title": "C", "license": "MIT", "size": 2000000, "have": 0, "state": "waiting"},
		{"extension": "user:one", "id": "d", "title": "D", "license": "MIT", "size": 2000000, "have": 0, "state": "failed", "problem": "its hash is another"},
		{"extension": "user:one", "id": "e", "title": "E", "license": "MIT", "size": 0, "have": 0, "state": "ready"}
	], "unused": {"files": 2, "bytes": 1500000000}, "memory": 16, "read_only": false}`}
	app.start(t)
	code, out, _ := runCLI("ext", "models")
	if code != 0 {
		t.Fatalf("models: %d %q", code, out)
	}
	for _, line := range []string{
		"kale                 Kale voices, of user:speak\n                     here, 111 MB\n                     Apache-2.0\n",
		"not here: 3.9 GB from huggingface.co, once you press Get it in the app\n                     Apache-2.0, needs a graphics card, takes 4 GB of memory\n",
		"comes now, 1 MB of 2 MB, 500 KB a second\n", "paused, 1 MB of 2 MB\n", "waits for another one to be here, 0 bytes of 2 MB\n",
		"did not come: its hash is another\n", "here, in the extension's folder\n",
		"1.5 GB belong to no extension any more: Settings, Storage in the app deletes them.\n",
	} {
		if strings.Count(out, line) != 1 {
			t.Errorf("%q is not in\n%s", line, out)
		}
	}
	var listed struct {
		Models []extensions.ModelState
		Unused struct{ Files, Bytes int64 }
	}
	if code, out, _ := runCLI("ext", "models", "--json"); code != 0 || json.Unmarshal([]byte(out), &listed) != nil || len(listed.Models) != 7 || listed.Unused.Files != 2 {
		t.Fatalf("models --json: %d %q", code, out)
	}
}

// Forge's own extensions for the index (dash/extensions) pass the check, too, and each says what it is and what others
// made of it: whoever installs one gets its folder and nothing around it.
func TestTheIndexsExtensionsPassTheCheck(t *testing.T) {
	sandbox(t)
	folders, _ := filepath.Glob(filepath.Join("..", "..", "extensions", "*"))
	if len(folders) == 0 {
		t.Fatal("no extension in dash/extensions")
	}
	passTheCheck(t, folders)
	for _, folder := range folders {
		for _, name := range []string{"README.md", "THIRD_PARTY_NOTICES.md"} {
			if _, err := os.Stat(filepath.Join(folder, name)); err != nil {
				t.Error(err)
			}
		}
	}
}

// The forge-extension skill's worked examples pass the check with no problem and no warning, and the
// skill names only verbs that exist.
func TestTheSkillsExamplesPassTheCheck(t *testing.T) {
	sandbox(t)
	skill := filepath.Join("..", "..", "skills", "forge-extension")
	examples, _ := filepath.Glob(filepath.Join(skill, "examples", "*"))
	if len(examples) < 2 {
		t.Fatalf("examples: %v", examples)
	}
	passTheCheck(t, examples)
	text, err := os.ReadFile(filepath.Join(skill, "SKILL.md"))
	if err != nil {
		t.Fatal(err)
	}
	for _, verb := range regexp.MustCompile("forge dash ext ([a-z]+)").FindAllStringSubmatch(string(text), -1) {
		if !strings.Contains("new check dev add list rm enable disable dir schema models tools call", verb[1]) {
			t.Errorf("the skill names ext %s", verb[1])
		}
	}
}
