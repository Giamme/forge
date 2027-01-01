package notify

// This file follows forge's runs from one run list to the next, and tells what changed. A run has one note for its end,
// which comes once nothing works on it any more: how its checks and its final review went is part of it. What is done
// with a run after that (its checks once more, a review, the way into the user's branch) has a note of its own.

import (
	"context"
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"
)

// Runs hands the center the newest run list (GET /api/runs's answer); Run looks at it. It never waits,
// so the poller can call it as it reads.
func (c *Center) Runs(body []byte) {
	c.mu.Lock()
	c.pending = body
	c.mu.Unlock()
	select {
	case c.wake <- struct{}{}:
	default:
	}
}

// Run looks at each run list Runs hands it until ctx is done. A list that comes while one is looked
// at waits; one that comes after it replaces it. A list that left something open is looked at once more, though no
// newer one came.
func (c *Center) Run(ctx context.Context) {
	var last []byte
	var again <-chan time.Time
	for {
		select {
		case <-ctx.Done():
			c.mu.Lock()
			if c.down != nil {
				c.down.Stop()
			}
			c.mu.Unlock()
			return
		case <-c.wake:
			c.mu.Lock()
			body := c.pending
			c.pending = nil
			c.mu.Unlock()
			if body == nil {
				continue
			}
			last = body
		case <-again:
		}
		again = nil
		if wait := c.look(ctx, last); wait > 0 {
			again = time.After(wait)
		}
	}
}

// summary is what the center reads of a run list's run (forge-ui's RunSummary).
type summary struct {
	Key          string         `json:"key"`
	Kind         string         `json:"kind"`
	RunID        string         `json:"run_id"`
	Repo         string         `json:"repo"`
	RepoRoot     string         `json:"repo_root"`
	RepoBranch   string         `json:"repo_branch"`
	Goal         string         `json:"goal"`
	Updated      *float64       `json:"updated"` // epoch seconds
	Created      *float64       `json:"created"`
	TaskCount    int            `json:"task_count"`
	Counts       map[string]int `json:"counts"`
	Verification string         `json:"verification_status"`
	FinalReview  string         `json:"final_review"`
	Outdated     bool           `json:"final_review_outdated"` // the run did more since that review
	Approval     string         `json:"approval"`
	// AtWork is the forge command that works on the run now.
	AtWork *struct {
		Command string  `json:"command"`
		At      float64 `json:"at"` // epoch seconds
	} `json:"at_work"`
	// Landed is the branch that has all of its work. Remote says that it is a server's, as origin/main, and that the user's
	// own does not have it yet.
	Landed *landed `json:"landed"`
	// Repos are those of a run that works in several, the first of which is Repo.
	Repos      []repository      `json:"repos"`
	FollowedBy []json.RawMessage `json:"followed_by"` // the runs that go on from it
	Parent     *struct{}         `json:"parent"`      // the task whose subtasks this plan has
	Tasks      []taskState       `json:"task_statuses"`
	Split      *split            `json:"split"`
	// Decomposition has the parts of the tasks that were split, through every level, each after what it is a part of.
	Decomposition *struct {
		Statuses []taskState `json:"statuses"`
	} `json:"decomposition"`
}

type landed struct {
	Branch string `json:"branch"`
	Remote bool   `json:"remote"`
}

type repository struct {
	Name    string  `json:"name"`
	Path    string  `json:"path"`
	Root    string  `json:"root"`   // its project's folder
	Branch  string  `json:"branch"` // the one that the run started from
	Changed bool    `json:"changed"`
	Landed  *landed `json:"landed"`
}

type taskState struct {
	ID     string `json:"id"` // a part's is its path in the run: cart/cart-code
	Status string `json:"status"`
	Title  string `json:"title"`
	Repo   string `json:"repo"` // where it works, by its name, in a run of several repositories
}

// split is the last time that a planner was asked to split a task of the run, by forge run split.
type split struct {
	Task  string  `json:"task"`  // a part's is its path
	At    float64 `json:"at"`    // epoch seconds
	State string  `json:"state"` // working, split, whole, failed, refused or stopped
	Ended float64 `json:"ended"` // epoch seconds
	Parts int     `json:"parts"` // of split: how many
	Text  string  `json:"text"`  // why: of split, why the run did not go on
	Words string  `json:"words"` // what forge said to it
}

