package notify

import (
	"context"
	"encoding/json"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

// says is a note in short: its lamp, its title and its meta line.
func says(notes []Note) string {
	var out []string
	for _, n := range notes {
		out = append(out, n.Lamp+" | "+n.Title+" | "+n.Meta)
	}
	return strings.Join(out, "\n")
}

// read is a run as the center reads it.
func read(t *testing.T, r run) summary {
	t.Helper()
	var out struct {
		Runs []summary `json:"runs"`
	}
	if err := json.Unmarshal(list(r), &out); err != nil {
		t.Fatal(err)
	}
	return out.Runs[0]
}

func TestTheFirstLookOnlyLearnsWhereRunsStand(t *testing.T) {
	f := newFixture(t)
	if notes := f.look(working("a1", task{"t1", "RUNNING", ""}), working("b2", task{"t1", "NEEDS_INPUT", ""})); len(notes) != 0 {
		t.Fatalf("a first look tells nothing: %+v", notes)
	}
	// A plan that is new is the exception: it waits for the user.
	plan := run{key: "c3", goal: "Paginate the product search", repo: "/src/catalog-service", approval: "waiting", updated: t0.Add(-time.Minute),
		tasks: []task{{"t1", "PENDING", ""}, {"t2", "PENDING", ""}, {"t3", "PENDING", ""}}}
	old := run{key: "d4", goal: "An old plan", approval: "waiting", updated: t0.Add(-3 * time.Hour), tasks: []task{{"t1", "PENDING", ""}}}
	notes := f.look(working("a1", task{"t1", "RUNNING", ""}), plan, old)
	if says(notes) != "hollow-red | Plan ready: Paginate the product search | 3 tasks · catalog-service" ||
		notes[0].Kind != PlanReady || notes[0].Run != "c3" || !notes[0].Waiting {
		t.Fatalf("a new plan is told, an old one is not: %+v", notes)
	}
}

func TestAPlansNoteFollowsWhatTheUserDoesWithIt(t *testing.T) {
	f := newFixture(t)
	plan := func(key string) run {
		return run{key: key, goal: "Plan " + key, repo: "/src/shop", approval: "waiting", updated: t0, tasks: []task{{"t1", "PENDING", ""}}}
	}
	f.look(plan("a1"), plan("b2"), plan("c3"))
	approved := plan("a1")
	approved.approval, approved.atWork = "", "run"
	if notes := f.look(approved, plan("b2")); len(notes) != 0 { // and c3 was thrown away
		t.Fatalf("%+v", notes)
	}
	notes := f.c.List().Notes
	if len(notes) != 2 {
		t.Fatalf("a plan that was thrown away leaves no note: %+v", notes)
	}
	for _, n := range notes {
		if n.Waiting != (n.Run == "b2") || n.Read != (n.Run == "a1") {
			t.Errorf("%s: %+v", n.Run, n)
		}
	}
}

func TestARunHasOneNoteForItsEndWithItsChecksAndItsReview(t *testing.T) {
	f := newFixture(t)
	r := working("a1", task{"t1", "MERGED", ""}, task{"t2", "RUNNING", ""})
	r.atWork = "run"
	f.look(r)
	r.tasks[1].status = "MERGED"
	r.verification = "RUNNING"
	quiet := func(what string) {
		t.Helper()
		if notes := f.look(r); len(notes) != 0 {
			t.Fatalf("%s: %+v", what, notes)
		}
	}
	quiet("its checks run")
	r.verification = "PASS"
	quiet("its final review runs")
	r.review = "PASS"
	quiet("it is being put away")
	r.atWork, r.updated = "", t0.Add(-time.Second)
	notes := f.look(r)
	if says(notes) != "green | Finished: Remove the legacy XML exporter | catalog-service · 2 tasks · the checks and the final review pass" ||
		notes[0].Kind != RunEnded || notes[0].At != t0.Add(-time.Second).UnixMilli() || notes[0].Read {
		t.Fatalf("%+v", notes)
	}
	if fresh := f.lastFresh(); len(fresh) != 1 || len(f.sent[len(f.sent)-1].retained.Fresh) != 0 {
		t.Fatalf("worth telling at once, but not to a page that subscribes later: %v", fresh)
	}
	quiet("told once")
	// The app restarts, and the page reloads: nothing is told again.
	if note := f.open(); note != "" {
		t.Fatal(note)
	}
	if got := f.c.List(); len(got.Notes) != 1 || got.Unread != 1 {
		t.Fatalf("the notes are kept: %+v", got)
	}
	quiet("a restart tells nothing again")
}

func TestTheEndOfARunSaysHowItWent(t *testing.T) {
	three := func(a, b, c string) []task {
		return []task{{"cart", a, "A cart"}, {"prices", b, "Prices"}, {"orders", c, "Orders"}}
	}
	exit := func(code any, said string) map[string]any {
		return map[string]any{"launch": map[string]any{"command": "run", "at": 1, "exit": code, "said": said}}
	}
	for name, c := range map[string]struct {
		end  run
		more map[string]any
		off  string
		want string
		kind string
	}{
		"all is well":                  {end: run{tasks: three("MERGED", "MERGED", "MERGED"), verification: "PASS"}, want: "green | Finished: Orders | shop · 3 tasks · the checks pass"},
		"no checks":                    {end: run{tasks: three("MERGED", "NOCHANGES", "MERGED")}, want: "green | Finished: Orders | shop · 3 tasks"},
		"only a review":                {end: run{tasks: three("MERGED", "MERGED", "MERGED"), review: "PASS"}, want: "green | Finished: Orders | shop · 3 tasks · the final review passes"},
		"a review with small findings": {end: run{tasks: three("MERGED", "MERGED", "MERGED"), review: "ACCEPTED"}, want: "green | Finished: Orders | shop · 3 tasks · the final review passes"},
		"a review with no clear verdict": {end: run{tasks: three("MERGED", "MERGED", "MERGED"), review: "UNKNOWN"}, kind: Review,
			want: "hollow-amber | The final review has no clear verdict: Orders | shop · all 3 tasks are in"},
		"an old review": {end: run{tasks: three("MERGED", "MERGED", "MERGED"), review: "FAIL", outdated: true}, want: "green | Finished: Orders | shop · 3 tasks"},
		"its checks were stopped": {end: run{tasks: three("MERGED", "MERGED", "MERGED"), verification: "INTERRUPTED"}, more: exit(130, "forge: stopped"),
			want: "green | Finished: Orders | shop · 3 tasks · its checks were stopped"},
		"already landed": {end: run{tasks: three("MERGED", "MERGED", "MERGED"), landed: "main"}, want: "green | Finished: Orders | shop · 3 tasks · in main"},
		"already merged": {end: run{tasks: three("MERGED", "MERGED", "MERGED"), merged: "origin/main"}, want: "green | Finished: Orders | shop · 3 tasks · in origin/main"},
		"the checks fail": {end: run{tasks: three("MERGED", "MERGED", "MERGED"), verification: "FAIL"}, kind: Verification,
			more: map[string]any{"verification": map[string]any{"failing": []map[string]any{{"known": false}, {"known": true}, {"known": false}}}},
			want: "red | The checks fail: Orders | shop · 2 tests fail"},
		"the checks fail, and nobody counted": {end: run{tasks: three("MERGED", "MERGED", "MERGED"), verification: "FAIL"}, kind: Verification,
			want: "red | The checks fail: Orders | shop · all 3 tasks are in"},
		"the checks fail, a kind that is off": {end: run{tasks: three("MERGED", "MERGED", "MERGED"), verification: "FAIL"}, off: Verification,
			want: "red | The checks fail: Orders | shop · all 3 tasks are in"},
		"the review asks for changes": {end: run{tasks: three("MERGED", "MERGED", "MERGED"), review: "FAIL"}, kind: Review,
			more: map[string]any{"final_review": map[string]any{"findings": map[string]any{"confirmed": 2, "worst": "P1"}}},
			want: "red | The final review asks for changes: Orders | shop · 2 findings, the worst P1"},
		"the review has one finding": {end: run{tasks: three("MERGED", "MERGED", "MERGED"), review: "FAIL"}, kind: Review,
			more: map[string]any{"final_review": map[string]any{"findings": map[string]any{"confirmed": 1, "worst": "P1"}}},
			want: "red | The final review asks for changes: Orders | shop · 1 finding, a P1"},
		"one task broke": {end: run{tasks: three("MERGED", "FAIL", "BLOCKED")}, want: "red | Failed: Orders | shop · prices failed its review"},
		"one changed nothing": {end: run{tasks: three("MERGED", "FAIL", "BLOCKED")}, more: map[string]any{"tasks": []map[string]any{{"id": "prices", "stopped": map[string]any{"why": "empty"}}}},
			want: "red | Failed: Orders | shop · prices ended without changing anything"},
		"its last try changed nothing": {end: run{tasks: three("MERGED", "FAIL", "BLOCKED")}, more: map[string]any{"tasks": []map[string]any{{"id": "prices", "stopped": map[string]any{"why": "same"}}}},
			want: "red | Failed: Orders | shop · prices changed nothing new on its last try"},
		"all of them broke": {end: run{tasks: three("ERROR", "FAIL", "FAIL")}, want: "red | Failed: Orders | shop · all 3 tasks failed"},
		"all of them changed nothing": {end: run{tasks: three("FAIL", "FAIL", "FAIL")},
			more: map[string]any{"tasks": []map[string]any{{"id": "cart", "stopped": map[string]any{"why": "empty"}}, {"id": "prices", "stopped": map[string]any{"why": "empty"}}, {"id": "orders", "stopped": map[string]any{"why": "empty"}}}},
			want: "red | Failed: Orders | shop · all 3 tasks ended without changing anything"},
		"two failed their reviews": {end: run{tasks: three("FAIL", "FAIL", "BLOCKED")}, want: "red | Failed: Orders | shop · cart and prices failed their reviews"},
		"one clashed":              {end: run{tasks: three("MERGED", "CONFLICT", "MERGED")}, want: "red | Failed: Orders | shop · prices clashes with work merged before it"},
		"git said no to one": {end: run{tasks: three("MERGED", "CONFLICT", "MERGED")}, more: map[string]any{"tasks": []map[string]any{{"id": "prices", "stopped": map[string]any{"why": "conflict", "files": []string{}, "said": "fatal: No space left on device"}}}},
			want: "red | Failed: Orders | shop · prices is ready, but git could not merge it"},
		"more of them broke": {end: run{tasks: three("ERROR", "TIMEOUT", "MERGED")}, want: "red | Failed: Orders | shop · 2 of 3 tasks failed"},
		"two clashed":        {end: run{tasks: three("MERGED", "CONFLICT", "CONFLICT")}, want: "red | Failed: Orders | shop · prices and orders clash with work merged before them"},
		"one review cannot read two of them": {end: run{tasks: three("IMPLEMENTED", "IMPLEMENTED", "MERGED")},
			more: map[string]any{"groups": []map[string]any{{"id": "w1", "title": "Wave 1", "review": "group", "status": "CONFLICT", "merged": false}}},
			want: "red | Stopped: Orders | shop · the tasks of “Wave 1” changed the same lines · 1 of 3 tasks done"},
		"a person stopped it": {end: run{tasks: three("MERGED", "INTERRUPTED", "PENDING")}, more: exit(130, "forge: stopped"),
			want: "hollow-amber | Stopped: Orders | shop · 1 of 3 tasks done"},
		"the computer slept": {end: run{tasks: three("MERGED", "INTERRUPTED", "PENDING")}, want: "hollow-amber | Stopped: Orders | shop · 1 of 3 tasks done"},
		"forge broke on it":  {end: run{tasks: three("MERGED", "PENDING", "PENDING")}, more: exit(1, "Traceback\nforge: no space left on device"), want: "red | Could not go on: Orders | shop · No space left on device"},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			f.forge.more = c.more
			if c.off != "" {
				f.settings[SettingPrefix+c.off] = false
			}
			r := run{key: "a1", goal: "Orders", repo: "/src/shop", tasks: three("RUNNING", "PENDING", "PENDING"), atWork: "run", atWorkSince: time.Unix(2, 0)}
			f.look(r)
			c.end.key, c.end.goal, c.end.repo = r.key, r.goal, r.repo
			notes := f.look(c.end)
			if kind := firstNonEmpty(c.kind, RunEnded); says(notes) != c.want || notes[0].Kind != kind {
				t.Fatalf("%+v", notes)
			}
			if events := f.sentEvents(); events[len(events)-1].Name != EventRunEnded || events[len(events)-1].Data["outcome"] != stateOf(read(t, c.end)) {
				t.Fatalf("%+v", events)
			}
		})
	}
}

