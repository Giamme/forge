package harness

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/userfile"
)

// The topics the manager publishes on.
const (
	Topic        = "harnesses"       // the Report
	HistoryTopic = "harness-history" // the newest records
)

// The settings the manager reads (the page writes them through /app/prefs).
const (
	ChecksSetting  = "harnesses.checks"  // "daily" (the default) or "off"
	UpdatesSetting = "harnesses.updates" // "ask" (the default: when I say so) or "idle" (when no session uses it)
	// SkipSetting + a harness's id is the version the user skipped: the panel stops offering it, and no
	// automatic update installs it.
	SkipSetting = "harness.skip."
)

// Options configure a Manager.
type Options struct {
	Catalogue *Catalogue
	System    System
	Checker   *Checker
	StateDir  string   // where the last scan and the history are kept; "" keeps them in memory
	Back      []Record // what TakeBack took back before the app began: the history keeps it
	Publish   func(topic string, data any)
	Setting   func(key string) string
	// Sessions are the harness sessions open in the app's terminals.
	Sessions func() []Use
	// Fetch reads forge's data (forge-ui's JSON API), for the agents running now.
	Fetch func(ctx context.Context, path string) ([]byte, error)
	Forge bool // forge was found: forge doctor and forge install can run
	App   App  // the app itself (self.go)
	// ForgeUnasked says that the person wants no daily look for a newer forge (FORGE_UPDATE_CHECK, forge setup).
	ForgeUnasked func() bool
	// Working names what the app has forge do now besides its runs, such as a plan that is being made.
	Working func() []string
	// Changing says whether the app itself is installing or updating a harness, or Forge, now.
	Changing func(id string) bool
	ReadOnly bool
	// Locked, when set, is the read-only setting, which can change while the app runs.
	Locked func() bool
	Now    func() time.Time
	// CheckEvery is how old the last update check may get before the next one (a day); Tick how often
	// that is looked at (30 minutes); Look how often whether another Forge or harness has come (5 seconds).
	CheckEvery time.Duration
	Tick       time.Duration
	Look       time.Duration
	// AutoUpdate starts the update of a harness, to run once nothing uses it, when the updates setting
	// says "idle". Nil: never.
	AutoUpdate func(harness string) error
}

// Manager keeps the last look at the harnesses and their newest versions, and plans and follows the
// commands that change them (it is the command runner's Harnesses).
type Manager struct {
	opts Options
	plan planner

	program os.FileInfo // the app's own, as it was when it started

	mu        sync.Mutex
	scan      Scan
	looked    string // the places of the harnesses as that scan began (look.go)
	self      Self
	newest    map[string]Newest
	lastCheck int64
	noAnswer  bool // the last check of all of them reached no channel
	scanning  bool
	again     bool // a scan was asked for while one ran
	checking  bool
	autoTried map[string]string // harness → the version an automatic update was started for
	history   *History
	ctx       context.Context // Run's: what the page asks for in the background stops with the app
}

// Report is what the Harnesses panel shows: the "harnesses" topic and GET /app/harnesses.
type Report struct {
	Scan
	Self      Self                `json:"self"` // Forge itself; in Newest and Update it is ForgeID
	Scanning  bool                `json:"scanning"`
	Checking  bool                `json:"checking"`
	Checks    string              `json:"checks"`
	Updates   string              `json:"updates"`
	LastCheck int64               `json:"last_check,omitempty"`
	NoAnswer  bool                `json:"no_answer,omitempty"` // the last check reached no channel: what Newest has is from before
	Newest    map[string]Newest   `json:"newest"`
	Update    map[string]*Action  `json:"update"`  // each installed harness's update
	Install   map[string][]Action `json:"install"` // each missing harness's installs, one per channel
	Link      *Action             `json:"link,omitempty"`
	Platform  string              `json:"platform"`
	ReadOnly  bool                `json:"read_only"`
	Forge     bool                `json:"forge"`
}

type cache struct {
	Scan      Scan              `json:"scan"`
	Newest    map[string]Newest `json:"newest"`
	LastCheck int64             `json:"last_check"`
	NoAnswer  bool              `json:"no_answer,omitempty"`
}

