package command

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"slices"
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

// AllowControl lets user:github ask to answer a task, and nothing else.
func (f *fakeActs) AllowControl(key, kind string) (string, error) {
	f.got = append(f.got, key+" "+kind)
	if key != "user:github" || kind != "control.answer" {
		return "", &Invalid{Detail: kind + " is not on the extension's controls list"}
	}
	return "github", nil
}

// Skills knows user:github, whose skill is for the person's agents, one that is off, and one that a repository keeps.
func (f *fakeActs) Skills(key, project string) (BroughtSkills, error) {
	f.got = append(f.got, key+" "+project)
	switch key {
	case "user:github":
		return BroughtSkills{ID: "github", On: true, Folders: []string{"/data/github/skills/forge-github"}}, nil
	case "user:off":
		return BroughtSkills{ID: "off", Folders: []string{"/data/off/skills/off"}}, nil
	case "user:broken":
		return BroughtSkills{ID: "broken", On: true}, errors.New("its skill cannot be read")
	case "user:bare":
		return BroughtSkills{ID: "bare", On: true}, nil
	case "project:board":
		return BroughtSkills{ID: "board", On: true, Folders: []string{"/work/shop/a", "/work/shop/b"}, Repo: project}, nil
	}
	return BroughtSkills{}, &Invalid{Detail: "there is no such extension"}
}

// The page names an extension, and the server its folders. The line in the log and in the dialog is forge's own.
func TestTheSkillsOfAnExtensionAreForgesCommands(t *testing.T) {
	h := newHarness(t, "echo", func(o *Options) { o.Extensions = &fakeActs{t: t} })
	for request, line := range map[string]string{
		`{"kind":"skills.install","extension":"user:github","expect":"0123456789abcdef"}`: "forge skills install --extension github --from /data/github/skills/forge-github --expect 0123456789abcdef --yes --json --as-saved",
		`{"kind":"skills.install","extension":"user:github","force":true}`:                "forge skills install --extension github --from /data/github/skills/forge-github --yes --force --json --as-saved",
		`{"kind":"skills.install","extension":"project:board","root":"/work/shop"}`:       "forge skills install --extension board --from /work/shop/a --from /work/shop/b --in-repo /work/shop --yes --json --as-saved",
		`{"kind":"skills.update","extension":"user:github"}`:                              "forge skills update --extension github --from /data/github/skills/forge-github --json --as-saved",
		`{"kind":"skills.update","extension":"user:github","expect":"0123456789abcdef"}`:  "forge skills update --extension github --from /data/github/skills/forge-github --expect 0123456789abcdef --json --as-saved",
		`{"kind":"skills.remove","extension":"user:github"}`:                              "forge skills remove --extension github --yes --json --as-saved",
		`{"kind":"skills.remove","extension":"user:broken"}`:                              "forge skills remove --extension broken --yes --json --as-saved",
		`{"kind":"skills.remove","extension":"user:off","force":true}`:                    "forge skills remove --extension off --yes --force --json --as-saved",
	} {
		state := h.prepare(request)
		if state.Line != line || state.State != Prepared || state.Extension == "" {
			t.Errorf("%s:\n%s (%s, of %q)", request, state.Line, state.State, state.Extension)
		}
	}
	state := h.prepare(`{"kind":"skills.install","extension":"user:github"}`)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	h.finished(state.ID)
	if log := h.log.Recent(); len(log) != 1 || log[0].Kind != "skills.install" || log[0].Extension != "github" || log[0].Line != state.Line {
		t.Errorf("the log has %+v", log)
	}
	for request, why := range map[string]string{
		`{"kind":"skills.install","extension":"user:off"}`:                          "is not on",
		`{"kind":"skills.update","extension":"user:off"}`:                           "is not on",
		`{"kind":"skills.install","extension":"user:bare"}`:                         "brings no skill",
		`{"kind":"skills.install","extension":"user:broken"}`:                       "cannot be read",
		`{"kind":"skills.install","extension":"user:nobody"}`:                       "no such extension",
		`{"kind":"skills.install","extension":"user:github","name":"pdf"}`:          "leave name",
		`{"kind":"skills.install","extension":"user:github","expect":"--force"}`:    "not a digest",
		`{"kind":"skills.install","name":"pdf","root":"/work/shop","dry_run":true}`: "for the skills of an extension",
	} {
		if _, err := h.runner.Prepare(context.Background(), []byte(request)); err == nil || !strings.Contains(err.Error(), why) {
			t.Errorf("%s: %v, not %q", request, err, why)
		}
	}
}

