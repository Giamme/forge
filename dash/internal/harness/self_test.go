package harness

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
)

// forgeRig is a rig with forge in one of its folders, and this app's program in another one, both of version 0.24.
type forgeRig struct {
	*rig
	root    string
	program string
}

func newForgeRig(t *testing.T, root, app string, change func(*Options)) *forgeRig {
	t.Helper()
	f := &forgeRig{}
	f.rig = newRig(t, func(o *Options) {
		f.root = filepath.Join(o.System.Home, root)
		f.program = program(t, filepath.Join(o.System.Home, app, "forge-dash"), "")
		file(t, filepath.Join(f.root, "VERSION"), "0.24\n")
		o.System.ForgeRoot = f.root
		o.App = App{Version: "0.24", Program: f.program, Downloads: filepath.Join(o.System.Home, "data")}
		if change != nil {
			change(o)
		}
	})
	f.channels.answers["/npm/@giamme%2Fforge/latest"] = `{"version":"0.25.0"}`
	f.channels.answers["/github/repos/Giamme/forge/releases/latest"] = `{"tag_name":"v0.25"}`
	return f
}

// build puts another program in the place of the one that runs, as an update or a build does.
func (f *forgeRig) build(version string) {
	f.t.Helper()
	next := program(f.t, f.program+".next", "")
	if err := os.Rename(next, f.program); err != nil {
		f.t.Fatal(err)
	}
	f.install("forge-dash", "forge-dash "+version+" (commit 0dc45de3)")
}

func (f *forgeRig) look(force bool) Report {
	f.m.Scan(context.Background())
	f.m.Check(context.Background(), force)
	return f.m.Report()
}

const (
	npmRoot    = "npm/lib/node_modules/@giamme/forge"
	downloaded = "data"
)

func TestForgeIsUpdatedTheWayItCame(t *testing.T) {
	cases := []struct {
		name, root, app string
		git             bool
		lines           []string
		manual          string
	}{
		{"npm", npmRoot, downloaded, false,
			[]string{"npm cache add @giamme/forge@0.25", "npm install -g @giamme/forge@0.25", "forge install", "forge dash install --yes"}, ""},
		{"npm, and an app from elsewhere", npmRoot, "elsewhere", false,
			[]string{"npm cache add @giamme/forge@0.25", "npm install -g @giamme/forge@0.25", "forge install"}, ""},
		{"a checkout that the app was built in", "code/forge", "code/forge/dash/bin", true,
			[]string{"forge update", "forge dash build"}, ""},
		{"a checkout, and an app that was downloaded", "code/forge", downloaded, true,
			[]string{"forge update", "forge dash install --yes"}, ""},
		{"a folder that somebody copied", "code/forge", downloaded, false, nil, "update it the way you installed it"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := newForgeRig(t, tc.root, tc.app, nil)
			if tc.git {
				file(t, filepath.Join(f.root, ".git", "HEAD"), "ref: refs/heads/main\n")
			}
			report := f.look(true)
			if newest := report.Newest[ForgeID]; newest.State != UpdateReady || newest.Version != "0.25" {
				t.Errorf("the newest forge: %+v, want 0.25 ready", newest)
			}
			if self := report.Self; self.Version != "0.24" || self.App != "0.24" || self.Next != "" {
				t.Errorf("forge is %+v, want 0.24 with its app", self)
			}
			update := report.Update[ForgeID]
			if !reflect.DeepEqual(update.Lines, tc.lines) {
				t.Errorf("Update runs %q, want %q", update.Lines, tc.lines)
			}
			plan, err := f.m.Plan("harness.update", ForgeID, "")
			if tc.manual != "" {
				if update.Manual == nil || !strings.Contains(update.Manual.Note, tc.manual) || err == nil {
					t.Errorf("Update says %+v and its plan %v, want %q", update.Manual, err, tc.manual)
				}
				return
			}
			if err != nil || !reflect.DeepEqual(f.m.plan.lines(plan), tc.lines) || !plan.WaitIdle {
				t.Errorf("the plan is %q %v, want %q, once forge is idle", f.m.plan.lines(plan), err, tc.lines)
			}
		})
	}
}

