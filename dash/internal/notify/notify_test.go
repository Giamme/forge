package notify

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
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
	branch           string
	updated          time.Time
	tasks            []task
}

func list(runs ...run) []byte {
	var out []map[string]any
	for _, r := range runs {
		counts := map[string]int{}
		var statuses []map[string]any
		for _, t := range r.tasks {
			counts[t.status]++
			statuses = append(statuses, map[string]any{"id": t.id, "status": t.status, "title": t.title, "difficulty": nil, "accepted": false})
		}
		kind := "plan"
		if r.kind != "" {
			kind = r.kind
		}
		item := map[string]any{"key": r.key, "kind": kind, "goal": r.goal, "repo": r.repo, "run_id": "r-" + r.key, "counts": counts,
			"task_count": len(r.tasks), "task_statuses": statuses, "verification_status": nil, "final_review": nil}
		if r.verification != "" {
			item["verification_status"] = r.verification
		}
		if r.review != "" {
			item["final_review"] = r.review
		}
		if r.approval != "" {
			item["approval"] = r.approval
		}
		if r.branch != "" {
			item["repo_branch"] = r.branch
		}
		item["repo_root"] = r.repo
		if !r.updated.IsZero() {
			item["updated"] = float64(r.updated.UnixMilli()) / 1000
		}
		out = append(out, item)
	}
	body, _ := json.Marshal(map[string]any{"runs": out})
	return body
}

// forge answers a run's detail: its scheduler and its tasks' questions.
type forge struct {
	live    bool
	tasks   []map[string]any
	reads   int
	failing bool
}

func (f *forge) fetch(_ context.Context, path string) ([]byte, error) {
	f.reads++
	if f.failing {
		return nil, errors.New("the data server is not running")
	}
	return json.Marshal(map[string]any{"key": strings.TrimPrefix(path, "/api/runs/"), "scheduler": map[string]any{"live": f.live},
		"tasks": f.tasks})
}

type sent struct{ retained, change List }

