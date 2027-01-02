package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/harness"
	"github.com/Giamme/forge/dash/internal/term"
)

// harnessRig is a server with the harness endpoints, on a machine where codex is installed by its own
// installer (a script that prints its version, and "updated" when asked to update), and a stand-in
// GitHub that offers codex 0.180.0.
type harnessRig struct {
	*fixture
	manager   *harness.Manager
	terminals *term.Manager
	codex     string
	registry  []string // what the stand-in channels were asked

	mu   sync.Mutex
	uses []harness.Use // sessions that use a harness, besides the terminals'
}

func newHarnessRig(t *testing.T, readOnly bool) *harnessRig {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("the harness is a shell script here; Windows's lookup has its own tests in internal/harness")
	}
	r := &harnessRig{}
	home := t.TempDir()
	bin := filepath.Join(home, ".codex", "packages", "standalone", "current")
	r.codex = filepath.Join(bin, "codex")
	script := "#!/bin/sh\nif [ \"$1\" = update ]; then echo updated; exit 0; fi\nif [ \"$1\" = --version ]; then echo 'codex-cli 0.178.0'; exit 0; fi\necho \"codex $*\"\n"
	if err := os.MkdirAll(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(r.codex, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	registry := filepath.Join(home, "registry.tsv")
	if err := os.WriteFile(registry, []byte("sol\tcodex\tgpt-6.2\t\t\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	channels := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		mu.Lock()
		r.registry = append(r.registry, req.URL.Path)
		mu.Unlock()
		_, _ = w.Write([]byte(`{"tag_name":"rust-v0.180.0"}`))
	}))
	t.Cleanup(channels.Close)
	catalogue, err := harness.LoadCatalogue()
	if err != nil {
		t.Fatal(err)
	}
	r.terminals = term.NewManager(term.Options{ReadOnly: readOnly, Grace: 500 * time.Millisecond, Harness: catalogue.HarnessOf})
	t.Cleanup(r.terminals.CloseAll)
	var hub *Hub
	r.manager = harness.NewManager(harness.Options{
		Catalogue: catalogue,
		System:    harness.System{GOOS: runtime.GOOS, Home: home, Path: bin, Registry: registry},
		Checker: &harness.Checker{Client: channels.Client(), NPM: channels.URL + "/npm", Brew: channels.URL + "/brew",
			GitHub: channels.URL + "/github", Now: time.Now},
		Publish: func(topic string, data any) { hub.Publish(topic, data) },
		Sessions: func() []harness.Use {
			r.mu.Lock()
			defer r.mu.Unlock()
			return append(sessionUses(r.terminals.List()), r.uses...)
		},
		ReadOnly: readOnly,
	})
	var runner *command.Runner
	r.fixture = newFixture(t, nil, func(opts *Options) {
		hub = opts.Hub
		opts.ReadOnly = readOnly
		opts.Terminals = r.terminals
		opts.Harnesses = r.manager
		runner = command.New(command.Options{
			Unavailable: "forge was not found", Dir: home, ReadOnly: readOnly, Harnesses: r.manager, Idle: 20 * time.Millisecond,
			Publish: func(topic string, data any) { hub.Publish(topic, data) },
			Forget:  func(topic string) { hub.Forget(topic) },
		})
		opts.Commands = runner
		t.Cleanup(runner.Close)
	})
	return r
}

// sessionUses are the terminals running a harness, as the app tells the manager.
func sessionUses(list []term.Info) []harness.Use {
	var uses []harness.Use
	for _, info := range list {
		if info.Harness != "" && info.Running {
			uses = append(uses, harness.Use{Harness: info.Harness, Kind: "session", Title: info.Title, Session: info.ID})
		}
	}
	return uses
}

func (r *harnessRig) use(u ...harness.Use) {
	r.mu.Lock()
	r.uses = u
	r.mu.Unlock()
}

