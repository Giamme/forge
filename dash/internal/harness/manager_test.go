package harness

import (
	"context"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
)

// rig is a Manager on a laid-out machine: codex installed with npm, claude with its installer, the
// other four missing; channels that answer codex 0.180.0 and claude 2.1.349.
type rig struct {
	t        *testing.T
	m        *Manager
	opts     Options
	home     string
	channels *channels

	mu        sync.Mutex
	installed map[string]string // binary → the version it prints
	settings  map[string]string
	published map[string]int
	auto      []string
	now       time.Time
}

func newRig(t *testing.T, change func(*Options)) *rig {
	t.Helper()
	unixOnly(t)
	r := &rig{t: t, home: t.TempDir(), settings: map[string]string{}, published: map[string]int{},
		installed: map[string]string{"codex": "codex-cli 0.178.0", "claude": "2.1.349 (Claude Code)"}, now: time.UnixMilli(1_700_000_000_000)}
	npm := filepath.Join(r.home, "npm")
	program(t, filepath.Join(npm, "bin", "npm"), "10.9.0")
	program(t, filepath.Join(npm, "lib", "node_modules", "@openai", "codex", "bin", "codex.js"), "")
	link(t, filepath.Join("..", "lib", "node_modules", "@openai", "codex", "bin", "codex.js"), filepath.Join(npm, "bin", "codex"))
	claude := program(t, filepath.Join(r.home, ".local", "share", "claude", "versions", "2.1.349"), "")
	link(t, claude, filepath.Join(r.home, ".local", "bin", "claude"))
	r.channels = newChannels(t, map[string]string{
		"/npm/@openai%2Fcodex/latest":             `{"version":"0.180.0"}`,
		"/npm/@anthropic-ai%2Fclaude-code/latest": `{"version":"2.1.349"}`,
	})
	checker := r.channels.checker()
	checker.Now = r.clock
	r.opts = Options{
		Catalogue: catalogue(t),
		System: System{GOOS: runtime.GOOS, Home: r.home, Path: pathList(filepath.Join(npm, "bin"), filepath.Join(r.home, ".local", "bin")),
			Version: r.version, Now: r.clock},
		Checker:  checker,
		StateDir: filepath.Join(r.home, "state"),
		Publish: func(topic string, _ any) {
			r.mu.Lock()
			r.published[topic]++
			r.mu.Unlock()
		},
		Setting: func(key string) string {
			r.mu.Lock()
			defer r.mu.Unlock()
			return r.settings[key]
		},
		Forge: true,
		Now:   r.clock,
		AutoUpdate: func(id string) error {
			r.mu.Lock()
			r.auto = append(r.auto, id)
			r.mu.Unlock()
			return nil
		},
	}
	if change != nil {
		change(&r.opts)
	}
	r.m = NewManager(r.opts)
	return r
}

func (r *rig) clock() time.Time {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.now
}

func (r *rig) advance(d time.Duration) {
	r.mu.Lock()
	r.now = r.now.Add(d)
	r.mu.Unlock()
}

func (r *rig) version(_ context.Context, path string) (string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.installed[filepath.Base(path)], nil
}

func (r *rig) set(key, value string) {
	r.mu.Lock()
	r.settings[key] = value
	r.mu.Unlock()
}

func (r *rig) install(binary, out string) {
	r.mu.Lock()
	r.installed[binary] = out
	r.mu.Unlock()
}

func (r *rig) count(topic string) int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.published[topic]
}

func (r *rig) autoUpdates() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]string{}, r.auto...)
}

func TestTheReportShowsEachHarnessWithWhatItsKeysDo(t *testing.T) {
	r := newRig(t, nil)
	if got := r.m.Report(); len(got.Harnesses) != 0 || got.Harnesses == nil || got.Looked == nil {
		t.Errorf("before the first scan: %+v", got.Scan)
	}
	r.m.Scan(context.Background())
	report := r.m.Report()
	if len(report.Harnesses) != 11 || report.Scanning || report.Checks != "daily" || report.Updates != "ask" ||
		report.Platform != runtime.GOOS || !report.Forge || report.ReadOnly {
		t.Fatalf("report %+v", report)
	}
	if got := report.Update["codex"].Lines; !reflect.DeepEqual(got, []string{"npm install -g @openai/codex@latest", "codex --version", "forge doctor"}) {
		t.Errorf("codex's update runs %v", got)
	}
	if got := report.Update["claude"].Lines; !reflect.DeepEqual(got, []string{"claude update", "claude --version", "forge doctor"}) {
		t.Errorf("claude's update runs %v", got)
	}
	if len(report.Update) != 2 || len(report.Install) != 9 || len(report.Install["grok"]) == 0 {
		t.Errorf("updates for %d, installs for %d", len(report.Update), len(report.Install))
	}
	if report.Link == nil || !reflect.DeepEqual(report.Link.Lines, []string{"forge install"}) {
		t.Errorf("link %+v", report.Link)
	}
	if r.count(Topic) < 2 {
		t.Errorf("published the report %d times: once as the scan starts, once as it ends", r.count(Topic))
	}
}

