package notify

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

var t0 = time.Unix(1_765_900_000, 0)

// clock is a time the test moves.
type clock struct{ now time.Time }

func (c *clock) Now() time.Time { return c.now }

// task and run build a run list's runs, as forge-ui's /api/runs has them.
type task struct{ id, status, title string }

type run struct {
	key, goal, repo  string
	kind             string // "" is a plan's
	verification     string
	review, approval string
	outdated         bool   // the review is of the work before
	branch           string // the repository's
	atWork           string // the command that works on it
	atWorkSince      time.Time
	landed           string // the branch that has all of it
	merged           string // the server's that does, where the user's own does not
	ofTask           bool   // it has the subtasks of a task
	updated          time.Time
	tasks            []task
	parts            []task // of those that were split, by their paths
	split            map[string]any
	repos            []map[string]any  // of a run that works in several
	in               map[string]string // where each of its tasks works then
}

func list(runs ...run) []byte {
	var out []map[string]any
	for _, r := range runs {
		counts := map[string]int{}
		var statuses []map[string]any
		for _, t := range r.tasks {
			counts[t.status]++
			status := map[string]any{"id": t.id, "status": t.status, "title": t.title, "difficulty": nil, "accepted": false}
			if r.repos != nil {
				status["repo"] = r.in[t.id]
			}
			statuses = append(statuses, status)
		}
		item := map[string]any{"key": r.key, "kind": "plan", "goal": r.goal, "repo": r.repo, "repo_root": r.repo, "run_id": "r-" + r.key,
			"counts": counts, "task_count": len(r.tasks), "task_statuses": statuses, "verification_status": nil, "final_review": nil,
			"final_review_outdated": r.outdated}
		for name, value := range map[string]string{"kind": r.kind, "verification_status": r.verification, "final_review": r.review,
			"approval": r.approval, "repo_branch": r.branch} {
			if value != "" {
				item[name] = value
			}
		}
		if r.atWork != "" {
			item["at_work"] = map[string]any{"command": r.atWork, "at": float64(r.atWorkSince.Unix())}
		}
		if r.landed != "" {
			item["landed"] = map[string]any{"branch": r.landed, "at": 1}
		} else if r.merged != "" {
			item["landed"] = map[string]any{"branch": r.merged, "at": nil, "remote": true}
		}
		if r.ofTask {
			item["parent"] = map[string]any{"key": "p1", "task": "t1"}
		}
		if r.parts != nil {
			var parts []map[string]any
			for _, t := range r.parts {
				parts = append(parts, map[string]any{"id": t.id, "status": t.status, "title": t.title})
			}
			item["decomposition"] = map[string]any{"split": 1, "subtasks": len(parts), "statuses": parts}
		}
		if r.split != nil {
			item["split"] = r.split
		}
		if r.repos != nil {
			item["repos"] = r.repos
		}
		if !r.updated.IsZero() {
			item["updated"] = float64(r.updated.UnixMilli()) / 1000
		}
		out = append(out, item)
	}
	body, _ := json.Marshal(map[string]any{"runs": out})
	return body
}

// forge answers a run's detail: its scheduler, its tasks' questions, and what more a test puts in it.
type forge struct {
	mu      sync.Mutex
	live    bool
	tasks   []map[string]any
	more    map[string]any
	reads   int
	failing bool
}

func (f *forge) fetch(_ context.Context, path string) ([]byte, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.reads++
	if f.failing {
		return nil, errors.New("the data server is not running")
	}
	detail := map[string]any{"key": strings.TrimPrefix(path, "/api/runs/"), "scheduler": map[string]any{"live": f.live}, "tasks": f.tasks}
	maps.Copy(detail, f.more)
	return json.Marshal(detail)
}

type sent struct{ retained, change List }

type fixture struct {
	t        *testing.T
	path     string
	clock    *clock
	forge    *forge
	settings map[string]bool
	sent     []sent
	events   []Events      // the changes sent on EventsTopic
	again    time.Duration // after how long the last look wants another one
	c        *Center
}