func TestARunThatAProviderStoppedSaysSo(t *testing.T) {
	f := newFixture(t)
	r := working("a1", task{"t1", "MERGED", ""}, task{"t2", "RUNNING", ""}, task{"t3", "RUNNING", ""})
	f.look(r)
	f.forge.tasks = []map[string]any{{"id": "t2", "infra": map[string]any{"cause": "network", "harness": "codex", "needs_you": false}},
		{"id": "t3", "infra": map[string]any{"cause": "auth", "harness": "claude", "needs_you": true}}}
	r.tasks[1].status, r.tasks[2].status = "INFRA", "INFRA"
	if got := says(f.look(r)); got != "hollow-amber | Stopped: Remove the legacy XML exporter | catalog-service · Claude is not signed in · 1 of 3 tasks done" {
		t.Fatalf("what waits for the user comes first: %s", got)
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

func TestWhatAnEarlierAppToldIsNotToldAgain(t *testing.T) {
	f := newFixture(t)
	if err := os.MkdirAll(filepath.Dir(f.path), 0o700); err != nil {
		t.Fatal(err)
	}
	// It wrote no "told", no work, and called a run whose checks fail finished.
	kept := `{"version": 1, "seq": 1, "runs": {
		"a1": {"state": "finished", "tasks": {"t1": "MERGED"}, "verification": "FAIL", "seen": 20438},
		"b2": {"state": "failed", "tasks": {"t1": "INTERRUPTED"}, "seen": 20438},
		"c3": {"state": "running", "tasks": {"t1": "RUNNING"}, "seen": 20438}}, "harness": {}, "notes": []}`
	if err := os.WriteFile(f.path, []byte(kept), 0o600); err != nil {
		t.Fatal(err)
	}
	if note := f.open(); note != "" {
		t.Fatal(note)
	}
	failing := working("a1", task{"t1", "MERGED", ""})
	failing.verification = "FAIL"
	notes := f.look(failing, working("b2", task{"t1", "INTERRUPTED", ""}), working("c3", task{"t1", "MERGED", ""}))
	if len(notes) != 1 || notes[0].Run != "c3" {
		t.Fatalf("only the run that ran is news: %+v", notes)
	}
	if events := f.sentEvents(); len(events) != 2 || events[1].Name != EventRunEnded || events[1].Data["run"] != "c3" {
		t.Fatalf("%+v", events)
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
		{"id": "retry-backoff", "needs_input": nil, "attempts_total": 8, "attempt_cap": 8, "decision": map[string]any{"reasons": []string{"cap"}, "text": "It failed review three times."}},
	}
	notes := f.look(runs("NEEDS_INPUT", "NEEDS_DECISION", "EXTERNAL"))
	if len(notes) != 3 || f.forge.reads != 1 {
		t.Fatalf("three tasks wait, read with one look at the run: %d reads, %+v", f.forge.reads, notes)
	}
	want := map[string][2]string{
		"reconcile":     {"Which date column decides the payout day?", "ledger-import · Reconcile payouts"},
		"retry-backoff": {"retry-backoff used all of its 8 tries", "ledger-import · Parallel uploads · needs your decision"},
		"sign-off":      {"Legal sign-off waits on a person", "ledger-import · Remove the legacy XML exporter"},
	}
	for _, n := range notes {
		if w := want[n.Task]; n.Title != w[0] || n.Meta != w[1] || n.Kind != NeedsYou || n.Lamp != "hollow-red" || !n.Waiting {
			t.Errorf("%s: %+v", n.Task, n)
		}
	}
	// Answered: the note stays, read, and no longer waits.
	f.look(runs("RUNNING", "NEEDS_DECISION", "EXTERNAL"))
	for _, n := range f.c.List().Notes {
		if answered := n.Task == "reconcile"; n.Waiting == answered || n.Read != answered {
			t.Errorf("%s: %+v", n.Task, n)
		}
	}
}

func TestAQuestionIsToldEvenWhenItsWordsCannotBeRead(t *testing.T) {
	f := newFixture(t)
	f.look(working("a1", task{"t1", "RUNNING", "Reconcile payouts"}))
	f.forge.failing = true
	if got := says(f.look(working("a1", task{"t1", "NEEDS_INPUT", "Reconcile payouts"}))); got != "hollow-red | t1 has a question | catalog-service · Reconcile payouts" {
		t.Fatal(got)
	}
}

func TestARunBetweenTasksHasNotEnded(t *testing.T) {
	f := newFixture(t)
	f.look(working("a1", task{"t1", "RUNNING", ""}, task{"t2", "PENDING", ""}, task{"t3", "PENDING", ""}))
	// t1 failed and nothing runs for a moment, but the scheduler still does: it starts t2 next.
	f.forge.live = true
	between := working("a1", task{"t1", "FAIL", ""}, task{"t2", "PENDING", ""}, task{"t3", "PENDING", ""})
	if notes := f.look(between); len(notes) != 0 || f.forge.reads != 1 || f.again != Recheck {
		t.Fatalf("not an end while the scheduler runs: %d reads, again after %s, %+v", f.forge.reads, f.again, notes)
	}
	f.clock.now = t0.Add(Recheck / 3)
	if notes := f.look(between); len(notes) != 0 || f.forge.reads != 1 || f.again != Recheck-Recheck/3 {
		t.Fatalf("asked again only after a while: %d reads, again after %s", f.forge.reads, f.again)
	}
	// The scheduler has gone: the run ended.
	f.forge.live = false
	f.clock.now = t0.Add(Recheck)
	if got := says(f.look(between)); got != "red | Failed: Remove the legacy XML exporter | catalog-service · t1 failed its review" {
		t.Fatal(got)
	}
	if notes := f.look(between); len(notes) != 0 || f.again != 0 {
		t.Fatalf("told once: %+v", notes)
	}
}

// What a run came to is told though its list never changes again: the poller hands on only lists that differ.
func TestARunIsLookedAtAgainWithoutANewList(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newFixture(t)
		f.c.opts.Now = time.Now
		live := func(live bool) (reads int) {
			f.forge.mu.Lock()
			defer f.forge.mu.Unlock()
			f.forge.live = live
			return f.forge.reads
		}
		ctx, cancel := context.WithCancel(context.Background())
		go f.c.Run(ctx)
		f.c.Runs(list(working("a1", task{"t1", "RUNNING", ""}, task{"t2", "PENDING", ""})))
		synctest.Wait()
		live(true)
		f.c.Runs(list(working("a1", task{"t1", "FAIL", ""}, task{"t2", "PENDING", ""})))
		time.Sleep(Recheck / 2)
		synctest.Wait()
		if notes, reads := f.c.List().Notes, live(false); len(notes) != 0 || reads != 1 {
			t.Fatalf("too early: %d reads, %+v", reads, notes)
		}
		time.Sleep(Recheck)
		synctest.Wait()
		if notes, reads := f.c.List().Notes, live(false); len(notes) != 1 || reads != 2 {
			t.Fatalf("%d reads, %+v", reads, notes)
		}
		time.Sleep(time.Hour)
		cancel()
		synctest.Wait()
		if reads := live(false); reads != 2 {
			t.Fatalf("looked at again with nothing open: %d reads", reads)
		}
	})
}