func TestChecksAskOnlyAboutInstalledHarnessesAndOnlyWhenAllowed(t *testing.T) {
	r := newRig(t, nil)
	r.m.Scan(context.Background())
	r.set(ChecksSetting, "off")
	r.m.Check(context.Background(), false)
	if asked := r.channels.requests(); len(asked) != 0 {
		t.Fatalf("checks are off, and the app asked %v", asked)
	}
	r.m.Check(context.Background(), true) // Check now
	asked := r.channels.requests()
	if len(asked) != 2 {
		t.Fatalf("asked %v: only codex and claude are installed", asked)
	}
	report := r.m.Report()
	if got := report.Newest["codex"]; got.State != UpdateReady || got.Version != "0.180.0" {
		t.Errorf("codex: %+v", got)
	}
	if got := report.Newest["claude"]; got.State != Current {
		t.Errorf("claude: %+v", got)
	}
	if report.LastCheck != r.clock().UnixMilli() || report.Checks != "off" {
		t.Errorf("last check %d, checks %q", report.LastCheck, report.Checks)
	}

	// codex updated by hand: the next scan makes it current, before any new check.
	r.install("codex", "codex-cli 0.180.0")
	r.m.Scan(context.Background())
	if got := r.m.Report().Newest["codex"]; got.State != Current {
		t.Errorf("codex at the newest: %+v", got)
	}

	// Offline, what was read last stays.
	r.channels.server.Close()
	r.m.Check(context.Background(), true)
	got := r.m.Report().Newest["codex"]
	if got.Version != "0.180.0" || got.Detail != "not checked again: the npm registry could not be reached" {
		t.Errorf("offline: %+v", got)
	}
}

// What a computer without a network could not ask is asked at the next look, not a day later, and what was read before keeps the
// time it was read at.
func TestACheckThatNothingAnsweredIsMadeAgainSoon(t *testing.T) {
	r := newRig(t, nil)
	ctx, npm := context.Background(), r.opts.Checker.NPM
	r.m.Scan(ctx)
	r.m.Check(ctx, false)
	read := r.clock().UnixMilli()
	if r.m.Report().NoAnswer || r.m.checkDue() {
		t.Error("the channel answered: it is asked again in a day")
	}
	r.advance(25 * time.Hour)
	r.opts.Checker.NPM = "http://127.0.0.1:1/npm" // nobody is there
	r.m.Check(ctx, false)
	report := r.m.Report()
	if !report.NoAnswer || report.LastCheck != r.clock().UnixMilli() || !r.m.checkDue() {
		t.Errorf("nothing answered, and it is due %v: %+v", r.m.checkDue(), report)
	}
	if got := report.Newest["claude"]; got.State != Current || got.Checked != read {
		t.Errorf("what was read before: %+v, and it was read at %d", got, read)
	}
	if again := NewManager(r.opts); !again.Report().NoAnswer || !again.checkDue() {
		t.Error("after a restart nobody knows that nothing answered")
	}
	r.opts.Checker.NPM = npm
	r.m.Check(ctx, false)
	if r.m.Report().NoAnswer || r.m.checkDue() {
		t.Error("the channel answers again")
	}
}