func newFixture(t *testing.T) *fixture {
	f := &fixture{t: t, path: filepath.Join(t.TempDir(), "state", "notifications.json"), clock: &clock{now: t0},
		forge: &forge{}, settings: map[string]bool{}}
	f.open()
	return f
}

// open starts the center, as the app does at launch.
func (f *fixture) open() string {
	c, note := Open(Options{Path: f.path, Fetch: f.forge.fetch, Now: f.clock.Now,
		Setting:       func(key string) (bool, bool) { v, ok := f.settings[key]; return v, ok },
		Publish:       func(retained, change any) { f.sent = append(f.sent, sent{retained.(List), change.(List)}) },
		PublishEvents: func(_, change any) { f.events = append(f.events, change.(Events)) }})
	f.c = c
	return note
}

// look hands the center a run list, and answers the notes it added.
func (f *fixture) look(runs ...run) []Note {
	f.t.Helper()
	before := map[string]bool{}
	for _, n := range f.c.List().Notes {
		before[n.ID] = true
	}
	f.again = f.c.look(context.Background(), list(runs...))
	var added []Note
	for _, n := range f.c.List().Notes {
		if !before[n.ID] {
			added = append(added, n)
		}
	}
	return added
}

func (f *fixture) lastFresh() []string {
	if len(f.sent) == 0 {
		return nil
	}
	return f.sent[len(f.sent)-1].change.Fresh
}

func working(key string, tasks ...task) run {
	return run{key: key, goal: "Remove the legacy XML exporter\nand its tests", repo: "/src/catalog-service", tasks: tasks}
}

func TestKindsTheUserTurnedOffAreNotTold(t *testing.T) {
	f := newFixture(t)
	f.settings["notifications.run-ended"] = false
	f.look(working("a1", task{"t1", "RUNNING", ""}))
	if notes := f.look(working("a1", task{"t1", "MERGED", ""})); len(notes) != 0 {
		t.Fatalf("off: %+v", notes)
	}
	// Turned on again later, it does not tell what it skipped.
	delete(f.settings, "notifications.run-ended")
	if notes := f.look(working("a1", task{"t1", "MERGED", ""})); len(notes) != 0 {
		t.Fatalf("%+v", notes)
	}
	// A failing task is off unless the user turns it on: forge often retries one.
	f.forge.live = true
	f.look(working("b2", task{"t1", "RUNNING", ""}, task{"t2", "RUNNING", ""}))
	if notes := f.look(working("b2", task{"t1", "FAIL", ""}, task{"t2", "RUNNING", ""})); len(notes) != 0 {
		t.Fatalf("%+v", notes)
	}
	f.settings["notifications.task-failed"] = true
	notes := f.look(working("b2", task{"t1", "FAIL", ""}, task{"t2", "CONFLICT", "Upload in parts"}))
	if len(notes) != 1 || notes[0].Title != "t2 clashes with work merged before it" || notes[0].Meta != "catalog-service · Upload in parts" {
		t.Fatalf("%+v", notes)
	}
	kinds := f.c.List().Kinds
	if len(kinds) != len(Kinds) || kinds[0] != (KindState{NeedsYou, true}) || kinds[6] != (KindState{TaskFailed, true}) {
		t.Fatalf("the switches as the user has them: %+v", kinds)
	}
}