func TestWhatThePersonDoesToATaskIsNotAnEnd(t *testing.T) {
	f := newFixture(t)
	r := working("a1", task{"t1", "NEEDS_INPUT", ""}, task{"t2", "MERGED", ""})
	f.look(r)
	// Answered: the task waits for the scheduler the user starts again.
	r.tasks[0].status = "PENDING"
	if notes := f.look(r); len(notes) != 0 {
		t.Fatalf("%+v", notes)
	}
	// It ran again, and stopped.
	r.tasks[0].status = "RUNNING"
	f.look(r)
	r.tasks[0].status = "INTERRUPTED"
	if got := says(f.look(r)); got != "hollow-amber | Stopped: Remove the legacy XML exporter | catalog-service · 1 of 2 tasks done" {
		t.Fatal(got)
	}
	// One of its tasks is made ready for another try, which is no news either, and its last one is taken as it is, which is
	// the end of the run.
	r.tasks[0].status = "PENDING"
	if notes := f.look(r); len(notes) != 0 {
		t.Fatalf("%+v", notes)
	}
	r.tasks[0].status = "MERGED"
	if got := says(f.look(r)); got != "green | Finished: Remove the legacy XML exporter | catalog-service · 2 tasks" {
		t.Fatal(got)
	}
}

// launched is the detail of a run whose last command the app started.
func launched(command string, at time.Time, exit any, said string) map[string]any {
	return map[string]any{"launch": map[string]any{"command": command, "at": at.Unix(), "exit": exit, "said": said}}
}