func TestAnAppOfAnotherVersionThanForgeIsReplacedAlone(t *testing.T) {
	f := newForgeRig(t, npmRoot, downloaded, nil)
	// Somebody updated forge in a terminal, and opens the app by its icon.
	file(t, filepath.Join(f.root, "VERSION"), "0.25\n")
	report := f.look(true)
	if newest := report.Newest[ForgeID]; newest.State != UpdateReady || newest.Version != "0.25" {
		t.Errorf("the newest: %+v, want 0.25 ready", newest)
	}
	if got := report.Update[ForgeID].Lines; !reflect.DeepEqual(got, []string{"forge dash install --yes"}) {
		t.Errorf("Update runs %q, want the app alone", got)
	}

	// Once it is here nothing is to be fetched any more: it comes with the next start.
	f.build("0.25")
	report = f.look(true)
	if report.Self.Next != "0.25" || report.Newest[ForgeID].State != Current {
		t.Errorf("forge is %+v, and the newest %+v: want 0.25 next, and nothing to get", report.Self, report.Newest[ForgeID])
	}

	// A build that does not know its own version is not taken for another one.
	dev := newForgeRig(t, "code/forge", "code/forge/dash/bin", func(o *Options) { o.App.Version = "dev" })
	dev.channels.answers["/github/repos/Giamme/forge/releases/latest"] = `{"tag_name":"v0.24"}`
	if newest := dev.look(true).Newest[ForgeID]; newest.State != Current {
		t.Errorf("a build of 0.24 that does not say so: %+v, want nothing to get", newest)
	}
}

// Somebody brings a newer Forge in a terminal while the app is open. It says so by itself, but not while they are still at it, and
// not in the middle of its own update.
func TestAForgeThatComesByATerminalIsSeen(t *testing.T) {
	var updating atomic.Bool
	f := newForgeRig(t, npmRoot, downloaded, func(o *Options) {
		o.Look = 5 * time.Millisecond
		o.Changing = func(id string) bool { return id == ForgeID && updating.Load() }
	})
	ctx, cancel := context.WithCancel(context.Background())
	over := make(chan struct{})
	go func() { f.m.Run(ctx); close(over) }()
	defer func() { cancel(); <-over }()
	sees := func(want string) {
		t.Helper()
		said := ""
		for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(5 * time.Millisecond) {
			self := f.m.Report().Self
			if said = self.Version + " with " + self.App + ", next " + self.Next; said == want {
				return
			}
		}
		t.Fatalf("the app says %q, want %q", said, want)
	}
	still := func(want string) { // for some looks
		t.Helper()
		time.Sleep(100 * time.Millisecond)
		sees(want)
	}
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end) && f.m.Report().LastCheck == 0; {
		time.Sleep(5 * time.Millisecond)
	}
	sees("0.24 with 0.24, next ")

	file(t, filepath.Join(f.root, "VERSION"), "0.25\n") // npm brought forge, and its app may follow
	still("0.24 with 0.24, next ")
	f.advance(2 * appFollows)
	sees("0.25 with 0.24, next ")
	told := f.count(Topic)
	still("0.25 with 0.24, next ")
	if now := f.count(Topic); now != told {
		t.Errorf("nothing changed, and it was told %d times", now-told)
	}
	f.build("0.25")
	sees("0.25 with 0.24, next 0.25")

	updating.Store(true)
	f.build("0.26")
	still("0.25 with 0.24, next 0.25")
	updating.Store(false)
	sees("0.25 with 0.24, next 0.26")
}

func TestForgeIsAskedAboutWithTheHarnessesUnlessThePersonSaysNo(t *testing.T) {
	const ask = "/npm/@giamme%2Fforge/latest"
	asked := func(f *forgeRig) (n int) {
		for _, path := range f.channels.requests() {
			if path == ask {
				n++
			}
		}
		return n
	}
	f := newForgeRig(t, npmRoot, downloaded, nil)
	f.look(false)
	if n := asked(f); n != 1 {
		t.Errorf("the daily look asked %d times, want once", n)
	}

	// `forge setup` and FORGE_UPDATE_CHECK turn the daily look off. Check now asks all the same.
	no := newForgeRig(t, npmRoot, downloaded, func(o *Options) { o.ForgeUnasked = func() bool { return true } })
	report := no.look(false)
	if n := asked(no); n != 0 || report.Newest[ForgeID].State != "" {
		t.Errorf("asked %d times, and says %+v, though the person wants no look", n, report.Newest[ForgeID])
	}
	if got := no.look(true).Newest[ForgeID].Version; got != "0.25" || asked(no) != 1 {
		t.Errorf("Check now says %q, want 0.25", got)
	}

	// It is never updated by itself, as a harness may be.
	idle := newForgeRig(t, npmRoot, downloaded, nil)
	idle.set(UpdatesSetting, "idle")
	idle.look(true)
	for _, id := range idle.autoUpdates() {
		if id == ForgeID {
			t.Error("forge updated itself")
		}
	}
}