// NewManager returns a Manager with the last scan and checks it kept, if any.
func NewManager(opts Options) *Manager {
	if opts.Publish == nil {
		opts.Publish = func(string, any) {}
	}
	if opts.Setting == nil {
		opts.Setting = func(string) string { return "" }
	}
	if opts.Now == nil {
		opts.Now = time.Now
	}
	if opts.System.Getenv == nil {
		opts.System.Getenv = func(string) string { return "" }
	}
	if opts.CheckEvery <= 0 {
		opts.CheckEvery = 24 * time.Hour
	}
	if opts.Tick <= 0 {
		opts.Tick = 30 * time.Minute
	}
	if opts.Look <= 0 {
		opts.Look = 5 * time.Second
	}
	m := &Manager{opts: opts, newest: map[string]Newest{}, autoTried: map[string]string{},
		plan: planner{sys: opts.System, cat: opts.Catalogue, forge: opts.Forge}}
	m.program, _ = os.Stat(opts.App.Program)
	m.self = m.lookAtSelf(context.Background())
	m.history = OpenHistory(m.file("harness-history.jsonl"))
	for _, record := range opts.Back {
		m.history.Add(record)
	}
	if data, err := m.scanFile().Read(); err == nil && data != nil {
		var kept cache
		// One of another forge can hold other harnesses, which the catalogue does not have. The scan at the
		// start makes a new one.
		mine := func(f Found, id string) bool { return f.ID == id }
		if json.Unmarshal(data, &kept) == nil && slices.EqualFunc(kept.Scan.Harnesses, IDs, mine) {
			m.scan, m.lastCheck, m.noAnswer = kept.Scan, kept.LastCheck, kept.NoAnswer
			if kept.Newest != nil {
				m.newest = kept.Newest
			}
		}
	}
	return m
}

func (m *Manager) scanFile() *userfile.File {
	return &userfile.File{Path: m.file("harnesses.json"), Name: "the harnesses found", Most: 16 << 20}
}

func (m *Manager) file(name string) string {
	if m.opts.StateDir == "" {
		return ""
	}
	return filepath.Join(m.opts.StateDir, name)
}

// Catalogue is what the app knows about each harness.
func (m *Manager) Catalogue() *Catalogue { return m.opts.Catalogue }