func TestAStartThatForgeTurnsDownIsTold(t *testing.T) {
	f := newFixture(t)
	r := run{key: "a1", goal: "Orders", repo: "/src/shop", approval: "waiting", updated: t0, tasks: []task{{"cart", "PENDING", ""}, {"prices", "PENDING", ""}}}
	f.look(r)
	// Approved, and over before anybody saw it at work.
	r.approval = ""
	f.forge.more = launched("run", t0, 3, "forge: its repository /src/shop is not there any more: nothing was started")
	if got := says(f.look(r)); got != "red | Could not start: Orders | shop · Its repository /src/shop is not there any more: nothing was started" {
		t.Fatal(got)
	}
	// Go on, and it is the same again.
	for range 2 {
		r.atWork, r.atWorkSince = "run", t0.Add(time.Minute)
		f.look(r)
		r.atWork = ""
		f.forge.more = launched("resume", t0.Add(time.Minute), 3, "forge: no")
		if got := says(f.look(r)); got != "red | Could not start: Orders | shop · No" {
			t.Fatal(got)
		}
	}
	// Later, with a task done.
	r.tasks[0].status = "RUNNING"
	f.look(r)
	r.tasks[0].status = "MERGED"
	f.forge.more = launched("resume", t0.Add(time.Minute), 130, "")
	f.look(r)
	r.atWork, r.atWorkSince = "run", t0.Add(time.Hour)
	f.look(r)
	r.atWork = ""
	f.forge.more = launched("resume", t0.Add(time.Hour), 2, "forge: no")
	if got := says(f.look(r)); got != "red | Could not go on: Orders | shop · No" {
		t.Fatal(got)
	}
	// One that ran, and came to the same end, tells it again: the person started it.
	r.atWork, r.atWorkSince = "run", t0.Add(2*time.Hour)
	f.look(r)
	r.atWork = ""
	f.forge.more = launched("resume", t0.Add(2*time.Hour), 8, "")
	if got := says(f.look(r)); got != "hollow-amber | Stopped: Orders | shop · 1 of 2 tasks done" {
		t.Fatal(got)
	}
	// And one that they stopped tells nothing more.
	r.atWork, r.atWorkSince = "run", t0.Add(3*time.Hour)
	f.look(r)
	r.atWork = ""
	f.forge.more = launched("resume", t0.Add(3*time.Hour), 130, "")
	if notes := f.look(r); len(notes) != 0 {
		t.Fatalf("%+v", notes)
	}
}

// done is a run whose tasks are in, and whose end was told.
func (f *fixture) done(verification, review string) run {
	f.t.Helper()
	r := working("a1", task{"t1", "RUNNING", ""})
	r.branch = "main"
	f.look(r)
	r.tasks = []task{{"t1", "MERGED", ""}}
	r.verification, r.review = verification, review
	if notes := f.look(r); len(notes) != 1 {
		f.t.Fatalf("%+v", notes)
	}
	return r
}

// after has a command work on a run, and answers the notes once it ended with this exit code.
func (f *fixture) after(r run, command string, exit any, said string, end func(*run)) []Note {
	f.t.Helper()
	at := f.clock.now
	r.atWork, r.atWorkSince = command, at
	if notes := f.look(r); len(notes) != 0 {
		f.t.Fatalf("while %s works: %+v", command, notes)
	}
	r.atWork = ""
	if end != nil {
		end(&r)
	}
	more := launched(command, at, exit, said)
	if f.forge.more != nil {
		for name, value := range f.forge.more {
			if _, has := more[name]; !has {
				more[name] = value
			}
		}
	}
	f.forge.more = more
	return f.look(r)
}