func TestAHarnessUpdateIsToldOncePerVersion(t *testing.T) {
	f := newFixture(t)
	f.c.Updates([]Update{{Harness: "codex", Version: "0.165.0", Installed: "0.164.2", Channel: "npm under nvm"}}, nil)
	f.c.Updates([]Update{{Harness: "codex", Version: "0.165.0", Installed: "0.164.2"}}, nil)
	f.open()
	f.c.Updates([]Update{{Harness: "codex", Version: "0.165.0", Installed: "0.164.2"}}, nil)
	notes := f.c.List().Notes
	if len(notes) != 1 || notes[0].Title != "codex 0.165.0 is ready" || notes[0].Meta != "0.164.2 installed, through npm under nvm" ||
		notes[0].Harness != "codex" || notes[0].Lamp != "hollow-amber" {
		t.Fatalf("%+v", notes)
	}
	f.c.Updates([]Update{{Harness: "codex", Version: "0.166.0", Installed: "0.164.2"}}, nil)
	if notes := f.c.List().Notes; len(notes) != 2 || notes[0].Title != "codex 0.166.0 is ready" {
		t.Fatalf("a newer version is news again: %+v", notes)
	}
	f.c.Updates([]Update{{Harness: "forge", Name: "The app of forge", Version: "0.25", Installed: "0.24"}}, nil)
	if note := f.c.List().Notes[0]; note.Title != "The app of forge 0.25 is ready" || note.Meta != "0.24 installed" || note.Harness != "forge" {
		t.Fatalf("one that has a name is told by it: %+v", note)
	}
}

func TestAnUpdateThatWasCutOffIsTold(t *testing.T) {
	f := newFixture(t)
	f.c.CutOff("forge", "Forge", "0.50")
	notes := f.c.List().Notes
	if len(notes) != 1 || notes[0].Title != "The update of Forge was cut off" || notes[0].Meta != "0.50 is back in its place" ||
		notes[0].Kind != HarnessUpdate || notes[0].Harness != "forge" || notes[0].Read {
		t.Fatalf("%+v", notes)
	}
	f.c.Updates(nil, []string{"forge"}) // it came with the next try
	if n := f.c.List().Unread; n != 0 {
		t.Errorf("%d unread, want none once the newest is here", n)
	}
}

func TestAnUpdateThatIsSettledNeedsNoLook(t *testing.T) {
	f := newFixture(t)
	f.c.Updates([]Update{{Harness: "codex", Version: "0.165.0"}, {Harness: "claude", Version: "2.2.0"}}, []string{"grok"})
	if n := f.c.List().Unread; n != 2 {
		t.Fatalf("%d unread, want both", n)
	}
	f.c.Updates([]Update{{Harness: "claude", Version: "2.2.0"}}, []string{"codex"})
	for _, note := range f.c.List().Notes {
		if note.Read != (note.Harness == "codex") {
			t.Errorf("%s, read: %v", note.Title, note.Read)
		}
	}
	f.c.Updates(nil, nil) // nobody knows whether claude's is still ready
	if n := f.c.List().Unread; n != 1 {
		t.Errorf("%d unread, want the one that nobody settled", n)
	}
}

func TestTheDataServerStoppingIsToldOncePerStop(t *testing.T) {
	f := newFixture(t)
	f.c.DataServer("down", "exit status 1")
	if n := len(f.c.List().Notes); n != 0 {
		t.Fatal("a start that failed is the status banner's news")
	}
	f.c.DataServer("up", "")
	f.c.DataServer("down", "exit status 1")
	f.c.DataServer("starting", "")
	f.c.DataServer("down", "exit status 1")
	notes := f.c.List().Notes
	if len(notes) != 1 || notes[0].Title != "The data server stopped" || notes[0].Meta != "exit status 1 · the app starts it again by itself" {
		t.Fatalf("%+v", notes)
	}
	f.c.DataServer("up", "")
	f.c.DataServer("down", "")
	if n := len(f.c.List().Notes); n != 2 {
		t.Fatalf("another stop is told again: %d", n)
	}

	// A stop the data server comes back from at once is not news.
	f.c.opts.DownAfter = time.Hour
	f.c.DataServer("up", "")
	f.c.DataServer("down", "")
	f.c.DataServer("up", "")
	if n := len(f.c.List().Notes); n != 2 || f.c.down != nil {
		t.Fatalf("%d notes", n)
	}
}

