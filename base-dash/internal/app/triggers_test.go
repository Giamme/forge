package app

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/notify"
)

// triggerTool is the fake program the triggers' actions run: this test binary, by another name.
const triggerTool = "forge-trigger-tool"

func TestMain(m *testing.M) {
	if strings.HasPrefix(filepath.Base(os.Args[0]), triggerTool) {
		_ = json.NewEncoder(os.Stdout).Encode(os.Args[1:])
		os.Exit(0)
	}
	os.Exit(m.Run())
}

const triggered = `{"forge_dash_extension": 1, "id": "triggered", "name": "Triggered",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {"runs": "read", "programs": ["forge-trigger-tool"]},
  "actions": {
    "note": {"title": "Note", "run": ["forge-trigger-tool", "note", "{branch}"], "fields": {"branch": {"pattern": "^[a-z/]{1,40}$"}}},
    "open-pr": {"title": "Open a pull request", "run": ["forge-trigger-tool", "pr", "{branch}"], "changes": true,
      "fields": {"branch": {"pattern": "^[a-z/]{1,40}$"}}}
  },
  "on": [
    {"event": "run.ended", "when": {"outcome": "finished"}, "act": "note", "fields": {"branch": "{event.branch}"}, "title": "Note the branch"},
    {"event": "run.ended", "when": {"outcome": "finished"}, "act": "open-pr", "fields": {"branch": "{event.branch}"}, "title": "Open a pull request"}
  ]}`

type triggerLab struct {
	t        *testing.T
	m        *extensions.Manager
	key      string
	project  string
	log      *command.Log
	runner   *command.Runner
	center   *notify.Center
	readOnly bool
	fired    *triggers
}