func TestWhatTheUserHasDoneWithADoneRunIsTold(t *testing.T) {
	const goal = ": Remove the legacy XML exporter | catalog-service"
	landing := func(state string) map[string]any {
		return map[string]any{"integration": map[string]any{"integrations": []map[string]any{{"at": t0.Unix(), "state": state, "branch": "main"}}}}
	}
	stoppedAt := func(cause string, at time.Time) map[string]any { // the newest final review, which judged nothing
		return map[string]any{"final_review": map[string]any{"at": at.Unix(), "infra": map[string]any{"cause": cause, "harness": "claude", "needs_you": cause == "auth"}}}
	}
	merge := func(some, more map[string]any) map[string]any {
		maps.Copy(some, more)
		return some
	}
	for name, c := range map[string]struct {
		verification, review string // before
		command              string
		exit                 any
		said                 string
		end                  func(*run)
		more                 map[string]any
		want, kind, outcome  string // outcome: of the run.ended that comes with it
	}{
		"the checks pass": {command: "verify", exit: 0, end: func(r *run) { r.verification = "PASS" }, want: "green | The checks pass" + goal, kind: Verification},
		"pass again":      {verification: "PASS", command: "verify", exit: 0, want: "green | The checks pass" + goal, kind: Verification},
		"the checks fail": {command: "verify", exit: 5, end: func(r *run) { r.verification = "FAIL" }, want: "red | The checks fail" + goal, kind: Verification, outcome: stateFailed},
		"the checks pass now": {verification: "FAIL", command: "verify", exit: 0, end: func(r *run) { r.verification = "PASS" },
			want: "green | The checks pass" + goal, kind: Verification, outcome: stateFinished},
		"the checks could not start": {verification: "PASS", command: "verify", exit: 3, said: "forge: the run is at work", want: "red | The checks could not start" + goal + " · The run is at work", kind: Verification},
		"the checks were stopped":    {verification: "PASS", command: "verify", exit: 143, said: "one test", end: func(r *run) { r.verification = "" }, want: "hollow-amber | The checks were stopped" + goal, kind: Verification},
		"the review was stopped":     {command: "review", exit: 143, want: "hollow-amber | The final review was stopped" + goal, kind: Review},
		"taking it in was stopped":   {command: "integrate", exit: 143, more: landing("trying"), want: "hollow-amber | Not taken into main" + goal + " · it was stopped", kind: RunEnded},
		"the review passes":          {command: "review", exit: 0, end: func(r *run) { r.review = "PASS" }, want: "green | The final review passes" + goal, kind: Review},
		"the review asks for changes": {command: "review", exit: 5, end: func(r *run) { r.review = "FAIL" },
			more: map[string]any{"final_review": map[string]any{"findings": map[string]any{"confirmed": 1, "worst": ""}}},
			want: "red | The final review asks for changes" + goal + " · 1 finding", kind: Review, outcome: stateFailed},
		"nobody could review it": {command: "review", exit: 8, said: "forge: claude: not logged in", more: stoppedAt("auth", t0),
			want: "hollow-red | The final review did not take place" + goal + " · Claude is not signed in", kind: Review},
		"the review could not start": {command: "review", exit: 8, said: "forge: claude: usage limit reached", want: "red | The final review could not start" + goal + " · Claude: usage limit reached", kind: Review},
		"the review found small things": {command: "review", exit: 0, end: func(r *run) { r.review = "ACCEPTED" },
			more: map[string]any{"final_review": map[string]any{"findings": map[string]any{"confirmed": 1, "worst": "P3"}}},
			want: "green | The final review passes" + goal + " · 1 finding, a P3", kind: Review},
		"the review is unclear": {command: "review", exit: 5, end: func(r *run) { r.review = "UNKNOWN" }, want: "hollow-amber | The final review has no clear verdict" + goal, kind: Review, outcome: stateStopped},
		"files changed under the review": {command: "review", exit: 5, end: func(r *run) { r.review = "INVALIDATED" },
			want: "hollow-amber | The final review does not count" + goal + " · files changed while it read them", kind: Review, outcome: stateStopped},
		"taken in": {command: "integrate", exit: 0, end: func(r *run) { r.landed = "main" }, want: "green | Taken into main" + goal + " · 1 task", kind: RunEnded},
		"in on the server alone": {command: "integrate", exit: 6, more: landing("conflict"), end: func(r *run) { r.merged = "origin/main" },
			want: "red | Not taken into main" + goal + " · main and this run changed the same lines", kind: RunEnded},
		"the same lines": {command: "integrate", exit: 6, more: landing("conflict"), want: "red | Not taken into main" + goal + " · main and this run changed the same lines", kind: RunEnded},
		"git says no": {command: "integrate", exit: 6, more: map[string]any{"integration": map[string]any{
			"integrations": []map[string]any{{"at": t0.Unix(), "state": "refused", "branch": "main", "said": "gpg: signing failed: No secret key"}}}},
			want: "red | Not taken into main" + goal + " · git could not merge it: gpg: signing failed: No secret key", kind: RunEnded},
		"fail together": {command: "integrate", exit: 5, more: landing("checks"), want: "red | Not taken into main" + goal + " · the checks fail on both together", kind: RunEnded},
		"asks for changes first": {command: "integrate", exit: 5, more: landing("review"), end: func(r *run) { r.review = "FAIL" },
			want: "red | Not taken into main" + goal + " · the final review asks for changes", kind: RunEnded, outcome: stateFailed},
		"nobody can say first": {command: "integrate", exit: 5, more: landing("review"), end: func(r *run) { r.review = "UNKNOWN" },
			want: "hollow-amber | Not taken into main" + goal + " · the final review has no clear verdict", kind: RunEnded, outcome: stateStopped},
		"nobody could review it first": {command: "integrate", exit: 8, more: merge(landing("review"), stoppedAt("usage_limit", t0)),
			want: "hollow-amber | Not taken into main" + goal + " · the final review did not take place: Claude's usage limit is reached", kind: RunEnded},
		"its reviewer was not there": {command: "integrate", exit: 3, more: merge(landing("review"), stoppedAt("auth", t0.Add(-time.Hour))),
			want: "hollow-amber | Not taken into main" + goal + " · the final review did not take place", kind: RunEnded},
		"main moved on": {command: "integrate", exit: 3, more: landing("moved"), want: "hollow-amber | Not taken into main" + goal + " · main moved on while the checks ran", kind: RunEnded},
		"not even tried": {command: "integrate", exit: 3, said: "forge: commit or stash your changes first", more: map[string]any{"integration": map[string]any{
			"integrations": []map[string]any{{"at": t0.Unix() - 3600, "state": "conflict", "branch": "old"}}}},
			want: "red | Not taken into main" + goal + " · Commit or stash your changes first", kind: RunEnded},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			r := f.done(c.verification, c.review)
			f.forge.more = c.more
			f.events = nil
			notes := f.after(r, c.command, c.exit, c.said, c.end)
			if says(notes) != c.want || notes[0].Kind != c.kind {
				t.Fatalf("%+v", notes)
			}
			outcome := ""
			for _, e := range f.sentEvents() {
				if e.Name == EventRunEnded {
					outcome = e.Data["outcome"].(string)
				}
			}
			if outcome != c.outcome {
				t.Errorf("run.ended %q, not %q", outcome, c.outcome)
			}
		})
	}
}

