package harness

import (
	"cmp"
	"context"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/forgefind"
)

// Forge keeps itself up to date as it does the harnesses: once a day it asks for its newest version, and the person says when to
// have it. forge tells of one at the end of a run in a terminal, which whoever opens the app by its icon never sees. Forge is two
// things here, of the same release: forge itself, and this app.

// ForgeID is Forge where the harnesses have their names: in the checks, the commands, the history and the notifications.
const ForgeID = "forge"

// SelfTimeout bounds an update of Forge, which may build the app.
const SelfTimeout = 30 * time.Minute

// appFollows is how long a forge that came without its app is left alone. Who updates forge in a terminal may have the app follow at
// once, and is told of nothing then that they are about to do.
const appFollows = time.Minute

// forgeEntry says where the newest version is read of a forge that did not come with npm.
var forgeEntry = &Entry{ID: ForgeID, Channels: []Channel{{ID: "git", Name: "a git checkout",
	Platforms: []string{"darwin", "linux", "windows"}, Check: Check{Kind: "github", Repo: "Giamme/forge"}}}}

// App is this app: the forge that it came with, and its program.
type App struct {
	Version   string // of forge; "dev" for a build that does not know it
	Program   string // the file of the program that runs
	Downloads string // the folder where `forge dash install` puts it
}

// Self is Forge as it is on this computer.
type Self struct {
	Version string  `json:"version,omitempty"` // of forge; empty when it was not found
	App     string  `json:"app"`               // of the forge that this app came with
	Channel Install `json:"channel"`
	// Next is the version of the program that took the place of this one, by an update or a build: it comes once the app
	// starts again.
	Next string `json:"next,omitempty"`
	// Comes is the command of `forge dash` that brings the app's next program, by how this one came here. It is empty for a
	// program from elsewhere, which an update leaves alone.
	Comes string `json:"comes,omitempty"`

	seen files // what it was read from
}

// files are the files that say which Forge is here: what forge's own one of them says, and the app's program.
type files struct {
	version string
	program os.FileInfo
}

func (m *Manager) files() files {
	var now files
	if root := m.opts.System.ForgeRoot; root != "" {
		now.version, _ = forgefind.ReadVersion(root)
	}
	now.program, _ = os.Stat(m.opts.App.Program)
	return now
}

func (f files) sameProgram(other files) bool {
	return f.program == nil && other.program == nil || f.program != nil && other.program != nil && sameProgram(f.program, other.program)
}

func (f files) same(other files) bool { return f.version == other.version && f.sameProgram(other) }

// lookAtSelf is Forge as it is now.
func (m *Manager) lookAtSelf(ctx context.Context) Self {
	app, sys := m.opts.App, m.opts.System
	self := Self{App: app.Version, seen: m.files()}
	if root := sys.ForgeRoot; root != "" {
		self.Version = self.seen.version
		self.Channel = forgeChannel(root, sys)
		if within(app.Program, filepath.Join(root, "dash", "bin")) {
			self.Comes = "build"
		}
	}
	if within(app.Program, app.Downloads) {
		self.Comes = "install"
	}
	if now := self.seen.program; now != nil && m.program != nil && !sameProgram(now, m.program) {
		ask := sys.Version
		if ask == nil {
			ask = runVersion
		}
		out, _ := ask(ctx, app.Program) // "forge-dash 0.24 (commit 0dc45de3)"
		self.Next = cmp.Or(parseVersion(out), "dev")
	}
	return self
}

func forgeChannel(root string, sys System) Install {
	script := filepath.Join(root, "forge")
	channel := channelOf(forgeEntry, Found{ID: ForgeID, Path: script, Real: script}, sys)
	if channel.ID != "other" {
		return channel
	}
	if _, err := os.Stat(filepath.Join(root, ".git")); err == nil {
		return Install{ID: "git", Name: "a git checkout"}
	}
	return channel
}

// within says whether file is in the folder dir itself.
func within(file, dir string) bool {
	if file == "" || dir == "" {
		return false
	}
	one, err := os.Stat(filepath.Dir(file))
	if err != nil {
		return false
	}
	other, err := os.Stat(dir)
	return err == nil && os.SameFile(one, other)
}

func sameProgram(a, b os.FileInfo) bool {
	return os.SameFile(a, b) && a.Size() == b.Size() && a.ModTime().Equal(b.ModTime())
}

// found is forge as the checker takes a harness. Its releases tell also of a forge that came another way.
func (s Self) found() Found {
	from := s.Channel
	if from.ID != "npm" {
		from.ID = "git"
	}
	return Found{ID: ForgeID, State: Ready, Version: s.Version, Channel: from}
}

// newest is the newest Forge that is not on this computer yet, by what the channel said last. Where forge has none to get, an app
// that is of another version has forge's.
func (s Self) newest(asked Newest) Newest {
	asked.Version = asReleased(asked.Version)
	if asked.Version != "" && (asked.State == UpdateReady || asked.State == Current) {
		asked.State = Current
		if compare(asked.Version, s.Version) == 1 {
			asked.State = UpdateReady
		}
	}
	if asked.State != UpdateReady && s.apart() {
		return Newest{Version: s.Version, State: UpdateReady, Checked: asked.Checked, Source: asked.Source}
	}
	return asked
}