func TestATerminalHasOneNoteThatWaitsUntilItIsSeen(t *testing.T) {
	f := newFixture(t)
	f.c.TerminalNote(TerminalNews{ID: "t1", Title: "claude waits for you", Meta: "web", Lamp: "hollow-red", Waits: true})
	f.c.TerminalNote(TerminalNews{ID: "t2", Title: "npm test is done", Lamp: "off"})
	f.c.TerminalNote(TerminalNews{ID: "t1", Title: "claude asks you something", Meta: "web", Lamp: "hollow-red", Waits: true})
	notes := f.c.List().Notes
	if len(notes) != 2 || notes[0].Title != "claude asks you something" || notes[0].Terminal != "t1" || !notes[0].Waiting ||
		notes[1].Title != "npm test is done" || notes[1].Waiting {
		t.Fatalf("%+v", notes)
	}
	if fresh := f.lastFresh(); len(fresh) != 1 || fresh[0] != notes[0].ID {
		t.Fatalf("fresh %v", fresh)
	}
	// Seen: what waited has nothing left to say, what happened is read.
	f.c.TerminalSeen("t1")
	if got := f.c.List(); got.Unread != 1 || len(got.Notes) != 1 || got.Notes[0].Terminal != "t2" {
		t.Fatalf("%+v", got)
	}
	f.c.TerminalSeen("t2")
	if got := f.c.List(); got.Unread != 0 || len(got.Notes) != 1 {
		t.Fatalf("%+v", got)
	}
	sent := len(f.sent)
	f.c.TerminalSeen("t1")
	f.c.TerminalSeen("t2")
	if len(f.sent) != sent {
		t.Fatal("a note seen before changes nothing")
	}
	// The terminals end with the app: after a restart nothing of them waits.
	f.c.TerminalNote(TerminalNews{ID: "t3", Title: "codex waits for you", Waits: true})
	f.open()
	if notes := f.c.List().Notes; len(notes) != 1 || notes[0].Terminal != "t2" {
		t.Fatalf("%+v", notes)
	}
	f.settings["notifications.terminal"] = false
	f.c.TerminalNote(TerminalNews{ID: "t4", Title: "claude waits for you", Waits: true})
	if notes := f.c.List().Notes; len(notes) != 1 {
		t.Fatalf("the user turned them off: %+v", notes)
	}
}

func TestReadingAndClearing(t *testing.T) {
	f := newFixture(t)
	f.look(working("a1", task{"t1", "RUNNING", ""}), working("b2", task{"t1", "RUNNING", ""}))
	f.look(working("a1", task{"t1", "MERGED", ""}), working("b2", task{"t1", "MERGED", ""}))
	notes := f.c.List().Notes
	if got := f.c.MarkRead([]string{notes[0].ID}, false); got.Unread != 1 {
		t.Fatalf("%+v", got)
	}
	if got := f.c.MarkRead(nil, true); got.Unread != 0 {
		t.Fatalf("%+v", got)
	}
	if got := f.c.Clear([]string{notes[1].ID, "gone"}); len(got.Notes) != 1 || got.Notes[0].ID != notes[1].ID {
		t.Fatalf("what is named stays: %+v", got)
	}
	if got := f.c.Clear(nil); len(got.Notes) != 0 {
		t.Fatalf("%+v", got)
	}
	f.open()
	if notes := f.look(working("a1", task{"t1", "MERGED", ""})); len(notes) != 0 || len(f.c.List().Notes) != 0 {
		t.Fatal("cleared notes stay cleared, and nothing is told again")
	}
}

func TestTheListKeepsTheNewestNotes(t *testing.T) {
	f := newFixture(t)
	for i := 0; i < MaxNotes+5; i++ {
		f.c.Updates([]Update{{Harness: "codex", Version: "0.1." + string(rune('a'+i%26)) + strings.Repeat("x", i/26)}}, nil)
		f.clock.now = f.clock.now.Add(time.Second)
	}
	notes := f.c.List().Notes
	if len(notes) != MaxNotes || notes[0].At < notes[len(notes)-1].At {
		t.Fatalf("%d notes, newest first", len(notes))
	}
}