func TestWhatAnAgentDoesWithADoneRunIsToldWhenItIsNews(t *testing.T) {
	f := newFixture(t)
	r := f.done("", "")
	// The app started its checks an hour ago; an agent has them run once more now.
	f.forge.more = launched("verify", t0.Add(-time.Hour), 3, "forge: no")
	byAgent := func(command string, end func(*run)) string {
		t.Helper()
		r.atWork, r.atWorkSince = command, f.clock.now
		if notes := f.look(r); len(notes) != 0 {
			t.Fatalf("%+v", notes)
		}
		r.atWork = ""
		end(&r)
		return says(f.look(r))
	}
	if got := byAgent("verify", func(r *run) { r.verification = "PASS" }); got != "" {
		t.Errorf("checks that pass, as was to be expected: %s", got)
	}
	if got := byAgent("verify", func(r *run) { r.verification = "FAIL" }); !strings.HasPrefix(got, "red | The checks fail: ") {
		t.Errorf("checks that fail: %q", got)
	}
	if got := byAgent("verify", func(r *run) {}); got != "" {
		t.Errorf("and fail again: %s", got)
	}
	if got := byAgent("verify", func(r *run) { r.verification = "PASS" }); !strings.HasPrefix(got, "green | The checks pass: ") {
		t.Errorf("and pass now: %q", got)
	}
	if got := byAgent("review", func(r *run) { r.review = "PASS" }); !strings.HasPrefix(got, "green | The final review passes: ") {
		t.Errorf("a review: %q", got)
	}
	if got := byAgent("integrate", func(r *run) {}); got != "" {
		t.Errorf("a try to take it in, which it sees to itself: %s", got)
	}
	if got := byAgent("integrate", func(r *run) { r.landed = "main" }); got != "green | Taken into main: Remove the legacy XML exporter | catalog-service · 1 task" {
		t.Errorf("taken in: %q", got)
	}
}

func TestTheExitCodeOfACommandComesAMomentAfterItsEnd(t *testing.T) {
	f := newFixture(t)
	r := f.done("", "")
	if notes := f.after(r, "verify", nil, "", func(r *run) { r.verification = "PASS" }); len(notes) != 0 || f.again != exitTakes {
		t.Fatalf("again after %s, %+v", f.again, notes)
	}
	f.forge.more = launched("verify", t0, 0, "")
	r.verification = "PASS"
	f.clock.now = t0.Add(time.Second)
	if notes := f.look(r); len(notes) != 1 || notes[0].Lamp != "green" {
		t.Fatalf("told as soon as it is there: %+v", notes)
	}
	// Something ended the next one: it leaves none.
	began := f.clock.now
	if notes := f.after(r, "review", nil, "", nil); len(notes) != 0 {
		t.Fatalf("%+v", notes)
	}
	f.clock.now = began.Add(time.Second)
	if notes := f.look(r); len(notes) != 0 || f.again != exitTakes-time.Second {
		t.Fatalf("again after %s, %+v", f.again, notes)
	}
	f.clock.now = began.Add(exitTakes)
	if got := says(f.look(r)); got != "red | The final review could not start: Remove the legacy XML exporter | catalog-service" {
		t.Fatal(got)
	}
	if notes := f.look(r); len(notes) != 0 || f.again != 0 {
		t.Fatalf("told once: %+v", notes)
	}
}

func TestTheSubtasksOfATaskAreItsRunsToTell(t *testing.T) {
	f := newFixture(t)
	r := working("a1", task{"t1", "PENDING", ""}, task{"t2", "PENDING", ""})
	r.ofTask, r.approval, r.updated = true, "waiting", t0
	if notes := f.look(r); len(notes) != 0 {
		t.Fatalf("its plan waits for nobody: %+v", notes)
	}
	r.approval, r.tasks = "", []task{{"t1", "RUNNING", ""}, {"t2", "RUNNING", ""}}
	f.look(r)
	r.tasks[0].status = "NEEDS_INPUT"
	if notes := f.look(r); len(notes) != 1 || notes[0].Kind != NeedsYou {
		t.Fatalf("a question is the user's all the same: %+v", notes)
	}
	r.tasks = []task{{"t1", "MERGED", ""}, {"t2", "FAIL", ""}}
	if notes := f.look(r); len(notes) != 0 {
		t.Fatalf("its end: %+v", notes)
	}
}