// Run scans at once, then checks for updates as the setting says, until ctx is done.
func (m *Manager) Run(ctx context.Context) {
	m.mu.Lock()
	m.ctx = ctx
	m.mu.Unlock()
	m.Scan(ctx)
	go m.lookOut(ctx)
	ticker := time.NewTicker(m.opts.Tick)
	defer ticker.Stop()
	for {
		if m.checkDue() {
			m.Check(ctx, false)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// checkDue says whether to ask the channels now: a day after they were asked, or at the next look where none of them answered. The
// computer was offline then, and what is new need not wait for another day.
func (m *Manager) checkDue() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.checksSetting() == "daily" && (m.noAnswer || m.opts.Now().Sub(time.UnixMilli(m.lastCheck)) >= m.opts.CheckEvery)
}

func (m *Manager) checksSetting() string {
	if m.opts.Setting(ChecksSetting) == "off" {
		return "off"
	}
	return "daily"
}

func (m *Manager) updatesSetting() string {
	if m.opts.Setting(UpdatesSetting) == "idle" {
		return "idle"
	}
	return "ask"
}

// background is Run's context, once Run started.
func (m *Manager) background() context.Context {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.ctx == nil {
		return context.Background()
	}
	return m.ctx
}

// SettingsChanged is told the harness settings changed: the panel's report follows them, and with
// updates set to run once nothing uses a harness, those ready now start.
func (m *Manager) SettingsChanged() {
	m.publish()
	go m.autoUpdate()
}

// ScanSoon scans in the background (the panel's Scan): the topic carries the result.
func (m *Manager) ScanSoon() {
	ctx := m.background()
	go func() {
		m.Scan(ctx)
		m.checkNew(ctx)
	}()
}

// CheckSoon checks for updates in the background (the panel's Check now), even with daily checks off.
func (m *Manager) CheckSoon() { go m.Check(m.background(), true) }

// Scan looks at the machine again. A scan asked for while one runs runs once more after it.
func (m *Manager) Scan(ctx context.Context) {
	m.mu.Lock()
	if m.scanning {
		m.again = true
		m.mu.Unlock()
		return
	}
	m.scanning = true
	m.mu.Unlock()
	m.publish()
	for {
		places := m.places()
		scan, self := Discover(ctx, m.opts.System, m.opts.Catalogue), m.lookAtSelf(ctx)
		m.mu.Lock()
		m.scan, m.looked, m.self = scan, places, self
		again := m.again
		m.again = false
		if !again {
			m.scanning = false
		}
		m.mu.Unlock()
		m.save()
		m.publish()
		if !again || ctx.Err() != nil {
			if again {
				m.mu.Lock()
				m.scanning = false
				m.mu.Unlock()
			}
			return
		}
	}
}

// Check asks each installed harness's channel for its newest version. force: Check now, which runs
// even when the daily checks are off. Nothing is asked about a harness that is not installed.
func (m *Manager) Check(ctx context.Context, force bool) { m.check(ctx, force) }

// checkNew asks for the harnesses alone that have come since the last check, or are newer than what that one read. Without an answer
// a page could not say of one that was just installed whether there is anything to update.
func (m *Manager) checkNew(ctx context.Context) {
	var came []string
	m.mu.Lock()
	first := m.lastCheck == 0 // the one of all of them is to come
	for _, f := range m.scan.Harnesses {
		if read, asked := m.newest[f.ID]; f.State != Missing && (!asked || compare(read.Version, f.Version) == -1) {
			came = append(came, f.ID)
		}
	}
	m.mu.Unlock()
	if !first && len(came) > 0 {
		m.check(ctx, false, came...)
	}
}

// check asks for these harnesses, or for all of them and Forge.
func (m *Manager) check(ctx context.Context, force bool, only ...string) {
	m.mu.Lock()
	if m.checking || (!force && m.checksSetting() == "off") || m.opts.Checker == nil {
		m.mu.Unlock()
		return
	}
	m.checking = true
	scan, self := m.scan, m.self
	m.mu.Unlock()
	m.publish()
	results := map[string]Newest{}
	var wg sync.WaitGroup
	var resultsMu sync.Mutex
	ask := func(f Found, entry *Entry) {
		wg.Go(func() {
			newest := m.opts.Checker.Newest(ctx, f, entry, m.opts.System.GOOS)
			resultsMu.Lock()
			results[f.ID] = newest
			resultsMu.Unlock()
		})
	}
	for _, f := range scan.Harnesses {
		if f.State != Missing && (len(only) == 0 || slices.Contains(only, f.ID)) {
			entry, _ := m.opts.Catalogue.Entry(f.ID)
			ask(f, entry)
		}
	}
	if len(only) == 0 && self.Version != "" && (force || m.opts.ForgeUnasked == nil || !m.opts.ForgeUnasked()) {
		ask(self.found(), forgeEntry)
	}
	wg.Wait()
	m.mu.Lock()
	if ctx.Err() != nil { // the app ends, and what was not answered for that says nothing about a channel
		m.checking = false
		m.mu.Unlock()
		return
	}
	silent, answered := false, false
	for id, newest := range results {
		silent = silent || newest.State == Offline
		answered = answered || newest.State != Offline && newest.Source != ""
		if prev, ok := m.newest[id]; ok && newest.State == Offline && prev.Version != "" {
			prev.Detail = "not checked again: " + newest.Detail
			newest = prev // what was read last stays, with its time
		}
		m.newest[id] = newest
	}
	if len(only) == 0 {
		m.lastCheck, m.noAnswer = m.opts.Now().UnixMilli(), silent && !answered
	}
	m.checking = false
	m.mu.Unlock()
	m.save()
	m.publish()
	m.autoUpdate()
}

// readOnly says whether the app changes nothing now: the launch flag, or the setting.
func (m *Manager) readOnly() bool {
	return m.opts.ReadOnly || (m.opts.Locked != nil && m.opts.Locked())
}

// autoUpdate starts the updates that are ready, when the setting says to update once nothing uses a
// harness. Each newest version is tried once.
func (m *Manager) autoUpdate() {
	if m.opts.AutoUpdate == nil || m.readOnly() || m.updatesSetting() != "idle" {
		return
	}
	report := m.Report()
	for _, f := range report.Harnesses {
		newest := report.Newest[f.ID]
		action := report.Update[f.ID]
		if newest.State != UpdateReady || action == nil || action.Manual != nil || m.opts.Setting(SkipSetting+f.ID) == newest.Version {
			continue
		}
		m.mu.Lock()
		tried := m.autoTried[f.ID] == newest.Version
		m.autoTried[f.ID] = newest.Version
		m.mu.Unlock()
		if !tried {
			_ = m.opts.AutoUpdate(f.ID)
		}
	}
}

func (m *Manager) save() {
	if m.opts.StateDir == "" {
		return
	}
	m.mu.Lock()
	data, err := json.Marshal(cache{Scan: m.scan, Newest: m.newest, LastCheck: m.lastCheck, NoAnswer: m.noAnswer})
	m.mu.Unlock()
	if err != nil {
		return
	}
	_ = m.scanFile().Replace(data)
}

func (m *Manager) publish() {
	m.opts.Publish(Topic, m.Report())
}

// planner plans by what the last scan found. m.mu is held.
func (m *Manager) planner() planner {
	p := m.plan
	p.npmFolder = m.scan.NPM
	return p
}

// Report is the harnesses as the panel shows them.
func (m *Manager) Report() Report {
	m.mu.Lock()
	defer m.mu.Unlock()
	r := Report{
		Scan: m.scan, Scanning: m.scanning, Checking: m.checking, Checks: m.checksSetting(), Updates: m.updatesSetting(),
		LastCheck: m.lastCheck, NoAnswer: m.noAnswer, Newest: map[string]Newest{}, Update: map[string]*Action{}, Install: map[string][]Action{},
		Platform: m.opts.System.GOOS, ReadOnly: m.readOnly(), Forge: m.opts.Forge,
	}
	if r.Harnesses == nil {
		r.Harnesses = []Found{}
		r.Looked = []string{}
	}
	plan := m.planner()
	for _, f := range r.Harnesses {
		if f.State == Missing {
			_, r.Install[f.ID] = plan.actions(f)
			continue
		}
		r.Update[f.ID], _ = plan.actions(f)
		if newest, ok := m.newest[f.ID]; ok {
			// The state follows the version installed now: an update done makes it current.
			if newest.Version != "" && (newest.State == UpdateReady || newest.State == Current) {
				if compare(newest.Version, f.Version) == 1 {
					newest.State = UpdateReady
				} else {
					newest.State = Current
				}
			}
			r.Newest[f.ID] = newest
		}
	}
	if m.opts.Forge {
		plan, _, _ := m.plan.link()
		r.Link = &Action{Lines: m.plan.lines(plan)}
	}
	m.selfReport(&r)
	return r
}

// History is the newest records, newest first.
func (m *Manager) History(n int) []Record { return m.history.Recent(n) }

// found is the last scan's harness.
func (m *Manager) found(id string) (Found, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, f := range m.scan.Harnesses {
		if f.ID == id {
			return f, true
		}
	}
	return Found{}, false
}

// Plan plans a harness command (command.Harnesses).
func (m *Manager) Plan(kind, id, channel string) (command.Plan, error) {
	var plan command.Plan
	var manual *Manual
	var err error
	switch kind {
	case "harness.link":
		plan, manual, err = m.plan.link()
	case "harness.update":
		if id == ForgeID {
			plan, manual, err = m.planSelf()
			break
		}
		f, ok := m.found(id)
		if !ok {
			return command.Plan{}, &command.Invalid{Detail: fmt.Sprintf("%q is not one of forge's harnesses", id)}
		}
		plan, manual, err = m.plan.update(f)
		plan = m.guarded(plan, id, f.Version, f.Channel)
	case "harness.install":
		entry, ok := m.opts.Catalogue.Entry(id)
		if !ok {
			return command.Plan{}, &command.Invalid{Detail: fmt.Sprintf("%q is not one of forge's harnesses", id)}
		}
		if f, _ := m.found(id); f.State != Missing && f.State != "" {
			return command.Plan{}, &command.Invalid{Detail: id + " is installed already (" + f.Path + ")"}
		}
		m.mu.Lock()
		p := m.planner()
		m.mu.Unlock()
		plan, manual, err = p.install(entry, channel)
	default:
		return command.Plan{}, &command.Invalid{Detail: "unknown kind " + kind}
	}
	if err != nil {
		return command.Plan{}, err
	}
	if manual != nil {
		note := manual.Note
		if manual.Copy != "" {
			note += " " + manual.Copy
		}
		return command.Plan{}, &command.Invalid{Detail: "the app does not run this one: " + note}
	}
	return plan, nil
}

// Launch is the command that opens a harness in a terminal (F4): the binary discovery found, with the
// model a registry alias names for it (by the harness's own model flag), and the session's title.
func (m *Manager) Launch(id, alias, dir string) ([]string, string, error) {
	entry, f, err := m.installed(id)
	if err != nil {
		return nil, "", err
	}
	argv := []string{f.Path}
	title := titleOf(entry, dir)
	if alias != "" {
		model := ""
		for _, row := range f.Models {
			if row.Alias == alias {
				model = row.Model
			}
		}
		if model == "" {
			return nil, "", &command.Invalid{Detail: fmt.Sprintf("forge's registry runs no model %q on %s", alias, id)}
		}
		argv = append(argv, entry.ModelFlag.Text, model)
		title += " · " + alias
	}
	return argv, title, nil
}

// installed is a harness that can be started here: what the catalogue says of it, and where it was found.
func (m *Manager) installed(id string) (*Entry, Found, error) {
	entry, ok := m.opts.Catalogue.Entry(id)
	if !ok {
		return nil, Found{}, &command.Invalid{Detail: fmt.Sprintf("%q is not one of forge's harnesses", id)}
	}
	f, _ := m.found(id)
	if f.State == "" || f.State == Missing {
		return nil, Found{}, &command.Invalid{Detail: id + " is not installed"}
	}
	return entry, f, nil
}

// titleOf names the terminal of a harness by its program and the folder it is in.
func titleOf(entry *Entry, dir string) string {
	if dir == "" {
		return entry.Binary
	}
	return entry.Binary + " · " + filepath.Base(dir)
}

// sessionID is what a harness calls one of its sessions. It never starts like a flag.
var sessionID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$`)

// homes are the variables that say where a harness keeps its sessions, when that is not its usual folder.
var homes = map[string]string{
	"claude": "CLAUDE_CONFIG_DIR", "openclaude": "OPENCLAUDE_CONFIG_DIR", "codex": "CODEX_HOME", "pi": "PI_CODING_AGENT_DIR", "kimi": "KIMI_CODE_HOME",
	"copilot": "COPILOT_HOME", "qwen": "QWEN_HOME",
}

// Resume is the command that goes on with a session of a harness in a terminal, its title, and what it needs in its
// environment: home is the harness's own folder, when the session was kept in another than the usual one. The model is
// the session's own.
func (m *Manager) Resume(id, session, dir, home string) ([]string, string, map[string]string, error) {
	entry, f, err := m.installed(id)
	if err != nil {
		return nil, "", nil, err
	}
	if entry.Resume == nil {
		return nil, "", nil, &command.Invalid{Detail: "the app knows no way to go on with a session of " + id}
	}
	if !sessionID.MatchString(session) {
		return nil, "", nil, &command.Invalid{Detail: "session is not the id of a session"}
	}
	var env map[string]string
	if home != "" {
		if info, err := os.Stat(home); err != nil || !info.IsDir() || !filepath.IsAbs(home) {
			return nil, "", nil, &command.Invalid{Detail: "the folder that " + id + " kept this session in is not there any more"}
		}
		env = map[string]string{homes[id]: home}
	}
	return []string{f.Path, entry.Resume.Text, session}, titleOf(entry, dir), env, nil
}

// ShellVariables are what a harness puts into the environment of the commands it runs: which session they belong to, and
// that an agent runs them. An app that such a command started drops them (cli.go). Nothing that is started from the app
// belongs to that session, and Claude Code, for one, keeps no record of a session that began inside another.
var ShellVariables = []string{
	"AI_AGENT", "CLAUDECODE", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_CHILD_SESSION", "CLAUDE_CODE_CHILD_NOTES_DIR", "CLAUDE_CODE_ENTRYPOINT",
	"CLAUDE_CODE_EXECPATH", "CLAUDE_CODE_MESSAGING_SOCKET", "CLAUDE_CODE_MESSAGING_TOKEN", "CLAUDE_CODE_SESSION_ATTENDED",
	"CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS", "CLAUDE_EFFORT", "CLAUDE_PID",
	"CODEX_CI", "CODEX_SESSION_ID", "CODEX_THREAD_ID", "CODEX_TOOL_CALL_ID",
	"ANTIGRAVITY_AGENT", "GROK_AGENT", "KIMI_CODE_SESSION_ID", "KIMI_CODE_WORKSPACE_ID", "OPENCODE", "PI_CODING_AGENT", "PI_SESSION_FILE", "PI_SESSION_ID",
}

// Usage is everything that uses a harness now; err says forge's agents could not be read.
func (m *Manager) Usage(ctx context.Context) ([]Use, error) {
	uses := []Use{}
	if m.opts.Sessions != nil {
		uses = append(uses, m.opts.Sessions()...)
	}
	if m.opts.Fetch == nil {
		return uses, nil
	}
	agents, err := AgentUses(ctx, m.opts.Fetch)
	return append(uses, agents...), err
}

// InUse names what uses a harness now (command.Harnesses): an update waits for each to end.
func (m *Manager) InUse(ctx context.Context, id string) ([]string, error) {
	uses, err := m.Usage(ctx)
	var names []string
	if id == ForgeID {
		var failed error
		names, failed = m.selfInUse(ctx, uses)
		uses, err = nil, cmp.Or(err, failed)
	}
	for _, use := range uses {
		if use.Harness != id {
			continue
		}
		name := use.Title
		if use.Kind == "session" {
			name = "the session " + use.Title
		}
		names = append(names, name)
	}
	if err != nil && len(names) == 0 {
		return nil, err
	}
	return names, nil
}

// Ended is told a harness command's end (command.Harnesses): the machine is looked at again, and the
// history keeps what changed. An update cancelled while it waited changed nothing, and is not kept.
func (m *Manager) Ended(kind, id string, state command.State) {
	if state.Started == 0 {
		return
	}
	before, _ := m.found(id)
	self := m.ownSelf()
	go func() {
		m.Scan(context.Background())
		after, _ := m.found(id)
		record := Record{At: m.opts.Now().UnixMilli(), Harness: id, Action: strings.TrimPrefix(kind, "harness."),
			Result: state.State, Line: state.Line}
		switch kind {
		case "harness.update":
			record.From, record.To = before.Version, after.Version
		case "harness.install":
			record.To = after.Version
		}
		if id == ForgeID {
			selfRecord(&record, self, m.ownSelf())
		}
		switch {
		case state.State != command.Done:
			record.Detail = failure(state)
		case id == ForgeID:
		case kind == "harness.link":
			record.Harness = "forge"
			record.Detail = "forge install linked forge into the harnesses it found"
		case after.State == Ready:
			record.Detail = "forge doctor finds it"
		case after.State == OffPath:
			record.Detail = "installed, but not on PATH: forge does not find it"
		default:
			record.Detail = "forge doctor does not find it"
		}
		m.history.Add(record)
		m.opts.Publish(HistoryTopic, m.History(50))
		m.checkNew(m.background())
	}()
}

// npmsLog is where npm's log of a failure is, which it says last, on one line or on two.
var npmsLog = regexp.MustCompile(`^npm (?:error|ERR!)(?:\s+A complete log of this run .*|\s+\S.*-debug(?:-\d+)?\.log)?$`)

// failure is why a command did not end well: its detail, or the last line that one which failed printed.
func failure(state command.State) string {
	if state.Detail != "" && state.State != command.Failed {
		return state.Detail
	}
	for i := len(state.Output) - 1; i >= 0; i-- {
		if state.Output[i].Stream == "step" {
			continue
		}
		lines := strings.Split(state.Output[i].Text, "\n")
		for _, line := range slices.Backward(lines) {
			if line = strings.TrimSpace(line); line != "" && !npmsLog.MatchString(line) {
				return firstLine(line)
			}
		}
	}
	if state.Exit != nil {
		return fmt.Sprintf("it exited %d", *state.Exit)
	}
	return state.State
}