type fixture struct {
	t        *testing.T
	path     string
	clock    *clock
	forge    *forge
	settings map[string]bool
	sent     []sent
	events   []Events // the changes sent on EventsTopic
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
	f.c.look(context.Background(), list(runs...))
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

func TestTheFirstLookOnlyLearnsWhereRunsStand(t *testing.T) {
	f := newFixture(t)
	if notes := f.look(working("a1", task{"t1", "RUNNING", ""}), working("b2", task{"t1", "NEEDS_INPUT", ""})); len(notes) != 0 {
		t.Fatalf("a first look tells nothing: %+v", notes)
	}
	// A plan that is new is the exception: it waits for the user.
	plan := run{key: "c3", goal: "Paginate the product search", repo: "/src/catalog-service", approval: "waiting", updated: t0.Add(-time.Minute),
		tasks: []task{{"t1", "PENDING", ""}, {"t2", "PENDING", ""}, {"t3", "PENDING", ""}, {"t4", "PENDING", ""}, {"t5", "PENDING", ""}, {"t6", "PENDING", ""}}}
	old := run{key: "d4", goal: "An old plan", approval: "waiting", updated: t0.Add(-3 * time.Hour), tasks: []task{{"t1", "PENDING", ""}}}
	notes := f.look(working("a1", task{"t1", "RUNNING", ""}), plan, old)
	if len(notes) != 1 || notes[0].Title != "Plan ready: Paginate the product search" || notes[0].Meta != "6 tasks · catalog-service" ||
		notes[0].Kind != PlanReady || notes[0].Lamp != "off" || notes[0].Run != "c3" {
		t.Fatalf("a new plan is told, an old one is not: %+v", notes)
	}
}

func TestAFinishedRunIsToldOnceAlsoAcrossARestart(t *testing.T) {
	f := newFixture(t)
	f.look(working("a1", task{"t1", "MERGED", ""}, task{"t2", "RUNNING", ""}))
	finished := working("a1", task{"t1", "MERGED", ""}, task{"t2", "MERGED", ""})
	finished.review = "PASS"
	finished.updated = t0.Add(-time.Second)
	notes := f.look(finished)
	if len(notes) != 2 {
		t.Fatalf("the run finished and its final review passed: %+v", notes)
	}
	var end Note
	for _, n := range notes {
		if n.Kind == RunEnded {
			end = n
		}
	}
	if end.Title != "Remove the legacy XML exporter finished" || end.Meta != "catalog-service · 2 tasks merged · final review passed" ||
		end.Lamp != "green" || end.At != t0.Add(-time.Second).UnixMilli() || end.Read {
		t.Fatalf("the end: %+v", end)
	}
	if fresh := f.lastFresh(); len(fresh) != 2 {
		t.Fatalf("both are worth telling at once: %v", fresh)
	}
	if len(f.sent[len(f.sent)-1].retained.Fresh) != 0 {
		t.Fatal("a page that subscribes later gets the list without the fresh ids")
	}
	if notes := f.look(finished); len(notes) != 0 {
		t.Fatalf("told once: %+v", notes)
	}

	// The app restarts, and the page reloads: nothing is told again.
	if note := f.open(); note != "" {
		t.Fatal(note)
	}
	if got := f.c.List(); len(got.Notes) != 2 || got.Unread != 2 {
		t.Fatalf("the notes are kept: %+v", got)
	}
	if notes := f.look(finished); len(notes) != 0 {
		t.Fatalf("a restart tells nothing again: %+v", notes)
	}
}

func TestWhatEndedWhileTheAppWasClosedIsToldAtItsNextLook(t *testing.T) {
	f := newFixture(t)
	f.look(working("a1", task{"t1", "RUNNING", ""}))
	f.open()
	f.clock.now = t0.Add(5 * time.Hour)
	finished := working("a1", task{"t1", "MERGED", ""})
	finished.updated = t0.Add(time.Hour)
	notes := f.look(finished)
	if len(notes) != 1 || notes[0].At != t0.Add(time.Hour).UnixMilli() {
		t.Fatalf("told, as of when it ended: %+v", notes)
	}
	if fresh := f.lastFresh(); len(fresh) != 0 {
		t.Fatalf("four hours later it goes to the list without a toast: %v", fresh)
	}
}

func TestATaskThatNeedsTheUserSaysWhatItAsks(t *testing.T) {
	f := newFixture(t)
	runs := func(t1, t2, t3 string) run {
		r := working("a1", task{"reconcile", t1, "Reconcile payouts"}, task{"retry-backoff", t2, "Parallel uploads"},
			task{"sign-off", t3, "Legal sign-off"})
		r.repo = "/src/ledger-import"
		return r
	}
	f.look(runs("RUNNING", "RUNNING", "PENDING"))
	f.forge.live = true
	f.forge.tasks = []map[string]any{
		{"id": "reconcile", "needs_input": "The implementer asked:\n\n  Which date column decides the payout day?\nThe ledger has two.", "decision": nil},
		{"id": "retry-backoff", "needs_input": nil, "decision": map[string]any{"reasons": []string{"cap"}, "text": "It failed review three times."}},
	}
	notes := f.look(runs("NEEDS_INPUT", "NEEDS_DECISION", "EXTERNAL"))
	if len(notes) != 3 || f.forge.reads != 1 {
		t.Fatalf("three tasks wait, read with one look at the run: %d reads, %+v", f.forge.reads, notes)
	}
	want := map[string][2]string{
		"reconcile":     {"Which date column decides the payout day?", "ledger-import · Reconcile payouts"},
		"retry-backoff": {"retry-backoff stopped: it used every attempt it had", "ledger-import · Parallel uploads · needs a decision"},
		"sign-off":      {"Legal sign-off waits on a person", "ledger-import · Remove the legacy XML exporter"},
	}
	for _, n := range notes {
		if w := want[n.Task]; n.Title != w[0] || n.Meta != w[1] || n.Kind != NeedsYou || n.Lamp != "hollow-red" || !n.Waiting {
			t.Errorf("%s: %+v", n.Task, n)
		}
	}
	// Answered: the note stays, and no longer waits.
	f.look(runs("RUNNING", "NEEDS_DECISION", "EXTERNAL"))
	for _, n := range f.c.List().Notes {
		if n.Waiting != (n.Task != "reconcile") {
			t.Errorf("%s waiting %v", n.Task, n.Waiting)
		}
	}
}

func TestAQuestionIsToldEvenWhenItsWordsCannotBeRead(t *testing.T) {
	f := newFixture(t)
	f.look(working("a1", task{"t1", "RUNNING", "Reconcile payouts"}))
	f.forge.failing = true
	notes := f.look(working("a1", task{"t1", "NEEDS_INPUT", "Reconcile payouts"}))
	if len(notes) != 1 || notes[0].Title != "Reconcile payouts needs your answer" {
		t.Fatalf("%+v", notes)
	}
}

func TestARunBetweenTasksHasNotEnded(t *testing.T) {
	f := newFixture(t)
	f.look(working("a1", task{"t1", "RUNNING", ""}, task{"t2", "PENDING", ""}, task{"t3", "PENDING", ""}))
	// t1 failed and nothing runs for a moment, but the scheduler still does: it starts t2 next.
	f.forge.live = true
	between := working("a1", task{"t1", "FAIL", ""}, task{"t2", "PENDING", ""}, task{"t3", "PENDING", ""})
	if notes := f.look(between); len(notes) != 0 || f.forge.reads != 1 {
		t.Fatalf("not an end while the scheduler runs: %d reads, %+v", f.forge.reads, notes)
	}
	f.clock.now = t0.Add(Recheck / 2)
	if notes := f.look(between); len(notes) != 0 || f.forge.reads != 1 {
		t.Fatalf("asked again only after a while: %d reads", f.forge.reads)
	}
	// The scheduler has gone: the run ended.
	f.forge.live = false
	f.clock.now = t0.Add(Recheck * 2)
	notes := f.look(between)
	if len(notes) != 1 || notes[0].Title != "Remove the legacy XML exporter ended with failures" || notes[0].Meta != "catalog-service · 1 of 3 failed" ||
		notes[0].Lamp != "red" {
		t.Fatalf("%+v", notes)
	}
	if notes := f.look(between); len(notes) != 0 {
		t.Fatalf("told once: %+v", notes)
	}
	// Stopped by hand: told as stopped.
	f.look(working("b2", task{"t1", "RUNNING", ""}, task{"t2", "MERGED", ""}))
	notes = f.look(working("b2", task{"t1", "INTERRUPTED", ""}, task{"t2", "MERGED", ""}))
	if len(notes) != 1 || notes[0].Title != "Remove the legacy XML exporter stopped" || notes[0].Meta != "catalog-service · 1 of 2 done" ||
		notes[0].Lamp != "hollow-amber" {
		t.Fatalf("%+v", notes)
	}
}

func TestAnAnsweredQuestionIsNotAnEnd(t *testing.T) {
	f := newFixture(t)
	f.look(working("a1", task{"t1", "NEEDS_INPUT", ""}, task{"t2", "MERGED", ""}))
	// Answered: the task waits for the scheduler the user resumes.
	if notes := f.look(working("a1", task{"t1", "PENDING", ""}, task{"t2", "MERGED", ""})); len(notes) != 0 {
		t.Fatalf("%+v", notes)
	}
}

func TestVerificationAndTheFinalReview(t *testing.T) {
	f := newFixture(t)
	r := working("a1", task{"t1", "MERGED", ""})
	r.verification = "RUNNING"
	f.look(r)
	r.verification = "FAIL"
	notes := f.look(r)
	if len(notes) != 2 {
		t.Fatalf("verification failed, and with it the run finished: %+v", notes)
	}
	if notes[0].Kind == RunEnded {
		notes[0], notes[1] = notes[1], notes[0]
	}
	if notes[0].Title != "Verification failed: Remove the legacy XML exporter" || notes[0].Lamp != "red" {
		t.Fatalf("%+v", notes[0])
	}
	r.review = "FAIL"
	notes = f.look(r)
	if len(notes) != 1 || notes[0].Title != "Final review failed: Remove the legacy XML exporter" || notes[0].Kind != Review {
		t.Fatalf("%+v", notes)
	}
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
	if len(notes) != 1 || notes[0].Title != "t2 hit a merge conflict" || notes[0].Meta != "catalog-service · Upload in parts" {
		t.Fatalf("%+v", notes)
	}
	kinds := f.c.List().Kinds
	if len(kinds) != len(Kinds) || kinds[0] != (KindState{NeedsYou, true}) || kinds[5] != (KindState{TaskFailed, true}) {
		t.Fatalf("the switches as the user has them: %+v", kinds)
	}
}

func TestAHarnessUpdateIsToldOncePerVersion(t *testing.T) {
	f := newFixture(t)
	f.c.Updates([]Update{{Harness: "codex", Version: "0.165.0", Installed: "0.164.2", Channel: "npm under nvm"}})
	f.c.Updates([]Update{{Harness: "codex", Version: "0.165.0", Installed: "0.164.2"}})
	f.open()
	f.c.Updates([]Update{{Harness: "codex", Version: "0.165.0", Installed: "0.164.2"}})
	notes := f.c.List().Notes
	if len(notes) != 1 || notes[0].Title != "codex 0.165.0 is ready" || notes[0].Meta != "0.164.2 installed, through npm under nvm" ||
		notes[0].Harness != "codex" || notes[0].Lamp != "hollow-amber" {
		t.Fatalf("%+v", notes)
	}
	f.c.Updates([]Update{{Harness: "codex", Version: "0.166.0", Installed: "0.164.2"}})
	if notes := f.c.List().Notes; len(notes) != 2 || notes[0].Title != "codex 0.166.0 is ready" {
		t.Fatalf("a newer version is news again: %+v", notes)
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
		f.c.Updates([]Update{{Harness: "codex", Version: "0.1." + string(rune('a'+i%26)) + strings.Repeat("x", i/26)}})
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

func TestTheBellAndTheRunEventsAgree(t *testing.T) {
	f := newFixture(t)
	f.settings["notifications.task-failed"] = true
	f.forge.live = true // between tasks, so the failing task is not yet an end
	plan := run{key: "a1", goal: "Paginate the product search", repo: "/src/catalog", approval: "waiting", updated: t0.Add(-time.Minute),
		tasks: []task{{"t1", "PENDING", ""}, {"t2", "PENDING", ""}, {"t3", "PENDING", ""}}}
	var notes []Note
	notes = append(notes, f.look(plan)...)
	steps := [][]task{
		{{"t1", "RUNNING", ""}, {"t2", "PENDING", ""}, {"t3", "PENDING", ""}},
		{{"t1", "NEEDS_INPUT", ""}, {"t2", "RUNNING", ""}, {"t3", "PENDING", ""}},
		{{"t1", "RUNNING", ""}, {"t2", "FAIL", ""}, {"t3", "EXTERNAL", ""}},
		{{"t1", "MERGED", ""}, {"t2", "MERGED", ""}, {"t3", "MERGED", ""}},
	}
	for i, tasks := range steps {
		r := run{key: "a1", goal: plan.goal, repo: plan.repo, branch: "main", tasks: tasks}
		if i == len(steps)-1 {
			r.verification, r.review = "FAIL", "PASS"
		}
		notes = append(notes, f.look(r)...)
	}
	// The bell, oldest first, as the stream has it.
	byName := map[string]string{PlanReady: EventPlanReady, NeedsYou: EventNeedsYou, TaskFailed: EventTaskFailed,
		Verification: EventVerification, Review: EventReview, RunEnded: EventRunEnded}
	var bell, stream []string
	seen := map[string]bool{}
	for _, n := range notes {
		seen[byName[n.Kind]+" "+n.Run+" "+n.Task] = true
	}
	for k := range seen {
		bell = append(bell, k)
	}
	all := f.sentEvents()
	var statuses []string
	for _, e := range all {
		task, _ := e.Data["task"].(string)
		if e.Data["run"] != "a1" || e.Data["project"] != "/src/catalog" {
			t.Fatalf("an event names its run and project: %+v", e)
		}
		if e.Name == EventTaskStatus {
			statuses = append(statuses, task+" "+e.Data["before"].(string)+">"+e.Data["status"].(string))
			continue
		}
		stream = append(stream, e.Name+" "+e.Data["run"].(string)+" "+task)
	}
	sortStrings(bell)
	sortStrings(stream)
	if strings.Join(bell, "|") != strings.Join(stream, "|") || len(bell) != 7 {
		t.Fatalf("the bell %v, the stream %v", bell, stream)
	}
	if want := "t1 PENDING>RUNNING|t1 RUNNING>NEEDS_INPUT|t2 PENDING>RUNNING|t1 NEEDS_INPUT>RUNNING|t2 RUNNING>FAIL|t3 PENDING>EXTERNAL|" +
		"t1 RUNNING>MERGED|t2 FAIL>MERGED|t3 EXTERNAL>MERGED"; strings.Join(statuses, "|") != want {
		t.Fatalf("task.status: %s", strings.Join(statuses, "|"))
	}
	for i, e := range all {
		if e.Seq != int64(i+1) {
			t.Fatalf("numbered one by one: %+v", all)
		}
		switch e.Name {
		case EventRunEnded:
			if e.Data["outcome"] != "finished" || e.Data["branch"] != "forge/r-a1-integration" || e.Data["base"] != "main" || e.Data["goal"] != "Paginate the product search" {
				t.Fatalf("%+v", e)
			}
		case EventNeedsYou:
			if which := e.Data["which"]; (e.Data["task"] == "t1" && which != "question") || (e.Data["task"] == "t3" && which != "person") {
				t.Fatalf("%+v", e)
			}
		case EventPlanReady:
			if e.Data["tasks"] != 3 {
				t.Fatalf("%+v", e)
			}
		case EventReview:
			if e.Data["verdict"] != "PASS" {
				t.Fatalf("%+v", e)
			}
		}
	}
}

func TestARunThatEndedNamesItsOwnBranchOnlyWhenItHasOne(t *testing.T) {
	f := newFixture(t)
	solo := working("a1", task{"solo", "RUNNING", ""})
	solo.kind, solo.branch = "solo", "main"
	f.look(solo)
	solo.tasks = []task{{"solo", "PASS", ""}}
	f.look(solo)
	all := f.sentEvents()
	ended := all[len(all)-1]
	if _, has := ended.Data["branch"]; ended.Name != EventRunEnded || has || ended.Data["base"] != "main" {
		t.Fatalf("%+v", ended)
	}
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

func sortStrings(list []string) {
	for i := 1; i < len(list); i++ {
		for j := i; j > 0 && list[j] < list[j-1]; j-- {
			list[j], list[j-1] = list[j-1], list[j]
		}
	}
}