// splitting is what a task's status reads while a planner is asked to split it. forge has no such status of its own:
// nobody has to decide about the task until the planner has answered.
const splitting = "SPLITTING"

// branch is the one the run's work lands on, which only a plan's run has. The pieces say the same of a run
// (web/src/lib/extension-pieces.ts).
func (s summary) branch() string {
	if s.Kind != "plan" || s.RunID == "" {
		return ""
	}
	return "forge/" + s.RunID + "-integration"
}

func (s summary) count(words ...string) int {
	n := 0
	for _, w := range words {
		n += s.Counts[w]
	}
	return n
}

// in is the one of its several repositories that a task works in, or a part of one, which works where its task does; nil in
// a run that has one alone.
func (s summary) in(task string) *repository {
	top, _, _ := strings.Cut(task, "/")
	for _, own := range s.Tasks {
		if own.ID != top {
			continue
		}
		for i := range s.Repos {
			if s.Repos[i].Name == own.Repo {
				return &s.Repos[i]
			}
		}
	}
	return nil
}

// projectOf is the project that a task works in, by its folder, and without a task that of the run: of several the first.
func (s summary) projectOf(task string) string {
	if repo := s.in(task); repo != nil {
		return firstNonEmpty(repo.Root, repo.Path)
	}
	return s.RepoRoot
}

// total is how many tasks it has.
func (s summary) total() int {
	total := 0
	for _, n := range s.Counts {
		total += n
	}
	return max(total, s.TaskCount)
}

func (s summary) done() int { return s.count("MERGED", "PASS", "NOCHANGES") }

// parts are the parts of its tasks that were split. Those of a task that is in are none any more: what became of them
// is over.
func (s summary) parts() []taskState {
	if s.Decomposition == nil {
		return nil
	}
	in := map[string]bool{}
	for _, task := range s.Tasks {
		in[task.ID] = doneStatus[task.Status]
	}
	var out []taskState
	for _, part := range s.Decomposition.Statuses {
		whole := part.ID[:max(0, strings.LastIndexByte(part.ID, '/'))]
		if !in[whole] {
			out = append(out, part)
		}
		in[part.ID] = in[whole] || doneStatus[part.Status]
	}
	return out
}

// has says whether one of its tasks, or a part of one, stands like that.
func (s summary) has(statuses map[string]bool) bool {
	for status := range statuses {
		if s.Counts[status] > 0 {
			return true
		}
	}
	return slices.ContainsFunc(s.parts(), func(part taskState) bool { return statuses[part.Status] })
}

// What a final review means for the run.
const (
	reviewPassed  = "PASS"
	reviewChanges = "FAIL"
	reviewUnclear = "UNCLEAR" // it has no clear verdict, or does not count: it says nothing of the work, good or bad
)

// judgedBy is what a verdict of forge's means, "" for none. ACCEPTED is its word for a review that asked for changes and
// held nothing back: all that it confirmed is less severe than what the run holds work back for.
func judgedBy(verdict string) string {
	switch strings.ToUpper(verdict) {
	case "":
		return ""
	case "PASS", "ACCEPTED":
		return reviewPassed
	case "FAIL":
		return reviewChanges
	}
	return reviewUnclear
}

// judged is what the final review of this very work means, "" where it has none: the run may have done more since. The
// page has the same (web/src/lib/status.ts).
func (s summary) judged() string {
	if s.Outdated {
		return ""
	}
	return judgedBy(s.FinalReview)
}

// waits: its plan waits for the user's yes. One that has the subtasks of a task waits for nobody.
func (s summary) waits() bool { return s.Approval == "waiting" && s.Parent == nil }