func TestASessionIsGoneOnWithInItsHarnesssOwnWords(t *testing.T) {
	r := newRig(t, nil)
	r.m.Scan(context.Background())
	const session = "d0849fa6-1eef-458f-825a-d81a38dd431f"
	home := t.TempDir()
	for _, c := range []struct {
		id, home string
		words    []string
		env      map[string]string
	}{
		{"claude", "", []string{"--resume", session}, nil},
		{"claude", home, []string{"--resume", session}, map[string]string{"CLAUDE_CONFIG_DIR": home}},
		{"codex", home, []string{"resume", session}, map[string]string{"CODEX_HOME": home}},
	} {
		argv, title, env, err := r.m.Resume(c.id, session, "/work/shop", c.home)
		if err != nil || !slices.Equal(argv[1:], c.words) || title != c.id+" · shop" || !maps.Equal(env, c.env) {
			t.Errorf("%s: %q %q %v %v", c.id, argv, title, env, err)
		}
	}
	// Each harness that can go on with one says where it keeps its sessions.
	words := map[string]string{}
	for _, entry := range r.opts.Catalogue.Harnesses {
		if (entry.Resume != nil) != (homes[entry.ID] != "") {
			t.Errorf("%s: resume %+v, its folder %q", entry.ID, entry.Resume, homes[entry.ID])
		}
		if entry.Resume != nil {
			words[entry.ID] = entry.Resume.Text
		}
	}
	if !maps.Equal(words, map[string]string{"codex": "resume", "claude": "--resume", "openclaude": "--resume", "pi": "--session", "kimi": "--session", "copilot": "--session-id", "qwen": "--resume"}) {
		t.Errorf("resumed with %v", words)
	}
	if _, _, _, err := r.m.Resume("claude", "-p", "", ""); err == nil {
		t.Error("a flag went through as a session")
	}
}

func TestTheLastScanAndChecksOutliveARestart(t *testing.T) {
	r := newRig(t, nil)
	r.m.Scan(context.Background())
	r.m.Check(context.Background(), true)
	again := NewManager(r.opts)
	report := again.Report()
	if len(report.Harnesses) != 11 || report.Newest["codex"].Version != "0.180.0" || report.LastCheck == 0 {
		t.Errorf("after a restart: %+v", report)
	}
	if again.checkDue() {
		t.Error("a check is due right after one ran")
	}
}

func TestAScanOfAnotherForgeIsNotUsed(t *testing.T) {
	r := newRig(t, nil)
	r.m.Scan(context.Background())
	path := filepath.Join(r.opts.StateDir, "harnesses.json")
	kept, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	for name, text := range map[string]string{
		"a harness that this one does not have": strings.Replace(string(kept), `"id":"codex"`, `"id":"older"`, 1),
		"no harness names":                      strings.ReplaceAll(string(kept), `"id":"`, `"was":"`),
		"zeros":                                 string(make([]byte, 100)),
	} {
		if text == string(kept) {
			t.Fatalf("%s: nothing was changed in %s", name, kept)
		}
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		if got := NewManager(r.opts).Report(); len(got.Harnesses) != 0 {
			t.Errorf("%s: used %+v", name, got.Harnesses)
		}
	}
}

func TestChecksAreDueOnceADay(t *testing.T) {
	r := newRig(t, nil)
	if !r.m.checkDue() {
		t.Error("never checked: due")
	}
	r.m.Scan(context.Background())
	r.m.Check(context.Background(), false)
	if r.m.checkDue() {
		t.Error("due right after a check")
	}
	r.advance(25 * time.Hour)
	if !r.m.checkDue() {
		t.Error("not due a day later")
	}
	r.set(ChecksSetting, "off")
	if r.m.checkDue() {
		t.Error("due with checks off")
	}
}

func TestRunScansThenChecksUntilStopped(t *testing.T) {
	r := newRig(t, func(o *Options) { o.Tick = 10 * time.Millisecond })
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		r.m.Run(ctx)
		close(done)
	}()
	deadline := time.Now().Add(5 * time.Second)
	for len(r.channels.requests()) < 2 && time.Now().Before(deadline) {
		time.Sleep(5 * time.Millisecond)
	}
	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("Run did not stop")
	}
	if len(r.m.Report().Harnesses) != 11 || len(r.channels.requests()) != 2 {
		t.Errorf("Run: %d harnesses, asked %v (one daily check)", len(r.m.Report().Harnesses), r.channels.requests())
	}
}