func TestAnUpdateOfForgeWaitsForWhatRunsIt(t *testing.T) {
	f := newForgeRig(t, npmRoot, downloaded, func(o *Options) {
		o.Sessions = func() []Use { return []Use{{Harness: "codex", Kind: "session", Title: "codex · app"}} }
		o.Working = func() []string { return []string{"a plan in the making"} }
		o.Fetch = forgeData(map[string]string{
			// The second run checks what its agents made: npm must not put another forge under it either.
			"/api/runs": `{"runs":[{"key":"a82592c2685b","goal":"Add a dark theme","counts":{"RUNNING":1},"at_work":{"command":"run","at":1700000000}},
				{"key":"b71592c2685b","goal":"Mend the search","counts":{"MERGED":2},"at_work":{"command":"verify","at":1700000000}},
				{"key":"c60592c2685b","goal":"Done long ago","counts":{"MERGED":2}}]}`,
			"/api/runs/a82592c2685b": `{"goal":"Add a dark theme","tasks":[{"id":"t1","executions":[
				{"id":"x","role":"dwarf","state":"running","started":1700000000,"model":{"alias":"astra","harness":"claude"}}]}],
				"timeline":{"runs":[],"verifications":[]}}`,
		})
	})
	want := []string{"t1 · dwarf", "the run “Mend the search”", "a plan in the making"}
	if got, err := f.m.InUse(context.Background(), ForgeID); err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("InUse = %q %v, want %q: a session in a terminal does not hold it", got, err, want)
	}
}

func TestTheHistoryKeepsTheUpdatesOfForge(t *testing.T) {
	f := newForgeRig(t, npmRoot, downloaded, nil)
	f.m.Scan(context.Background())
	records := func(n int) []Record {
		t.Helper()
		for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(5 * time.Millisecond) {
			if got := f.m.History(10); len(got) >= n && f.count(HistoryTopic) >= n {
				return got
			}
		}
		t.Fatalf("the history has %d records, want %d", len(f.m.History(10)), n)
		return nil
	}
	const line = "npm install -g @giamme/forge@0.25\nforge install\nforge dash install --yes"
	file(t, filepath.Join(f.root, "VERSION"), "0.25\n")
	f.build("0.25")
	f.m.Ended("harness.update", ForgeID, command.State{State: command.Done, Started: 1, Line: line})
	got := records(1)[0]
	want := Record{At: f.clock().UnixMilli(), Harness: ForgeID, Action: "update", From: "0.24", To: "0.25", Result: "done",
		Detail: "it comes with the next start of the app", Line: line}
	if got != want {
		t.Errorf("record %+v, want %+v", got, want)
	}

	exit := 1
	f.m.Ended("harness.update", ForgeID, command.State{State: command.Failed, Started: 1, Exit: &exit,
		Output: []command.Segment{{Stream: "err", Text: "npm error code EACCES\n"}}})
	if got := records(2)[0]; got.Result != "failed" || got.Detail != "npm error code EACCES" {
		t.Errorf("an update that failed: %+v", got)
	}
}

func TestAForgeThatThisAppCannotRunIsUpdatedInATerminal(t *testing.T) {
	// There forge install would ask what a first run needs, if it was not told that this is an update.
	want := "npm install -g @giamme/forge@0.25 && FORGE_SETUP=off forge install && forge dash install --yes"
	f := newForgeRig(t, npmRoot, downloaded, func(o *Options) {
		o.Forge = false // it is too old
		if runtime.GOOS == "windows" {
			want = strings.Replace(want, "FORGE_SETUP=off ", "", 1)
			return
		}
		program(t, filepath.Join(o.System.Home, "npm", "bin", "node"), "v22.24.0")
		link(t, program(t, filepath.Join(o.System.ForgeRoot, "bin", "forge.js"), ""), filepath.Join(o.System.Home, "npm", "bin", "forge"))
	})
	update := f.look(true).Update[ForgeID]
	if update.Manual == nil || update.Manual.Copy != want {
		t.Errorf("Update says %+v, want %q", update.Manual, want)
	}
	none := newRig(t, nil)
	none.m.Scan(context.Background())
	var unavailable *command.Unavailable
	if _, err := none.m.Plan("harness.update", ForgeID, ""); !errors.As(err, &unavailable) {
		t.Errorf("without forge: %v, want that it is not here", err)
	}
	if report := none.m.Report(); report.Update[ForgeID] != nil || report.Self.Version != "" {
		t.Errorf("without forge the report offers %+v", report.Update[ForgeID])
	}
}

func TestForgesChannelOnWindows(t *testing.T) {
	if runtime.GOOS != "windows" {
		sys := System{GOOS: "windows", Home: `C:\Users\ada`}
		root := `C:\Users\ada\AppData\Roaming\npm\node_modules\@giamme\forge`
		channel := channelOf(forgeEntry, Found{ID: ForgeID, Path: root + `\forge`, Real: root + `\forge`}, sys)
		if channel.ID != "npm" || channel.Package != "@giamme/forge" || channel.Prefix != `C:\Users\ada\AppData\Roaming\npm` {
			t.Errorf("forge from npm on Windows: %+v", channel)
		}
	}
}