// detail is what the center reads of a run's detail (GET /api/runs/<key>).
type detail struct {
	Scheduler *struct {
		Live bool `json:"live"`
	} `json:"scheduler"`
	Launch       *launch `json:"launch"`
	Verification *struct {
		Failing []struct {
			Known bool `json:"known"` // it failed before the run too
		} `json:"failing"`
	} `json:"verification"`
	FinalReview *struct { // the newest one
		At       float64   `json:"at"`
		Findings *findings `json:"findings"`
		Infra    *stop     `json:"infra"` // what stopped its reviewer, which judged nothing then
	} `json:"final_review"`
	Integration *struct {
		Tries []landing `json:"integrations"` // the last one first
	} `json:"integration"`
	Groups []group      `json:"groups"`
	Tasks  []taskDetail `json:"tasks"`
}

// findings are how many a review confirmed.
type findings struct {
	Confirmed int    `json:"confirmed"`
	Worst     string `json:"worst"` // P0 to P3
}

// group is some of a plan's tasks, which one review reads together where review is "group".
type group struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Review   string `json:"review"`
	Status   string `json:"status"` // of that review
	Decision string `json:"decision"`
	Merged   bool   `json:"merged"`
}

// launch is the last command that was started on its own for a run, as the app starts them.
type launch struct {
	Command string  `json:"command"`
	At      float64 `json:"at"`   // epoch seconds
	Exit    *int    `json:"exit"` // nil while it works, and when something ended it
	Said    string  `json:"said"` // the end of its log, when it failed
}

// landing is a try to take a run into the user's branch. In several repositories it goes into all of them or into none:
// Repos are those it was to go into, and Repo the one that stood in the way.
type landing struct {
	At     float64 `json:"at"`
	State  string  `json:"state"` // conflict, refused, checks, review, moved or merged
	Branch string  `json:"branch"`
	Said   string  `json:"said"` // git's reason, of one it refused
	Repo   string  `json:"repo"`
	Repos  []struct {
		Name   string `json:"name"`
		Branch string `json:"branch"`
	} `json:"repos"`
}

type taskDetail struct {
	ID         string    `json:"id"`
	NeedsInput string    `json:"needs_input"`
	Decision   *decision `json:"decision"`
	Tries      int       `json:"attempts_total"`
	Cap        *int      `json:"attempt_cap"`
	Infra      *stop     `json:"infra"`
	Findings   *findings `json:"findings"`   // of its last review
	Steps      []step    `json:"executions"` // the first one first
	Stopped    *struct {
		Why   string   `json:"why"`   // conflict, empty, same or error
		Files []string `json:"files"` // of a conflict: none when git did not merge it for another reason
		Said  string   `json:"said"`  // that reason
		Asks  string   `json:"asks"`  // what its model asked, that changed nothing
	} `json:"stopped"`
	Decomposition *struct {
		Tasks []taskDetail `json:"tasks"` // its parts, each with its id among them
	} `json:"decomposition"`
}

type decision struct {
	Reasons []string          `json:"reasons"`
	Outside []json.RawMessage `json:"outside"` // the files its review wants changed that are not its own
}

// stop is what stopped a task, or the final review, at its provider.
type stop struct {
	Cause    string `json:"cause"`
	Harness  string `json:"harness"`
	Model    string `json:"model"`
	NeedsYou bool   `json:"needs_you"`
}

func (s stop) lamp() string {
	if s.NeedsYou {
		return "hollow-red"
	}
	return "hollow-amber"
}

// said is what stopped it, for a note's second line.
func (s stop) said() string { return strings.TrimSuffix(stopText(s), ".") }

// all are its tasks, each followed by the parts of one that was split, which have their paths for ids.
func (d *detail) all() []taskDetail {
	var out []taskDetail
	var add func(of string, tasks []taskDetail)
	add = func(of string, tasks []taskDetail) {
		for _, task := range tasks {
			task.ID = of + task.ID
			out = append(out, task)
			if task.Decomposition != nil {
				add(task.ID+"/", task.Decomposition.Tasks)
			}
		}
	}
	if d != nil {
		add("", d.Tasks)
	}
	return out
}

func (d *detail) task(id string) taskDetail {
	all := d.all()
	if i := slices.IndexFunc(all, func(t taskDetail) bool { return t.ID == id }); i >= 0 {
		return all[i]
	}
	return taskDetail{ID: id}
}