func TestPlansAreMadeForTheRunner(t *testing.T) {
	r := newRig(t, nil)
	r.m.Scan(context.Background())
	var invalid *command.Invalid
	cases := []struct {
		kind, id, channel string
		lines             []string
		refused           string
	}{
		{"harness.update", "codex", "", []string{"npm install -g @openai/codex@latest", "codex --version", "forge doctor"}, ""},
		{"harness.install", "grok", "installer", []string{"curl -fsSL https://x.ai/cli/unified/install.sh | bash"}, ""},
		{"harness.link", "", "", []string{"forge install"}, ""},
		{"harness.install", "codex", "npm", nil, "codex is installed already"},
		{"harness.update", "grok", "", nil, "grok is not installed: install it first"},
		{"harness.update", "cursor", "", nil, `"cursor" is not one of forge's harnesses`},
		{"harness.install", "cursor", "npm", nil, `"cursor" is not one of forge's harnesses`},
		{"harness.install", "openclaude", "brew", nil, `openclaude has no channel "brew" on this system`},
		{"harness.remove", "codex", "", nil, "unknown kind harness.remove"},
	}
	for _, tc := range cases {
		plan, err := r.m.Plan(tc.kind, tc.id, tc.channel)
		switch {
		case tc.refused != "":
			if !errors.As(err, &invalid) || !strings.Contains(err.Error(), tc.refused) {
				t.Errorf("%s %s: %v, want refused: %q", tc.kind, tc.id, err, tc.refused)
			}
		case err != nil:
			t.Errorf("%s %s: %v", tc.kind, tc.id, err)
		case !reflect.DeepEqual(r.m.plan.lines(plan), tc.lines):
			t.Errorf("%s %s runs %v, want %v", tc.kind, tc.id, r.m.plan.lines(plan), tc.lines)
		}
	}

	// antigravity, once installed by its installer, has no update command: the app does not run one.
	program(t, filepath.Join(r.home, ".local", "bin", "agy"), "")
	r.install("agy", "1.2.0")
	r.m.Scan(context.Background())
	_, err := r.m.Plan("harness.update", "antigravity", "")
	if !errors.As(err, &invalid) || !strings.Contains(err.Error(), "the app does not run this one: Antigravity documents no update command") ||
		!strings.Contains(err.Error(), "install.sh") {
		t.Errorf("antigravity's update: %v", err)
	}
}

// TestAnInstallThatNeedsAnAdministratorIsLeftToThePerson: the scan learns where npm puts a harness.
func TestAnInstallThatNeedsAnAdministratorIsLeftToThePerson(t *testing.T) {
	r := newRig(t, func(o *Options) {
		o.System.NPMFolder = func(context.Context) string { return "/usr/local/lib/node_modules" }
		o.System.MayChange = func(dir string) bool { return !strings.HasPrefix(dir, "/usr") }
	})
	r.m.Scan(context.Background())
	installs := r.m.Report().Install["openclaude"]
	i := slices.IndexFunc(installs, func(a Action) bool { return a.Channel == "npm" })
	if i < 0 || installs[i].Manual == nil || !installs[i].Manual.Runs || !strings.HasPrefix(installs[i].Manual.Copy, "sudo ") {
		t.Fatalf("its installs: %+v", installs)
	}
	if _, err := r.m.Plan("harness.install", "openclaude", "npm"); err == nil || !strings.Contains(err.Error(), "the app does not run this one: npm keeps its packages in /usr/local/lib/node_modules") {
		t.Errorf("the app runs it: %v", err)
	}
}

func TestAnUpdateWaitsForWhatUsesItsHarness(t *testing.T) {
	sessions := []Use{{Harness: "codex", Kind: "session", Title: "codex · app"}}
	fetch := forgeData(map[string]string{
		"/api/runs": `{"runs":[{"key":"a82592c2685b","counts":{"RUNNING":1}}]}`,
		"/api/runs/a82592c2685b": `{"goal":"Add a dark theme","tasks":[{"id":"t1","executions":[
			{"id":"x","role":"dwarf","state":"running","started":1700000000,"model":{"alias":"astra","harness":"claude"}}]}],
			"timeline":{"runs":[],"verifications":[]}}`,
	})
	r := newRig(t, func(o *Options) {
		o.Sessions = func() []Use { return sessions }
		o.Fetch = fetch
	})
	for id, want := range map[string][]string{"codex": {"the session codex · app"}, "claude": {"t1 · dwarf"}, "grok": nil} {
		got, err := r.m.InUse(context.Background(), id)
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Errorf("InUse(%s) = %v %v, want %v", id, got, err, want)
		}
	}
	uses, err := r.m.Usage(context.Background())
	if err != nil || len(uses) != 2 {
		t.Errorf("Usage = %v %v", uses, err)
	}

	// forge's agents cannot be read: an update must not start blind, unless a session already holds it.
	r.m.opts.Fetch = forgeData(nil)
	if _, err := r.m.InUse(context.Background(), "claude"); err == nil {
		t.Error("InUse(claude) with forge unreadable: no error")
	}
	if got, err := r.m.InUse(context.Background(), "codex"); err != nil || len(got) != 1 {
		t.Errorf("InUse(codex) with forge unreadable: %v %v", got, err)
	}
}