func TestABrokenFileIsMovedAsideAndANewerOneIsLeftAlone(t *testing.T) {
	f := newFixture(t)
	if err := os.MkdirAll(filepath.Dir(f.path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(f.path, []byte("{not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	if note := f.open(); !strings.Contains(note, "moved to") {
		t.Fatalf("%q", note)
	}
	if len(f.c.List().Notes) != 0 {
		t.Fatal("starts empty")
	}
	if err := os.Mkdir(f.path, 0o700); err != nil { // nor one that cannot be read
		t.Fatal(err)
	}
	if note := f.open(); !strings.Contains(note, "moved to") {
		t.Fatalf("%q", note)
	}
	newer := `{"version": 9, "notes": [{"id": "n1", "kind": "run-ended", "title": "From later", "lamp": "green", "at": 1, "read": false}]}`
	if err := os.WriteFile(f.path, []byte(newer), 0o600); err != nil {
		t.Fatal(err)
	}
	if note := f.open(); note != ErrNewer.Error() {
		t.Fatalf("%q", note)
	}
	f.c.MarkRead(nil, true)
	if data, _ := os.ReadFile(f.path); string(data) != newer {
		t.Fatal("a later app's file is not written over")
	}
}

func TestLongWordsAreClipped(t *testing.T) {
	if got := clip("a  b\n c"); got != "a b c" {
		t.Fatalf("%q", got)
	}
	if got := clip("Add \u202eabc\u202c, \u2066so\u2069"); got != "Add abc, so" {
		t.Fatalf("%q", got)
	}
	long := strings.Repeat("é", maxText+10)
	if got := clip(long); len([]rune(got)) != maxText || !strings.HasSuffix(got, "…") {
		t.Fatalf("%q", got)
	}
}

func TestAnExtensionsNoteIsToldOncePerKeyAlsoAcrossARestart(t *testing.T) {
	f := newFixture(t)
	opens := &Opens{Panel: "detail", Context: json.RawMessage(`{"number":1}`), Project: "/src/shop"}
	if !f.c.ExtensionNote("github", "GitHub", "pr-1", "Pull request 1 merged", "shop", opens) {
		t.Fatal("not told")
	}
	if f.c.ExtensionNote("github", "GitHub", "pr-1", "Pull request 1 merged", "shop", opens) {
		t.Fatal("told twice")
	}
	notes := f.c.List().Notes
	if len(notes) != 1 || notes[0].Kind != Extension || notes[0].Extension != "github" || notes[0].Meta != "GitHub · shop" || notes[0].Opens != opens {
		t.Fatalf("notes %+v", notes)
	}
	if fresh := f.lastFresh(); len(fresh) != 1 {
		t.Fatalf("fresh %v", fresh)
	}
	f.open()
	if kept := f.c.List().Notes[0].Opens; kept == nil || kept.Panel != "detail" || kept.Project != "/src/shop" || !strings.Contains(string(kept.Context), `"number"`) {
		t.Fatalf("where it leads after a restart: %+v", kept)
	}
	if f.c.ExtensionNote("github", "GitHub", "pr-1", "again", "", nil) {
		t.Fatal("told again after a restart")
	}
	if !f.c.ExtensionNote("other", "Other", "pr-1", "Same key, another extension", "", nil) {
		t.Fatal("another extension's key was taken as told")
	}
	f.settings[SettingPrefix+Extension] = false
	f.c.ExtensionNote("github", "GitHub", "pr-2", "Off", "", nil)
	if got := len(f.c.List().Notes); got != 2 {
		t.Fatalf("a note of a kind turned off was listed: %d", got)
	}
}

func TestAnExtensionThatTellsOfEveryStepPushesNothingOut(t *testing.T) {
	f := newFixture(t)
	f.c.ExtensionNote("github", "GitHub", "pr-1", "Pull request 1 merged", "", nil)
	loud := 0
	for i := range 2 * MaxNotes {
		if !f.c.ExtensionNote("loop", "Loop", strconv.Itoa(i), "Step "+strconv.Itoa(i), "", nil) {
			t.Fatal("not told")
		}
		if len(f.lastFresh()) > 0 {
			loud++
		}
	}
	notes := f.c.List().Notes
	if len(notes) != MaxOwn+1 || notes[0].Title != "Step 399" || notes[MaxOwn].Title != "Pull request 1 merged" {
		t.Fatalf("%d notes, from %q to %q", len(notes), notes[0].Title, notes[len(notes)-1].Title)
	}
	if loud != MaxLoud {
		t.Errorf("%d of them called for attention within a minute, not %d", loud, MaxLoud)
	}
	// Another one is heard meanwhile, and this one again once a minute went by.
	f.c.ExtensionNote("github", "GitHub", "pr-2", "Pull request 2 merged", "", nil)
	if len(f.lastFresh()) != 1 {
		t.Error("another extension was kept quiet too")
	}
	f.clock.now = f.clock.now.Add(time.Minute)
	f.c.ExtensionNote("loop", "Loop", "later", "Later", "", nil)
	if len(f.lastFresh()) != 1 {
		t.Error("still quiet a minute later")
	}
}

// sentEvents is every run event the center sent since the fixture opened.
func (f *fixture) sentEvents() []Event {
	var out []Event
	for _, e := range f.events {
		out = append(out, e.Events...)
	}
	return out
}

func TestRunEventsIgnoreTheSwitchesAndAreKeptAcrossARestart(t *testing.T) {
	f := newFixture(t)
	for _, k := range Kinds {
		f.settings[SettingPrefix+k.ID] = false
	}
	f.look(working("a1", task{"t1", "RUNNING", ""}))
	if notes := f.look(working("a1", task{"t1", "MERGED", ""})); len(notes) != 0 {
		t.Fatalf("the bell is off: %+v", notes)
	}
	got := f.c.Events(0, 0)
	if len(got.Events) != 2 || got.Last != 2 || got.Events[0].Name != EventTaskStatus || got.Events[1].Name != EventRunEnded || got.Gap {
		t.Fatalf("the stream is not: %+v", got)
	}
	if len(f.events) == 0 || f.events[len(f.events)-1].Last != 2 {
		t.Fatalf("sent: %+v", f.events)
	}
	// A restart keeps them, and the numbers go on.
	f.open()
	f.c.Publish()
	if last := f.events[len(f.events)-1]; last.Last != 2 || len(last.Events) != 0 {
		t.Fatalf("a page that subscribes learns the newest number, and no event again: %+v", last)
	}
	f.look(working("b2", task{"t1", "RUNNING", ""}))
	f.look(working("b2", task{"t1", "FAIL", ""}))
	if got := f.c.Events(2, 0); len(got.Events) != 3 || got.Events[0].Seq != 3 || got.Events[2].Name != EventRunEnded || got.Last != 5 {
		t.Fatalf("after 2: %+v", got)
	}
	if got := f.c.Events(0, 1); len(got.Events) != 1 || got.Events[0].Seq != 1 {
		t.Fatalf("a page of one: %+v", got)
	}
	// Only the newest are kept: a page that comes back too late is told it missed some.
	f.c.mu.Lock()
	f.c.state.Events = f.c.state.Events[2:]
	f.c.mu.Unlock()
	if got := f.c.Events(0, 0); !got.Gap || len(got.Events) != 3 {
		t.Fatalf("a gap: %+v", got)
	}
	if got := f.c.Events(2, 0); got.Gap {
		t.Fatalf("no gap after 2: %+v", got)
	}
}

func TestOnlyTheNewestRunEventsAreKept(t *testing.T) {
	f := newFixture(t)
	f.c.mu.Lock()
	events := make([]Event, MaxEvents+5)
	for i := range events {
		events[i] = Event{Name: EventTaskStatus, Data: map[string]any{}}
	}
	f.c.record(events)
	kept := len(f.c.state.Events)
	first := f.c.state.Events[0].Seq
	f.c.mu.Unlock()
	if kept != MaxEvents || first != 6 {
		t.Fatalf("kept %d from %d", kept, first)
	}
}