// started is the command that was started on its own and did this work, as the app starts one; nil when somebody did it
// in a terminal.
func (d *detail) started(w *work) *launch {
	if d == nil || d.Launch == nil || w == nil {
		return nil
	}
	command := d.Launch.Command
	if command == "resume" {
		command = "run"
	}
	if command != w.Command || w.At > 0 && d.Launch.At < w.At-launchTakes {
		return nil // or it is an earlier one
	}
	return d.Launch
}

const launchTakes = 60 // seconds, at most, from the start of a command until it says that it works

// cut: it was told to end while it was at work, by forge control stop --now or Ctrl C.
func (l *launch) cut() bool {
	return l.Exit != nil && (*l.Exit == 130 || *l.Exit == 137 || *l.Exit == 143)
}

// lastTry is how the last try to take the run in ended, unless that was before the command l.
func (d *detail) lastTry(l *launch) landing {
	if d == nil || d.Integration == nil || len(d.Integration.Tries) == 0 {
		return landing{}
	}
	try := d.Integration.Tries[0]
	if l != nil && try.At < l.At-1 {
		return landing{}
	}
	return try
}

// unreviewed is what stopped the model that was to review the whole run for the command l; nil when it had its say.
func (d *detail) unreviewed(l *launch) *stop {
	if d == nil || l == nil || d.FinalReview == nil || d.FinalReview.At < l.At-1 {
		return nil
	}
	return d.FinalReview.Infra
}

// refused: the command could not even begin its work, or something ended it. It answers with 5 when what it came to is
// bad and with 6 when two branches changed the same lines, and a run with 8 when a provider stopped it, and with 130 when a
// person did.
func (l *launch) refused() bool {
	if l.Exit == nil {
		return true
	}
	switch *l.Exit {
	case 0, 5, 6:
		return false
	case 8, 130:
		return l.Command != "run" && l.Command != "resume"
	}
	return true
}

func (c *Center) detail(ctx context.Context, key string) *detail {
	if c.opts.Fetch == nil {
		return nil
	}
	body, err := c.opts.Fetch(ctx, "/api/runs/"+key)
	if err != nil {
		return nil
	}
	var d detail
	if json.Unmarshal(body, &d) != nil {
		return nil
	}
	return &d
}

// runTime is when a run last changed, as forge's files say; now when they say nothing usable.
func runTime(run summary, now time.Time) time.Time {
	for _, t := range []*float64{run.Updated, run.Created} {
		if t != nil && *t > 0 {
			at := time.UnixMilli(int64(*t * 1000))
			if at.After(now) {
				return now
			}
			return at
		}
	}
	return now
}

// ---- how a run stands

// The states of a run, as the page's lamps have them.
const (
	stateRunning  = "running"
	stateNeedsYou = "needs-you"
	statePlanned  = "planned"
	stateFinished = "finished"
	stateFailed   = "failed"
	stateStopped  = "stopped"
)

var (
	waitingStatus = set("NEEDS_INPUT", "NEEDS_DECISION", "EXTERNAL")
	// brokenStatus: what a task stops on by itself. One that is blocked only waits on such a task, and one that was cut
	// off did not fail.
	brokenStatus = set("FAIL", "ERROR", "CONFLICT", "TIMEOUT")
	doneStatus   = set("MERGED", "PASS", "NOCHANGES")
	ends         = set(stateFinished, stateFailed, stateStopped)
)

func set(words ...string) map[string]bool {
	out := map[string]bool{}
	for _, w := range words {
		out[w] = true
	}
	return out
}

// stateOf is a run's state, as the page's runState (web/src/lib/status.ts) has it: testdata/words.json holds both to it.
func stateOf(s summary) string {
	total, done := s.total(), s.done()
	switch {
	case s.count("RUNNING") > 0 || s.Verification == "RUNNING" || s.AtWork != nil:
		return stateRunning
	case s.has(waitingStatus):
		return stateNeedsYou
	case total == 0:
		return statePlanned
	case s.count("PENDING") == total:
		switch s.Approval {
		case "waiting":
			return statePlanned
		case "failed":
			return stateFailed
		}
		return stateStopped // it ended before its first task
	case s.has(brokenStatus):
		return stateFailed
	case done == total:
		switch review := s.judged(); {
		case s.Landed != nil || len(s.FollowedBy) > 0:
			return stateFinished
		case s.Verification == "FAIL" || review == reviewChanges:
			return stateFailed
		case review == reviewUnclear:
			return stateStopped
		}
		return stateFinished
	}
	return stateStopped
}