// asReleased is a version of forge as its releases have it, 0.25, which npm writes as 0.25.0.
func asReleased(version string) string {
	if strings.Count(version, ".") == 2 {
		return strings.TrimSuffix(version, ".0")
	}
	return version
}

// apart says whether the app that comes with the next start is of another version than forge.
func (s Self) apart() bool {
	order := compare(cmp.Or(s.Next, s.App), s.Version)
	return s.Comes != "" && (order == 1 || order == -1) // a build may not know its version, and then they do not compare
}

// self is the plan that brings Forge to its newest version: forge, linked into the harnesses again, and then the app that goes
// with it. An app that is behind an up to date forge comes alone.
func (p planner) self(s Self, newest Newest) (command.Plan, *Manual) {
	var steps []command.Step
	var fetch []command.Step
	if newest.State != UpdateReady || newest.Version != s.Version {
		switch s.Channel.ID {
		case "npm":
			// That one, and not npm's latest: npm can be set to take only what has been out for some days, and would bring an older one.
			npm, what := p.npm(s.Channel.Prefix), s.Channel.Package+"@"+cmp.Or(newest.Version, "latest")
			steps = append(steps, npm.step("install", "-g", what), command.Step{Argv: []string{"install"}, Forge: true})
			// npm takes the old forge away before it fetches the new one, and there is none for as long as that takes. With the new
			// one in npm's cache it is a moment.
			ahead := npm.step("cache", "add", what)
			ahead.Guard = untouched(s.Version)
			fetch = append(fetch, ahead)
		case "git":
			steps = append(steps, command.Step{Argv: []string{"update"}, Forge: true})
		default:
			return command.Plan{}, &Manual{Note: "The app cannot tell how forge was installed (" + tilde(p.sys.ForgeRoot, p.sys.Home) +
				"): update it the way you installed it."}
		}
	}
	switch s.Comes {
	case "install":
		steps = append(steps, command.Step{Argv: []string{"dash", "install", "--yes"}, Forge: true})
	case "build": // without --yes: what the build would have to fetch or install first is not on the person's list
		steps = append(steps, command.Step{Argv: []string{"dash", "build"}, Forge: true})
	}
	if manual := p.byAdmin(s.Channel.npmFolder(), s.Channel.Package, steps); manual != nil {
		return command.Plan{}, manual
	}
	if !p.forge { // it is too old for this app to run it
		return command.Plan{}, &Manual{Copy: p.oneLine(steps, false), Runs: true, Note: "Run it in a terminal, then start the app again."}
	}
	return command.Plan{Steps: append(fetch, steps...), Lock: linkLock, WaitIdle: true, Timeout: SelfTimeout}, nil
}

// ownSelf is Forge as it was at the last look.
func (m *Manager) ownSelf() Self {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.self
}

// selfReport adds Forge to the report. The caller holds the lock.
func (m *Manager) selfReport(r *Report) {
	r.Self = m.self
	if m.self.Version == "" {
		return
	}
	newest := m.self.newest(m.newest[ForgeID])
	if newest.State != "" {
		r.Newest[ForgeID] = newest
	}
	plan, manual := m.plan.self(m.self, newest)
	r.Update[ForgeID] = &Action{Lines: m.plan.lines(plan), Manual: manual, Source: newest.Source}
}

// planSelf is the plan of the update that the report offers.
func (m *Manager) planSelf() (command.Plan, *Manual, error) {
	m.mu.Lock()
	self, asked := m.self, m.newest[ForgeID]
	m.mu.Unlock()
	if self.Version == "" {
		return command.Plan{}, nil, &command.Unavailable{Detail: "forge was not found, so it cannot be updated"}
	}
	plan, manual := m.plan.self(self, self.newest(asked))
	return m.guarded(plan, ForgeID, self.Version, self.Channel), manual, nil
}

// selfInUse names what runs forge now: its agents, its runs that have none at work just now, and what the app has it do.
func (m *Manager) selfInUse(ctx context.Context, uses []Use) ([]string, error) {
	var names []string
	seen := map[string]bool{}
	for _, use := range uses {
		if use.Kind == "agent" {
			names, seen[use.Run] = append(names, use.Title), true
		}
	}
	var err error
	if m.opts.Fetch != nil {
		var runs []string
		runs, err = RunsAtWork(ctx, m.opts.Fetch, seen)
		names = append(names, runs...)
	}
	if m.opts.Working != nil {
		names = append(names, m.opts.Working()...)
	}
	return names, err
}

// selfRecord is what the history keeps of an update of Forge.
func selfRecord(record *Record, before, after Self) {
	record.From, record.To = before.Version, after.Version
	switch {
	case after.Next != "":
		if before.Version == after.Version {
			record.From, record.To = before.App, after.Next
		}
		record.Detail = "it comes with the next start of the app"
	case before.Version == after.Version && after.Channel.ID == "git":
		record.Detail = "its branch has nothing newer yet"
	}
}