// report waits until the report says what ok wants.
func (r *harnessRig) report(t *testing.T, ok func(harness.Report) bool) harness.Report {
	t.Helper()
	var report harness.Report
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		r.json(t, "GET", "/app/harnesses", nil, 200, &report)
		if ok(report) {
			return report
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("the report never got there: %+v", report)
	return report
}

func codexIn(report harness.Report) harness.Found {
	for _, f := range report.Harnesses {
		if f.ID == "codex" {
			return f
		}
	}
	return harness.Found{}
}

func TestTheHarnessesAreLookedAtAndCheckedOnRequest(t *testing.T) {
	r := newHarnessRig(t, false)
	r.json(t, "POST", "/app/harnesses/scan", nil, 202, nil)
	report := r.report(t, func(report harness.Report) bool { return codexIn(report).Version != "" })
	if f := codexIn(report); f.State != harness.Ready || f.Path != r.codex || f.Channel.ID != "installer" || len(f.Models) != 1 {
		t.Errorf("codex: %+v", f)
	}
	if lines := report.Update["codex"].Lines; !slices.Equal(lines, []string{"codex update", "codex --version"}) {
		t.Errorf("codex's update runs %v", lines)
	}

	r.json(t, "POST", "/app/harnesses/check", nil, 202, nil)
	report = r.report(t, func(report harness.Report) bool { return report.Newest["codex"].State == harness.UpdateReady })
	if report.Newest["codex"].Version != "0.180.0" || len(r.registry) != 1 || r.registry[0] != "/github/repos/openai/codex/releases/latest" {
		t.Errorf("the check: %+v, asked %v (only codex is installed)", report.Newest, r.registry)
	}

	var catalogue harness.Catalogue
	r.json(t, "GET", "/app/harnesses/catalogue", nil, 200, &catalogue)
	if len(catalogue.Harnesses) != 11 || catalogue.Harnesses[4].Binary != "agy" {
		t.Errorf("the catalogue: %d harnesses", len(catalogue.Harnesses))
	}
	var history struct {
		Records []harness.Record `json:"records"`
	}
	r.json(t, "GET", "/app/harnesses/history?n=5", nil, 200, &history)
	if history.Records == nil || len(history.Records) != 0 {
		t.Errorf("history %+v", history)
	}
}

func TestAHarnessOpensInATerminalWithItsModel(t *testing.T) {
	r := newHarnessRig(t, false)
	r.manager.Scan(context.Background())
	dir := t.TempDir()
	var info term.Info
	r.json(t, "POST", "/app/harnesses/codex/sessions", map[string]any{"dir": dir, "model": "sol", "cols": 100, "rows": 30}, 201, &info)
	if !slices.Equal(info.Command, []string{r.codex, "-m", "gpt-6.2"}) || info.Harness != "codex" || info.Dir != dir ||
		info.Title != "codex · "+filepath.Base(dir)+" · sol" || info.Opener != "you" {
		t.Errorf("session %+v", info)
	}
	var usage struct {
		Uses []harness.Use `json:"uses"`
	}
	r.json(t, "GET", "/app/harnesses/usage", nil, 200, &usage)

	r.json(t, "POST", "/app/harnesses/codex/sessions", map[string]any{"model": "astra"}, 400, nil) // not codex's
	r.json(t, "POST", "/app/harnesses/grok/sessions", map[string]any{}, 400, nil)                  // not installed
	r.json(t, "POST", "/app/harnesses/cursor/sessions", map[string]any{}, 400, nil)                // not forge's

	readOnly := newHarnessRig(t, true)
	readOnly.manager.Scan(context.Background())
	readOnly.json(t, "POST", "/app/harnesses/codex/sessions", map[string]any{}, 403, nil)
}

// The chat that started a run is gone on with in a terminal, by the id its harness knows it by.
func TestASessionOfAHarnessIsGoneOnWith(t *testing.T) {
	r := newHarnessRig(t, false)
	r.manager.Scan(context.Background())
	dir, home := t.TempDir(), t.TempDir()
	const session = "01a2cd6d-1874-76e3-91ad-2e6882839c9d"
	var info term.Info
	r.json(t, "POST", "/app/harnesses/codex/sessions", map[string]any{"dir": dir, "session": session, "home": home}, 201, &info)
	if !slices.Equal(info.Command, []string{r.codex, "resume", session}) || info.Harness != "codex" || info.Dir != dir || info.Title != "codex · "+filepath.Base(dir) {
		t.Errorf("session %+v", info)
	}
	for _, refused := range []map[string]any{
		{"session": "--dangerously-bypass-approvals-and-sandbox"}, {"session": "../x"}, {"session": strings.Repeat("a", 201)},
		{"session": session, "home": filepath.Join(home, "gone")}, {"session": session, "home": "relative"},
	} {
		r.json(t, "POST", "/app/harnesses/codex/sessions", refused, 400, nil)
	}
	r.json(t, "POST", "/app/harnesses/claude/sessions", map[string]any{"session": session}, 400, nil) // not installed
}

func TestAnUpdateWaitsForTheSessionsUsingItsHarness(t *testing.T) {
	r := newHarnessRig(t, false)
	r.manager.Scan(context.Background())
	r.use(harness.Use{Harness: "codex", Kind: "session", Title: "codex · app"})

	var prepared command.State
	r.json(t, "POST", "/app/commands", map[string]any{"kind": "harness.update", "harness": "codex"}, 200, &prepared)
	if prepared.State != command.Prepared || !slices.Equal(prepared.Steps, []string{"codex update", "codex --version"}) || prepared.Harness != "codex" {
		t.Fatalf("prepared %+v", prepared)
	}
	response := r.do(t, "POST", "/app/commands/"+prepared.ID+"/run", map[string]string{TokenHeader: token, "Content-Type": "application/json"}, "{}")
	var refused struct {
		Error string   `json:"error"`
		Uses  []string `json:"uses"`
	}
	_ = json.NewDecoder(response.Body).Decode(&refused)
	if response.StatusCode != 409 || refused.Error != "in use" || !slices.Equal(refused.Uses, []string{"the session codex · app"}) {
		t.Fatalf("Update now while in use: %d %+v", response.StatusCode, refused)
	}

	var waiting command.State
	r.json(t, "POST", "/app/commands/"+prepared.ID+"/run?when=idle", map[string]any{}, 202, &waiting)
	if waiting.State != command.Waiting || !slices.Equal(waiting.WaitsFor, []string{"the session codex · app"}) {
		t.Fatalf("Update when idle: %+v", waiting)
	}
	var cancelled command.State
	r.json(t, "POST", "/app/commands/"+prepared.ID+"/cancel", map[string]any{}, 200, &cancelled)
	if cancelled.State != command.Stopped {
		t.Errorf("cancelled: %+v", cancelled)
	}
	r.json(t, "POST", "/app/commands/"+prepared.ID+"/cancel", map[string]any{}, 409, nil) // it waits no more

	// Once the session ends, a waiting update runs, step by step, and the history keeps it.
	r.json(t, "POST", "/app/commands", map[string]any{"kind": "harness.update", "harness": "codex"}, 200, &prepared)
	r.json(t, "POST", "/app/commands/"+prepared.ID+"/run?when=idle", map[string]any{}, 202, &waiting)
	r.use()
	var done command.State
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		r.json(t, "GET", "/app/commands/"+prepared.ID, nil, 200, &done)
		if done.State == command.Done {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	text := ""
	for _, segment := range done.Output {
		text += segment.Text
	}
	if done.State != command.Done || !strings.Contains(text, "updated") || !strings.Contains(text, "codex-cli 0.178.0") {
		t.Fatalf("the update: %+v", done)
	}
	var history struct {
		Records []harness.Record `json:"records"`
	}
	for time.Now().Before(deadline) {
		r.json(t, "GET", "/app/harnesses/history", nil, 200, &history)
		if len(history.Records) > 0 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if len(history.Records) != 1 || history.Records[0].Harness != "codex" || history.Records[0].Result != command.Done {
		t.Errorf("history %+v", history.Records)
	}
}

func TestTheFirstLaunchReadsForgesSetup(t *testing.T) {
	answer := map[string]any{"setup": map[string]any{"answers": map[string]string{"models": "balanced"}}}
	f := newFixture(t, nil, func(opts *Options) {
		opts.Setup = func(context.Context) (any, error) { return answer, nil }
	})
	var got map[string]map[string]map[string]string
	f.json(t, "GET", "/app/setup", nil, 200, &got)
	if got["setup"]["answers"]["models"] != "balanced" {
		t.Errorf("setup %+v", got)
	}
	broken := newFixture(t, nil, func(opts *Options) {
		opts.Setup = func(context.Context) (any, error) { return nil, errors.New("forge was not found") }
	})
	var refused map[string]string
	broken.json(t, "GET", "/app/setup", nil, 503, &refused)
	if refused["detail"] != "forge was not found" {
		t.Errorf("refused %+v", refused)
	}
}

func TestTheSettingsReadWhereTheIconIs(t *testing.T) {
	f := newFixture(t, nil, func(opts *Options) {
		opts.Icon = func(context.Context) (any, error) {
			return map[string]string{"at": "/Applications/Forge.app", "os": "darwin"}, nil
		}
	})
	var got map[string]string
	f.json(t, "GET", "/app/icon", nil, 200, &got)
	if got["at"] != "/Applications/Forge.app" || got["os"] != "darwin" {
		t.Fatalf("answered %v", got)
	}

	without := newFixture(t, nil, func(opts *Options) {
		opts.Icon = func(context.Context) (any, error) { return nil, errors.New("the window is damaged") }
	})
	var refused map[string]string
	without.json(t, "GET", "/app/icon", nil, 503, &refused)
	if refused["detail"] != "the window is damaged" {
		t.Fatalf("answered %v", refused)
	}
}