// runMemo is what the center last saw of a run.
type runMemo struct {
	State        string            `json:"state"`
	Tasks        map[string]string `json:"tasks,omitempty"` // task → status, and those of the parts of one that was split
	Verification string            `json:"verification,omitempty"`
	Review       string            `json:"review,omitempty"`
	Approval     string            `json:"approval,omitempty"`
	Work         *work             `json:"work,omitempty"` // what works on it now
	// Split is when the last split of a task was asked for that is over, and told.
	Split float64 `json:"split,omitempty"`
	// Told is how it ended, as it was told. It is empty again once a task of it moves on.
	Told string `json:"told,omitempty"`
	Seen int64  `json:"seen"` // the day it was last listed, days since 1970
}

// work is a command of forge that works on a run. With a task at work it is "run", whichever command that is.
type work struct {
	Command string  `json:"command"`
	At      float64 `json:"at,omitempty"` // epoch seconds
	// What the run's checks and its final review said before it.
	Checks string `json:"checks,omitempty"`
	Review string `json:"review,omitempty"`
}

// told is how the run ended, as far as the user knows. One seen for the first time once it was over, and one that an
// earlier app told of, has nothing left to tell.
func (m runMemo) told() string {
	if m.Told == "" && ends[m.State] {
		return m.State
	}
	return m.Told
}

// atWork is what worked on the run at that look; nil when nothing did.
func (m runMemo) atWork() *work {
	if m.State != stateRunning {
		return nil
	}
	if m.Work == nil { // an earlier app wrote it
		return &work{Command: "run", Checks: m.Verification, Review: m.Review}
	}
	return m.Work
}

// workOn is what works on a run now.
func workOn(run summary, before runMemo) *work {
	was := before.atWork()
	now := work{Command: "run", Checks: before.Verification, Review: before.Review}
	if was != nil {
		now = *was
	}
	if run.AtWork == nil || run.AtWork.Command == "" {
		return &now
	}
	command := run.AtWork.Command
	if run.count("RUNNING") > 0 || was != nil && was.Command == "run" && !endsRun[command] {
		command = "run"
	}
	if was == nil || was.Command != command {
		now.Command, now.At = command, run.AtWork.At
	}
	return &now
}

// endsRun: the commands for a run whose tasks are in.
var endsRun = set("verify", "review", "integrate")

// ---- one look

