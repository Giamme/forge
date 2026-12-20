package command

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
	"time"
)

// fakeActs prepares an extension's action as the broker would: the test binary, in fake forge's echo.
type fakeActs struct {
	t   *testing.T
	dir string
	got []string // key, project, params of each call
}

func (f *fakeActs) PrepareAct(key, project string, params json.RawMessage) (ExtensionAct, error) {
	f.got = append(f.got, key+" "+project+" "+string(params))
	if key != "user:github" {
		return ExtensionAct{}, &Invalid{Detail: "the extension is not on"}
	}
	exe, err := os.Executable()
	if err != nil {
		f.t.Fatal(err)
	}
	return ExtensionAct{
		Extension: "github", Argv: []string{exe, "pr", "merge", "12"}, Shown: []string{"gh", "pr", "merge", "12"},
		Dir: f.dir, Env: []string{"FAKE_FORGE=echo", "PATH=" + os.Getenv("PATH")}, Stdin: []byte("a body"),
		Timeout: 30 * time.Second, Destructive: true,
	}, nil
}

func TestAnExtensionsChangeRunsAsTheAppsOwnCommand(t *testing.T) {
	acts := &fakeActs{t: t, dir: t.TempDir()}
	h := newHarness(t, "fail", func(o *Options) { o.Extensions = acts })
	state := h.prepare(`{"kind": "extension.act", "extension": "user:github", "project": "/src/app", "action": "merge", "fields": {"number": 12}}`)
	if state.Kind != ExtensionKind || state.Line != "gh pr merge 12" || state.Extension != "github" || !state.Destructive ||
		state.Input != "a body" || state.Copy != "printf '%s' 'a body' | gh pr merge 12" || state.State != Prepared {
		t.Fatalf("%+v", state)
	}
	if len(acts.got) != 1 || acts.got[0] != `user:github /src/app {"fields":{"number":12},"name":"merge"}` {
		t.Fatalf("asked %v", acts.got)
	}
	if _, err := os.Stat(h.mark); err == nil {
		t.Fatal("prepared, it ran")
	}
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	done := h.finished(state.ID)
	if done.State != Done {
		t.Fatalf("%+v", done)
	}
	var said struct {
		Args  []string `json:"args"`
		Stdin string   `json:"stdin"`
	}
	out := ""
	for _, s := range done.Output {
		out += s.Text
	}
	// Its own environment: the app's fake forge mode (fail) is not in it, the action's (echo) is.
	if json.Unmarshal([]byte(strings.TrimSpace(out)), &said) != nil || strings.Join(said.Args, " ") != "pr merge 12" || said.Stdin != "a body" {
		t.Fatalf("output %q", out)
	}
	entries := h.log.Recent()
	if len(entries) != 1 || entries[0].Extension != "github" || entries[0].Kind != ExtensionKind || entries[0].Line != "gh pr merge 12" {
		t.Fatalf("log %+v", entries)
	}

	// A call the broker refuses prepares nothing.
	_, err := h.runner.Prepare(context.Background(), []byte(`{"kind": "extension.act", "extension": "user:other", "action": "merge"}`))
	var bad *Invalid
	if !errors.As(err, &bad) {
		t.Fatalf("refused: %v", err)
	}
	if _, err := h.runner.Prepare(context.Background(), []byte(`{"kind": "extension.act", "extension": "user:github"}`)); err == nil {
		t.Fatal("no action")
	}
}

func TestAnExtensionsChangeRunsInAnEmptyFolderAndNeverInReadOnlyMode(t *testing.T) {
	acts := &fakeActs{t: t}
	h := newHarness(t, "echo", func(o *Options) { o.Extensions = acts; o.ReadOnly = true })
	state := h.prepare(`{"kind": "extension.act", "extension": "user:github", "action": "merge"}`)
	if !state.ReadOnly {
		t.Fatalf("%+v", state)
	}
	if _, err := h.runner.Start(state.ID); err == nil {
		t.Fatal("read-only mode runs it")
	}
	root := t.TempDir()
	tempRoot = root
	t.Cleanup(func() { tempRoot = "" })
	h = newHarness(t, "echo", func(o *Options) { o.Extensions = acts })
	state = h.prepare(`{"kind": "extension.act", "extension": "user:github", "action": "merge"}`)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	if done := h.finished(state.ID); done.State != Done {
		t.Fatalf("%+v", done)
	}
	if left, _ := os.ReadDir(root); len(left) != 0 {
		t.Fatalf("the empty folder stays: %v", left)
	}
	// No extensions here: nothing of theirs runs.
	h = newHarness(t, "echo")
	if _, err := h.runner.Prepare(context.Background(), []byte(`{"kind": "extension.act", "extension": "user:github", "action": "merge"}`)); err == nil {
		t.Fatal("prepared with no extensions")
	}
}