func TestThePartsOfASplitTaskAreToldLikeTasks(t *testing.T) {
	f := newFixture(t)
	runs := func(cart, code, tests string) run {
		r := working("a1", task{"cart", cart, "A cart"}, task{"prices", "MERGED", "Prices"})
		r.parts = []task{{"cart/code", code, "The cart's code"}, {"cart/tests", tests, "The cart's tests"}}
		return r
	}
	// Its first look at the parts of a run that it knew without them tells nothing.
	old := runs("MERGED", "MERGED", "MERGED")
	old.parts = nil
	f.look(old)
	if notes := f.look(runs("MERGED", "MERGED", "FAIL")); len(notes) != 0 {
		t.Fatalf("%+v", notes)
	}

	f = newFixture(t)
	f.settings["notifications.task-failed"] = true
	r := runs("RUNNING", "RUNNING", "RUNNING")
	r.atWork = "run"
	f.look(r)
	f.forge.tasks = []map[string]any{{"id": "cart", "decomposition": map[string]any{"tasks": []map[string]any{
		{"id": "code", "needs_input": "The implementer asked:\n\nCents or euros?"}, {"id": "tests", "stopped": map[string]any{"why": "empty"}}}}}}
	r = runs("RUNNING", "NEEDS_INPUT", "RUNNING")
	r.atWork = "run"
	notes := f.look(r)
	if says(notes) != "hollow-red | Cents or euros? | catalog-service · The cart's code" || notes[0].Kind != NeedsYou || notes[0].Task != "cart/code" || !notes[0].Waiting {
		t.Fatalf("%+v", notes)
	}
	if events := f.sentEvents(); events[len(events)-1].Name != EventNeedsYou || events[len(events)-1].Data["task"] != "cart/code" {
		t.Fatalf("%+v", events)
	}
	notes = f.look(runs("BLOCKED", "NEEDS_INPUT", "FAIL"))
	if says(notes) != "red | cart/tests failed | catalog-service · The cart's tests" || notes[0].Task != "cart/tests" {
		t.Fatalf("a run that waits has not ended: %+v", notes)
	}
	// Its answer is in, and with its next try the run ends.
	r = runs("RUNNING", "RUNNING", "FAIL")
	r.atWork = "run"
	if f.look(r); f.c.List().Notes[1].Waiting {
		t.Fatalf("%+v", f.c.List().Notes)
	}
	notes = f.look(runs("BLOCKED", "MERGED", "FAIL"))
	if says(notes) != "red | Failed: Remove the legacy XML exporter | catalog-service · cart/tests ended without changing anything" {
		t.Fatalf("%+v", notes)
	}
	// A question in a part of a task that is taken as it is waits no more.
	f.look(runs("BLOCKED", "NEEDS_INPUT", "FAIL"))
	if n := f.c.List().Notes[0]; n.Kind != NeedsYou || !n.Waiting {
		t.Fatalf("%+v", n)
	}
	f.look(runs("MERGED", "NEEDS_INPUT", "FAIL"))
	for _, n := range f.c.List().Notes {
		if n.Waiting {
			t.Errorf("%+v", n)
		}
	}
}

func TestWhatAPlannerSaysToASplitIsTold(t *testing.T) {
	asked := func(status, state string, more map[string]any) run {
		r := working("a1", task{"cart", status, "A cart"}, task{"prices", "MERGED", "Prices"})
		r.split = map[string]any{"task": "cart", "planner": "opus", "at": 1000, "state": state}
		if state == "working" {
			r.atWork = "split"
		}
		for name, value := range more {
			r.split[name] = value
		}
		return r
	}
	const whole = "hollow-red | The planner keeps cart in one piece | catalog-service · One change"
	for name, c := range map[string]struct {
		before string // the task's status, and again once the planner has answered
		after  run
		want   string
		waits  bool
	}{
		"it stays whole": {before: "FAIL", after: asked("FAIL", "whole", map[string]any{"text": "One change.", "ended": 1060}), want: whole},
		"it stays whole and waits for a decision": {before: "NEEDS_DECISION", after: asked("NEEDS_DECISION", "whole", map[string]any{"text": "One change."}),
			want: whole, waits: true},
		"the planner broke": {before: "FAIL", after: asked("FAIL", "failed", map[string]any{"text": "Claude stopped with an error."}),
			want: "hollow-red | cart was not split into parts | catalog-service · Claude stopped with an error"},
		"its run did not go on": {before: "FAIL", after: asked("BLOCKED", "split", map[string]any{"parts": 2, "text": "The run did not go on by itself.", "words": "Codex drives it"}),
			want: "hollow-red | cart is in 2 parts, but its run did not go on | catalog-service · Codex drives it"},
		"its run stays stopped":   {before: "FAIL", after: asked("BLOCKED", "split", map[string]any{"parts": 2})},
		"the planner was stopped": {before: "FAIL", after: asked("FAIL", "stopped", nil)},
	} {
		f := newFixture(t)
		f.settings["notifications.task-failed"] = true
		f.look(asked(c.before, "stopped", map[string]any{"at": 1}))
		had := len(f.c.List().Notes)
		if notes := f.look(asked("SPLITTING", "working", nil)); len(notes) != 0 {
			t.Errorf("%s: while the planner reads: %+v", name, notes)
		}
		notes := f.look(c.after)
		if says(notes) != c.want {
			t.Errorf("%s:\n got  %s\n want %s", name, says(notes), c.want)
		} else if len(notes) == 1 && (notes[0].Kind != NeedsYou || notes[0].Task != "cart" || notes[0].Waiting != c.waits) {
			t.Errorf("%s: %+v", name, notes[0])
		}
		for _, event := range f.sentEvents() {
			if event.Name == EventTaskFailed {
				t.Errorf("%s: it did not fail again", name)
			}
		}
		told := len(f.c.List().Notes)
		if f.look(c.after); f.open() != "" || len(f.look(c.after)) != 0 || len(f.c.List().Notes) != told || told != had+len(notes) {
			t.Errorf("%s: told once: %+v", name, f.c.List().Notes)
		}
	}
	// It came and went between two looks, or while the app was closed.
	f := newFixture(t)
	f.look(working("a1", task{"cart", "FAIL", "A cart"}, task{"prices", "MERGED", "Prices"}))
	if notes := f.look(asked("FAIL", "whole", map[string]any{"text": "One change.", "ended": float64(t0.Unix() - 60)})); says(notes) != whole || notes[0].At != t0.Add(-time.Minute).UnixMilli() {
		t.Errorf("%+v", notes)
	}
}

func TestATaskThatItsRunSplitsByItselfWaitsForNobody(t *testing.T) {
	f := newFixture(t)
	r := working("a1", task{"cart", "NEEDS_DECISION", "A cart"})
	r.atWork = "run"
	f.look(working("a1", task{"cart", "RUNNING", "A cart"}))
	if notes := f.look(r); len(notes) != 1 || !notes[0].Waiting {
		t.Fatalf("%+v", notes)
	}
	r.tasks[0].status = "SPLITTING"
	if f.look(r); f.c.List().Notes[0].Waiting {
		t.Fatalf("a planner sees to it: %+v", f.c.List().Notes)
	}
	r.tasks[0].status = "NEEDS_DECISION"
	if notes := f.look(r); len(notes) != 1 || !notes[0].Waiting {
		t.Fatalf("it kept the task whole: %+v", notes)
	}
}