// look compares a run list with what the center saw before, and tells what changed. It answers after how long the list
// has to be looked at again though nothing of it changes; 0 when it has not.
func (c *Center) look(ctx context.Context, body []byte) time.Duration {
	var list struct {
		Runs []summary `json:"runs"`
	}
	if json.Unmarshal(body, &list) != nil {
		return 0
	}
	now := c.opts.Now()
	today := now.Unix() / 86400
	var all news
	memos := map[string]runMemo{}
	c.mu.Lock()
	for key, memo := range c.state.Runs {
		memos[key] = memo
	}
	c.mu.Unlock()

	dirty := false
	listed := map[string]bool{}
	for _, run := range list.Runs {
		if run.Key == "" {
			continue
		}
		listed[run.Key] = true
		before, known := memos[run.Key]
		after := runMemo{State: stateOf(run), Tasks: map[string]string{}, Verification: run.Verification,
			Review: run.FinalReview, Approval: run.Approval, Seen: today}
		for _, task := range slices.Concat(run.Tasks, run.parts()) {
			after.Tasks[task.ID] = task.Status
		}
		if after.Split = before.Split; run.Split != nil && run.Split.State != "working" {
			after.Split = run.Split.At
		}
		switch {
		case known:
			all.add(c.follow(ctx, run, before, &after, now))
		case run.waits() && now.Sub(runTime(run, now)) <= NewPlan:
			// A run seen for the first time is only where its story starts, unless it is a new plan.
			all.add(news{notes: []Note{planNote(run, now)}, events: []Event{planEvent(run, now)}})
		}
		if !reflect.DeepEqual(before, after) {
			memos[run.Key] = after
			dirty = true
		}
	}
	for key, memo := range memos {
		if !listed[key] && memo.Approval == "waiting" {
			all.gone = append(all.gone, key) // it waited for a yes, and somebody threw it away
		}
		if today-memo.Seen > int64(Forget/(24*time.Hour)) {
			delete(memos, key)
			dirty = true
		}
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	c.state.Runs = memos
	if c.settle(all) {
		dirty = true
	}
	if len(all.notes) == 0 && len(all.events) == 0 && !dirty {
		return all.again
	}
	events := c.record(all.events)
	fresh := c.add(all.notes)
	c.changed(fresh)
	if len(events) > 0 {
		last := c.state.EventSeq
		c.opts.PublishEvents(Events{Events: []Event{}, Last: last}, Events{Events: events, Last: last})
	}
	return all.again
}

// news is what changed in the runs since the look before.
type news struct {
	notes    []Note
	events   []Event
	answered [][2]string // run, task: one that waited for the user, and went on
	approved []string    // the plans that waited for a yes, and got it
	gone     []string    // the plans that were thrown away
	again    time.Duration
}

func (n *news) add(more news) {
	n.notes = append(n.notes, more.notes...)
	n.events = append(n.events, more.events...)
	n.answered = append(n.answered, more.answered...)
	n.approved = append(n.approved, more.approved...)
	if n.again == 0 || more.again > 0 && more.again < n.again {
		n.again = more.again
	}
}

// settle brings the notes there are up to date with what the user did since: what they answered or approved has nothing
// left to say, and a plan they threw away leaves none. It answers whether it changed one. Called with mu held.
func (c *Center) settle(all news) bool {
	touched := false
	for i := range c.state.Notes {
		n := &c.state.Notes[i]
		switch {
		case n.Kind == NeedsYou && n.Waiting && slices.Contains(all.answered, [2]string{n.Run, n.Task}):
			n.Waiting, n.Read = false, true
			touched = true
		case n.Kind == PlanReady && (n.Waiting || !n.Read) && slices.Contains(all.approved, n.Run):
			n.Waiting, n.Read = false, true
			touched = true
		}
	}
	return c.drop(func(n Note) bool { return n.Kind == PlanReady && slices.Contains(all.gone, n.Run) }) || touched
}

// drop forgets notes, and answers whether there were any. Called with mu held.
func (c *Center) drop(which func(Note) bool) bool {
	had := len(c.state.Notes)
	c.state.Notes = slices.DeleteFunc(c.state.Notes, which)
	return len(c.state.Notes) != had
}

// follow tells what changed in a run the center knew.
func (c *Center) follow(ctx context.Context, run summary, before runMemo, after *runMemo, now time.Time) news {
	var out news
	at := runTime(run, now).UnixMilli()
	happened := func(name string, data map[string]any) {
		data["run"] = run.Key
		task, _ := data["task"].(string)
		if project := run.projectOf(task); project != "" {
			data["project"] = project
		}
		out.events = append(out.events, Event{Name: name, At: at, Data: data})
	}
	read := sync.OnceValue(func() *detail { return c.detail(ctx, run.Key) }) // once at most, and only when a note needs it

	after.Told = before.told()
	for id, was := range before.Tasks {
		if _, listed := after.Tasks[id]; !listed && waitingStatus[was] {
			out.answered = append(out.answered, [2]string{run.Key, id}) // the task it is a part of is in without it
		}
	}
	if after.Split != before.Split {
		if note := splitNote(run, at); note != nil {
			out.notes = append(out.notes, *note)
		}
	}
	for _, task := range slices.Concat(run.Tasks, run.parts()) {
		was, knew := before.Tasks[task.ID]
		if was == task.Status {
			continue
		}
		if !knew && strings.Contains(task.ID, "/") {
			continue // its run goes on with the task that was split, if it does
		}
		after.Told = ""
		if !knew {
			continue
		}
		if waitingStatus[was] && !waitingStatus[task.Status] {
			out.answered = append(out.answered, [2]string{run.Key, task.ID})
		}
		happened(EventTaskStatus, map[string]any{"task": task.ID, "status": task.Status, "before": was})
		switch {
		case waitingStatus[task.Status]:
			if was != splitting || run.Split == nil || run.Split.Task != task.ID { // else it waited before, and the split has its own note
				var d *detail
				if task.Status != "EXTERNAL" && c.On(NeedsYou) {
					d = read() // the question's words, for the note alone
				}
				out.notes = append(out.notes, needsNote(run, task, d, at))
			}
			happened(EventNeedsYou, map[string]any{"task": task.ID, "which": needsWhich[task.Status]})
		case was == splitting: // it did not fail again
		case brokenStatus[task.Status]:
			if run.Kind != "solo" { // whose end says it
				out.notes = append(out.notes, Note{Kind: TaskFailed, Title: task.ID + " " + broke[task.Status].one,
					Meta: join(repoOf(run, task.ID), firstNonEmpty(task.Title, goalOf(run))), Lamp: "red", At: at, Run: run.Key, Task: task.ID})
			}
			happened(EventTaskFailed, map[string]any{"task": task.ID, "status": task.Status})
		}
	}
	if run.Verification == "FAIL" && before.Verification != "FAIL" {
		happened(EventVerification, map[string]any{"goal": goalOf(run)})
	}
	if review := judgedBy(run.FinalReview); (review == reviewPassed || review == reviewChanges) && before.Review != run.FinalReview {
		happened(EventReview, map[string]any{"verdict": review})
	}
	if run.waits() && before.Approval != "waiting" {
		out.notes = append(out.notes, planNote(run, now))
		plan := planEvent(run, now)
		happened(plan.Name, plan.Data)
	}
	if run.Approval == "" && before.Approval == "waiting" {
		out.approved = append(out.approved, run.Key)
	}

	if after.State == stateRunning {
		after.Work = workOn(run, before)
		c.forgetCheck(run.Key)
		return out
	}
	done, due := before.atWork(), isDue(run, before, *after)
	if done == nil && due && before.State == statePlanned { // it was too quick to be seen at work
		done = &work{Command: "run", Checks: before.Verification, Review: before.Review}
	}
	if done != nil {
		if out.again = c.wait(run.Key, done, read, now); out.again > 0 {
			after.State, after.Work = before.State, before.Work // as far as anyone can tell
			return out
		}
	}
	said := done
	if said == nil {
		said = &work{Checks: before.Verification, Review: before.Review}
	}
	note := c.outcome(run, after.State, said, due, read, at)
	judged := run.Verification != said.Checks || run.FinalReview != said.Review
	if due || judged && ends[after.State] && after.State != after.Told {
		happened(EventRunEnded, endData(run, after.State))
	}
	if ends[after.State] {
		after.Told = after.State
	}
	if note != nil && run.Parent == nil { // the subtasks of a task are its own run's to tell
		out.notes = append(out.notes, *note)
	}
	return out
}

// isDue says whether the end of a run is still to be told, now that nothing works on it.
func isDue(run summary, before, after runMemo) bool {
	if after.Told != "" || !ends[after.State] || run.Approval != "" {
		return false
	}
	// What a person does to one task (another try, its answer, its work as it is) leaves a run that stands still, which is
	// their own doing. The end of a run that ran is told, and that its work is done, however it came to that.
	was := before.atWork()
	return before.State == statePlanned || was != nil && was.Command == "run" || run.done() == run.total()
}

// outcome is the note of what the work on a run came to, now that nothing works on it; nil when there is nothing to tell.
// due says that the end of the run itself was not told yet.
func (c *Center) outcome(run summary, state string, done *work, due bool, read func() *detail, at int64) *Note {
	var own *launch
	if done.Command != "" {
		own = read().started(done)
	}
	if done.Command == "integrate" {
		if note := landNote(run, own, read(), at); note != nil {
			return note
		}
	}
	if due {
		return c.endNote(run, state, own, read, at)
	}
	// What the app started tells how it went, whatever that is: somebody waits for it.
	if own != nil {
		switch {
		case done.Command == "verify":
			return checksNote(run, own, read(), at)
		case done.Command == "review":
			return reviewNote(run, own, read(), at)
		case own.refused():
			return refusalNote(run, own, at)
		case ends[state] && *own.Exit != 0 && *own.Exit != 130: // it came to the same end again
			return c.endNote(run, state, own, read, at)
		}
	}
	// Else, as for what an agent did, or what was too quick to be seen at work, it is told when it says something new.
	if run.Verification != done.Checks && (run.Verification == "FAIL" || done.Checks == "FAIL") {
		return checksNote(run, nil, read(), at)
	}
	if run.FinalReview != done.Review {
		return reviewNote(run, nil, read(), at)
	}
	return nil
}

// check is when forge was last asked whether the work on a run is over, and whether only the exit code of its command was
// missing then.
type check struct {
	at     time.Time
	noExit bool
}

// exitTakes: how long after its end a command may take to leave its exit code. One that something ended leaves none.
const exitTakes = 3 * time.Second

// wait is how long to wait until the work on a run is taken as over, now that forge's list has none; 0 when it is. A run
// may only be between two tasks, while its scheduler still runs. forge is asked at most once every Recheck.
func (c *Center) wait(key string, done *work, read func() *detail, now time.Time) time.Duration {
	c.mu.Lock()
	last, asked := c.checked[key]
	c.mu.Unlock()
	if left := Recheck - now.Sub(last.at); asked && !last.noExit && left > 0 {
		return left
	}
	next, wait := check{at: now}, Recheck
	if d := read(); d != nil && (d.Scheduler == nil || !d.Scheduler.Live) {
		wait = 0
		if own := d.started(done); own != nil && own.Exit == nil {
			if next.noExit = true; last.noExit {
				next.at = last.at
			}
			wait = max(0, exitTakes-now.Sub(next.at))
		}
	}
	if wait == 0 {
		c.forgetCheck(key)
		return 0
	}
	c.mu.Lock()
	c.checked[key] = next
	c.mu.Unlock()
	return wait
}

func (c *Center) forgetCheck(key string) {
	c.mu.Lock()
	delete(c.checked, key)
	c.mu.Unlock()
}

// needsWhich is what a waiting task waits for, as task.needs_you says it.
var needsWhich = map[string]string{"NEEDS_INPUT": "question", "NEEDS_DECISION": "decision", "EXTERNAL": "person"}

// planEvent is plan.ready for a run: its goal, project and number of tasks.
func planEvent(run summary, now time.Time) Event {
	data := map[string]any{"run": run.Key, "goal": goalOf(run), "tasks": max(run.TaskCount, len(run.Tasks))}
	if run.RepoRoot != "" {
		data["project"] = run.RepoRoot
	}
	return Event{Name: EventPlanReady, At: runTime(run, now).UnixMilli(), Data: data}
}

// endData is what run.ended says of a run.
func endData(run summary, state string) map[string]any {
	data := map[string]any{"goal": goalOf(run), "outcome": state}
	if branch := run.branch(); branch != "" {
		data["branch"] = branch
	}
	if run.RepoBranch != "" {
		data["base"] = run.RepoBranch
	}
	return data
}

// ---- a planning that came to nothing

// Planning is a planning the app started that ended without a plan. forge's run list has none of it.
type Planning struct {
	Key  string // the plan's, which its page has
	Goal string
	Repo string // its folder, or the names of several
	Why  string // a sentence
	At   time.Time
}

// NoPlan tells that a goal came to no plan.
func (c *Center) NoPlan(p Planning) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.changed(c.add([]Note{{Kind: PlanReady, Title: "No plan: " + firstNonEmpty(firstLine(p.Goal), p.Key),
		Meta: join(folderName(p.Repo), strings.TrimSuffix(p.Why, ".")), Lamp: "red", At: p.At.UnixMilli(), Run: p.Key}}))
}

// PlanGone forgets the notes of a plan that was thrown away, or whose place another one took: they lead nowhere.
func (c *Center) PlanGone(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.drop(func(n Note) bool { return n.Kind == PlanReady && n.Run == key }) {
		c.changed(nil)
	}
}