func TestTheHistoryRecordsWhatEachCommandChanged(t *testing.T) {
	r := newRig(t, nil)
	r.m.Scan(context.Background())
	// A record is kept first and told a moment later: waitFor waits for both.
	waitFor := func(n int) []Record {
		t.Helper()
		deadline := time.Now().Add(5 * time.Second)
		for time.Now().Before(deadline) {
			if got := r.m.History(10); len(got) >= n && r.count(HistoryTopic) >= n {
				return got
			}
			time.Sleep(5 * time.Millisecond)
		}
		t.Fatalf("the history has %d records and was told %d times, want %d", len(r.m.History(10)), r.count(HistoryTopic), n)
		return nil
	}

	r.install("codex", "codex-cli 0.180.0")
	r.m.Ended("harness.update", "codex", command.State{State: command.Stopped, Detail: "cancelled before it ran"}) // never ran: not kept
	r.m.Ended("harness.update", "codex", command.State{State: command.Done, Started: 1, Line: "npm install -g @openai/codex@latest"})
	got := waitFor(1)[0]
	want := Record{At: r.clock().UnixMilli(), Harness: "codex", Action: "update", From: "0.178.0", To: "0.180.0", Result: "done",
		Detail: "forge doctor finds it", Line: "npm install -g @openai/codex@latest"}
	if got != want {
		t.Errorf("record %+v, want %+v", got, want)
	}

	exit := 1
	r.m.Ended("harness.install", "grok", command.State{State: command.Failed, Started: 1, Exit: &exit, Output: []command.Segment{
		{Stream: "out", Text: "Downloading grok...\n"}, {Stream: "err", Text: "curl: (22) The requested URL returned error: 404\n\n"}}})
	if got := waitFor(2)[0]; got.Result != "failed" || got.Detail != "curl: (22) The requested URL returned error: 404" || got.To != "" {
		t.Errorf("a failed install: %+v", got)
	}
	r.m.Ended("harness.link", "", command.State{State: command.Done, Started: 1, Line: "forge install"})
	if got := waitFor(3)[0]; got.Harness != "forge" || got.Action != "link" || got.Result != "done" {
		t.Errorf("forge linked: %+v", got)
	}
	r.m.Ended("harness.update", "claude", command.State{State: command.Timeout, Started: 1, Detail: "its time ran out (20m0s)"})
	if got := waitFor(4)[0]; got.Detail != "its time ran out (20m0s)" || got.Result != command.Timeout {
		t.Errorf("an update that ran out of time: %+v", got)
	}
	if got := r.m.History(10); len(got) != 4 {
		t.Errorf("the history keeps %d records: the update cancelled before it ran is not one", len(got))
	}
	if got := r.count(HistoryTopic); got != 4 {
		t.Errorf("the history was told %d times, want once a record", got)
	}
	if got := failure(command.State{State: command.Failed, Exit: &exit}); got != "it exited 1" {
		t.Errorf("a failure with no output: %q", got)
	}
}

func TestAutomaticUpdatesStartOncePerVersionOnlyWhenAllowed(t *testing.T) {
	r := newRig(t, nil)
	r.m.Scan(context.Background())
	r.m.Check(context.Background(), true)
	if got := r.autoUpdates(); len(got) != 0 {
		t.Fatalf("updates are the user's to start, and %v started", got)
	}
	r.set(UpdatesSetting, "idle")
	r.m.Check(context.Background(), true)
	r.m.Check(context.Background(), true)
	if got := r.autoUpdates(); !reflect.DeepEqual(got, []string{"codex"}) {
		t.Errorf("automatic updates %v, want codex once", got)
	}
	if report := r.m.Report(); report.Updates != "idle" {
		t.Errorf("updates setting %q", report.Updates)
	}

	// A version the user skipped is never installed by itself.
	skipped := newRig(t, nil)
	skipped.set(UpdatesSetting, "idle")
	skipped.set(SkipSetting+"codex", "0.180.0")
	skipped.m.Scan(context.Background())
	skipped.m.Check(context.Background(), true)
	if got := skipped.autoUpdates(); len(got) != 0 {
		t.Errorf("codex 0.180.0 was skipped, and %v started", got)
	}

	readOnly := newRig(t, func(o *Options) { o.ReadOnly = true })
	readOnly.set(UpdatesSetting, "idle")
	readOnly.m.Scan(context.Background())
	readOnly.m.Check(context.Background(), true)
	if got := readOnly.autoUpdates(); len(got) != 0 {
		t.Errorf("read only, and %v started", got)
	}
}