// Its review wants a file of another task changed, which that one is still to do: forge reviews it again by itself then.
func TestATaskThatWaitsForTheWorkOfAnotherAsksNobody(t *testing.T) {
	f := newFixture(t)
	cart := func(status, prices string) run {
		return working("a1", task{"cart", status, "A cart"}, task{"prices", prices, "Prices"})
	}
	f.look(cart("RUNNING", "RUNNING"))
	if notes := f.look(cart("AWAITING", "RUNNING")); len(notes) != 0 {
		t.Fatalf("while prices is at work: %+v", notes)
	}
	if notes := f.look(cart("RUNNING", "MERGED")); len(notes) != 0 {
		t.Fatalf("once prices is in: %+v", notes)
	}
	f.look(cart("AWAITING", "RUNNING"))
	if notes := f.look(cart("NEEDS_DECISION", "MERGED")); len(notes) != 1 || notes[0].Kind != NeedsYou || !notes[0].Waiting {
		t.Fatalf("prices is in without it: %+v", notes)
	}
}

func TestATaskWhosePartsBrokeCountsOnce(t *testing.T) {
	run := summary{Tasks: []taskState{{ID: "cart", Status: "BLOCKED"}, {ID: "prices", Status: "FAIL"}, {ID: "docs", Status: "PENDING"}},
		Counts: map[string]int{"BLOCKED": 1, "FAIL": 1, "PENDING": 1}}
	parts := func(statuses ...string) string {
		run.Decomposition = &struct {
			Statuses []taskState `json:"statuses"`
		}{}
		for i, status := range statuses {
			run.Decomposition.Statuses = append(run.Decomposition.Statuses, taskState{ID: "cart/" + strconv.Itoa(i), Status: status})
		}
		return brokenIn(run, func() *detail { return nil })
	}
	if got := parts("FAIL", "MERGED"); got != "cart/0 and prices failed" && got != "prices and cart/0 failed" {
		t.Error(got)
	}
	if got := parts("FAIL", "ERROR"); got != "2 of 3 tasks failed" {
		t.Error(got)
	}
}

func TestAPlanningThatCameToNothingIsTold(t *testing.T) {
	f := newFixture(t)
	f.c.NoPlan(Planning{Key: "p1", Goal: "Orders from a cart\n\nwith coupons", Repo: "/src/shop", Why: "Claude's usage limit is reached.", At: t0.Add(-time.Minute)})
	notes := f.c.List().Notes
	if says(notes) != "red | No plan: Orders from a cart | shop · Claude's usage limit is reached" || notes[0].Kind != PlanReady || notes[0].Run != "p1" || notes[0].Waiting {
		t.Fatalf("%+v", notes)
	}
	if fresh := f.lastFresh(); len(fresh) != 1 {
		t.Fatalf("%v", fresh)
	}
	f.c.PlanGone("p2")
	if len(f.c.List().Notes) != 1 {
		t.Fatal("the note of another plan went")
	}
	f.c.PlanGone("p1")
	if len(f.c.List().Notes) != 0 {
		t.Fatal("a plan that is thrown away leaves its note")
	}
}

func TestTheRunEventsHaveEachThingAsItHappens(t *testing.T) {
	f := newFixture(t)
	f.settings["notifications.task-failed"] = true
	plan := run{key: "a1", goal: "Paginate the product search", repo: "/src/catalog", approval: "waiting", updated: t0.Add(-time.Minute),
		tasks: []task{{"t1", "PENDING", ""}, {"t2", "PENDING", ""}, {"t3", "PENDING", ""}}}
	f.look(plan)
	for _, step := range []run{
		{tasks: []task{{"t1", "RUNNING", ""}, {"t2", "PENDING", ""}, {"t3", "PENDING", ""}}},
		{tasks: []task{{"t1", "NEEDS_INPUT", ""}, {"t2", "RUNNING", ""}, {"t3", "PENDING", ""}}},
		{tasks: []task{{"t1", "RUNNING", ""}, {"t2", "FAIL", ""}, {"t3", "EXTERNAL", ""}}},
		{tasks: []task{{"t1", "MERGED", ""}, {"t2", "MERGED", ""}, {"t3", "MERGED", ""}}},
		{tasks: []task{{"t1", "MERGED", ""}, {"t2", "MERGED", ""}, {"t3", "MERGED", ""}}, verification: "FAIL"},
		{tasks: []task{{"t1", "MERGED", ""}, {"t2", "MERGED", ""}, {"t3", "MERGED", ""}}, verification: "FAIL", review: "ACCEPTED"},
	} {
		step.key, step.goal, step.repo, step.branch, step.atWork = plan.key, plan.goal, plan.repo, "main", "run"
		f.look(step)
		if step.review != "" {
			step.atWork = ""
			f.look(step)
		}
	}
	var told, stream []string
	for _, n := range f.c.List().Notes {
		told = append(told, strings.TrimSpace(n.Kind+" "+n.Task))
	}
	slices.Sort(told)
	if want := "needs-you t1|needs-you t3|plan-ready|task-failed t2|verification"; strings.Join(told, "|") != want {
		t.Fatalf("the bell has its end once: %v", told)
	}
	for i, e := range f.sentEvents() {
		if e.Seq != int64(i+1) || e.Data["run"] != "a1" || e.Data["project"] != "/src/catalog" {
			t.Fatalf("numbered one by one, each with its run and its project: %+v", e)
		}
		words := []string{e.Name}
		for _, name := range []string{"task", "before", "status", "which", "verdict", "outcome", "branch", "base", "goal"} {
			if value, has := e.Data[name].(string); has {
				words = append(words, value)
			}
		}
		stream = append(stream, strings.Join(words, " "))
	}
	want := []string{
		"plan.ready Paginate the product search",
		"task.status t1 PENDING RUNNING",
		"task.status t1 RUNNING NEEDS_INPUT",
		"task.needs_you t1 question",
		"task.status t2 PENDING RUNNING",
		"task.status t1 NEEDS_INPUT RUNNING",
		"task.status t2 RUNNING FAIL",
		"task.failed t2 FAIL",
		"task.status t3 PENDING EXTERNAL",
		"task.needs_you t3 person",
		"task.status t1 RUNNING MERGED",
		"task.status t2 FAIL MERGED",
		"task.status t3 EXTERNAL MERGED",
		"run.verification Paginate the product search",
		"run.review PASS",
		"run.ended failed forge/r-a1-integration main Paginate the product search",
	}
	if strings.Join(stream, "\n") != strings.Join(want, "\n") {
		t.Fatalf("the stream:\n%s", strings.Join(stream, "\n"))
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