func newTriggerLab(t *testing.T) *triggerLab {
	t.Helper()
	tools := t.TempDir()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	name := triggerTool
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	data, err := os.ReadFile(self)
	if err == nil {
		err = os.WriteFile(filepath.Join(tools, name), data, 0o755)
	}
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", tools+string(os.PathListSeparator)+os.Getenv("PATH"))

	config := t.TempDir()
	prefs := filepath.Join(config, "prefs.json")
	dir := filepath.Join(extensions.Dir(prefs), "triggered")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	for file, text := range map[string]string{extensions.ManifestName: triggered, "index.html": "<!doctype html><title>x</title>"} {
		if err := os.WriteFile(filepath.Join(dir, file), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	m, note := extensions.Open(extensions.Options{Dir: extensions.Dir(prefs), Consent: extensions.ConsentPath(prefs),
		Data: filepath.Join(config, "data")})
	if note != "" {
		t.Fatal(note)
	}
	l := &triggerLab{t: t, m: m, key: "user:triggered", project: t.TempDir(), log: command.OpenLog("")}
	e, ok := m.Find(l.key, l.project)
	if !ok || len(e.Problems) > 0 {
		t.Fatalf("the extension: %v %+v", ok, e.Problems)
	}
	if _, err := m.Allow(l.key, l.project, e.Digest); err != nil {
		t.Fatal(err)
	}
	l.runner = command.New(command.Options{Publish: func(string, any) {}, Forget: func(string) {}, Log: l.log,
		Extensions: extensionActs{m}, Locked: func() bool { return l.readOnly }})
	t.Cleanup(l.runner.Close)
	l.center, _ = notify.Open(notify.Options{})
	l.fired = newTriggers(triggers{
		m: m, logger: log.New(io.Discard, "", 0), readOnly: func() bool { return l.readOnly },
		commands: func() *command.Runner { return l.runner }, log: func() *command.Log { return l.log },
		notes: func() *notify.Center { return l.center }, recent: func() {},
	})
	return l
}

func (l *triggerLab) end(seq int64) {
	now := time.Now()
	l.fired.fire(context.Background(), extensions.RunEvent{Seq: seq, Name: notify.EventRunEnded, At: now.UnixMilli(),
		Data: map[string]any{"run": "r1", "project": l.project, "outcome": "finished", "branch": "feat/login", "goal": "x"}}, now)
}

func (l *triggerLab) firings() []extensions.FiredRecord {
	e, _ := l.m.Find(l.key, l.project)
	return e.Fired
}

// waitFor waits for the command log to hold n entries, the last one ended.
func (l *triggerLab) waitFor(n int) []command.Entry {
	l.t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		if got := l.log.Recent(); len(got) >= n {
			return got
		}
		time.Sleep(20 * time.Millisecond)
	}
	l.t.Fatalf("the command log has %+v", l.log.Recent())
	return nil
}

func TestARunEventRunsItsReadAndOffersItsChangeOnce(t *testing.T) {
	l := newTriggerLab(t)
	l.end(1)

	entries := l.waitFor(1)
	if e := entries[0]; e.Kind != command.ExtensionKind || e.Line != "forge-trigger-tool note feat/login" || e.State != command.Done ||
		e.Extension != "triggered" || e.Trigger != "run.ended #1" {
		t.Fatalf("the read's entry: %+v", e)
	}
	notes := l.center.List().Notes
	if len(notes) != 1 || notes[0].Offer == nil || notes[0].Title != "Open a pull request" {
		t.Fatalf("the bell: %+v", notes)
	}
	offer := *notes[0].Offer
	if offer.Key != l.key || offer.Project != l.project || offer.Action != "open-pr" || offer.Fields["branch"] != "feat/login" ||
		offer.Line != "forge-trigger-tool pr feat/login" || offer.Trigger != "run.ended #1" {
		t.Fatalf("the offer: %+v", offer)
	}
	if got := l.firings(); len(got) != 2 || got[0].Outcome != extensions.FiredOffered || got[1].Outcome != extensions.FiredRan {
		t.Fatalf("the firings: %+v", got)
	}
	// The offer is the dialog's request: the runner takes it, and logs it with its event.
	body, _ := json.Marshal(map[string]any{"kind": command.ExtensionKind, "extension": offer.Key, "project": offer.Project,
		"action": offer.Action, "fields": offer.Fields, "trigger": offer.Trigger})
	state, err := l.runner.Prepare(context.Background(), body)
	if err != nil || state.Line != offer.Line || state.Trigger != "run.ended #1" {
		t.Fatalf("the offer prepared: %+v %v", state, err)
	}

	// The same event again (a page reloaded, the app restarted): nothing more.
	l.end(1)
	if notes := l.center.List().Notes; len(notes) != 1 || len(l.log.Recent()) != 1 {
		t.Fatalf("fired twice: %+v %+v", notes, l.log.Recent())
	}
}

func TestAChangeRunsWithoutAskingOnlyWithTheSwitchAndNeverReadOnly(t *testing.T) {
	l := newTriggerLab(t)
	if _, err := l.m.SetAuto(l.key, l.project, 1, true); err != nil {
		t.Fatal(err)
	}
	l.end(1)
	entries := l.waitFor(2)
	var change command.Entry
	for _, e := range entries {
		if strings.Contains(e.Line, " pr ") {
			change = e
		}
	}
	if change.State != command.Done || change.Trigger != "run.ended #1" || change.Extension != "triggered" {
		t.Fatalf("the change's entry: %+v", entries)
	}
	if notes := l.center.List().Notes; len(notes) != 0 {
		t.Fatalf("the bell offered a change that ran: %+v", notes)
	}

	// Read-only: the read runs, the change neither runs nor waits in the bell.
	l.readOnly = true
	l.end(2)
	entries = l.waitFor(3)
	if len(entries) != 3 || len(l.center.List().Notes) != 0 {
		t.Fatalf("read-only: %+v %+v", entries, l.center.List().Notes)
	}
	if got := l.firings(); got[0].Outcome != extensions.FiredReadOnly {
		t.Fatalf("the firings: %+v", got)
	}
}