func TestAReadOnlyAppInstallsNoSkill(t *testing.T) {
	h := newHarness(t, "echo", func(o *Options) { o.Extensions = &fakeActs{t: t}; o.Locked = func() bool { return true } })
	for _, kind := range []string{"skills.install", "skills.update", "skills.remove"} {
		state := h.prepare(`{"kind":"` + kind + `","extension":"user:github"}`)
		if _, err := h.runner.Start(state.ID); !errors.Is(err, ErrReadOnly) {
			t.Errorf("%s: %v", kind, err)
		}
	}
	if log := h.log.Recent(); len(log) != 0 {
		t.Errorf("ran %+v", log)
	}
}

func TestAnExtensionsRunControlIsTheAppsOwnCommandAndNamesIt(t *testing.T) {
	acts := &fakeActs{t: t, dir: t.TempDir()}
	h := newHarness(t, "echo", func(o *Options) { o.Extensions = acts })
	state := h.prepare(`{"kind":"control.answer","run":"p1","task":"t1","text":"The value date.","extension":"user:github"}`)
	if state.Kind != "control.answer" || state.Extension != "github" || !strings.HasPrefix(state.Line, "forge control retry ") || state.State != Prepared {
		t.Fatalf("%+v", state)
	}
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	args, stdin := fakeSaw(t, h.finished(state.ID))
	if stdin != "The value date." || !slices.Contains(args, "--answer-file") || !slices.Contains(args, "ui") {
		t.Errorf("forge saw %q, read %q", args, stdin)
	}
	entries := h.log.Recent()
	if len(entries) != 1 || entries[0].Extension != "github" || entries[0].Kind != "control.answer" {
		t.Fatalf("log %+v", entries)
	}

	// A kind off its list, another extension, an empty key: refused, nothing prepared.
	for _, body := range []string{
		`{"kind":"control.stop","run":"p1","extension":"user:github"}`,
		`{"kind":"control.answer","run":"p1","task":"t1","text":"x","extension":"user:other"}`,
		`{"kind":"control.answer","run":"p1","task":"t1","text":"x","extension":""}`,
	} {
		var bad *Invalid
		if _, err := h.runner.Prepare(context.Background(), []byte(body)); !errors.As(err, &bad) {
			t.Errorf("%s: %v, want refused", body, err)
		}
	}
	// An app with no extensions runs no extension's control.
	bare := newHarness(t, "echo")
	var gone *Unavailable
	if _, err := bare.runner.Prepare(context.Background(), []byte(`{"kind":"control.answer","run":"p1","task":"t1","text":"x","extension":"user:github"}`)); !errors.As(err, &gone) {
		t.Errorf("no extensions: %v", err)
	}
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

func TestTheEndOfAnExtensionsChangeIsToldWithWhoAsked(t *testing.T) {
	ends := make(chan ActEnd, 4)
	var id string // the command that runs
	var h *harness
	h = newHarness(t, "echo", func(o *Options) {
		o.Extensions = &fakeActs{t: t}
		o.Acted = func(end ActEnd) {
			for _, state := range h.published(Topic(id)) {
				if state.Ended != 0 {
					t.Errorf("the page that asked for %s has its answer already", end.Action)
				}
			}
			ends <- end
		}
	})
	for body, want := range map[string]string{
		`{"kind": "extension.act", "extension": "user:github", "project": "/src/app", "action": "merge", "fields": {"number": 12}, "tool": "github__merge"}`: `{"key":"user:github","project":"/src/app","action":"merge","fields":{"number":12},"code":0,"tool":"github__merge"}`,
		`{"kind": "extension.act", "extension": "user:github", "action": "merge", "trigger": "run.ended #12"}`:                                               `{"key":"user:github","project":"","action":"merge","fields":{},"code":0,"trigger":"run.ended #12"}`,
	} {
		state := h.prepare(body)
		id = state.ID
		if _, err := h.runner.Start(state.ID); err != nil {
			t.Fatal(err)
		}
		h.finished(state.ID)
		select {
		case end := <-ends:
			if got, _ := json.Marshal(end); string(got) != want {
				t.Errorf("told %s\nwant %s", got, want)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("nothing was told of %s", body)
		}
	}
	// What was only prepared has no end.
	h.prepare(`{"kind": "extension.act", "extension": "user:github", "action": "merge"}`)
	h.runner.Close()
	if len(ends) != 0 {
		t.Fatalf("told %+v", <-ends)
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
