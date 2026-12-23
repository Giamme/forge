// Package notify keeps the app's notifications (C6, #310; board 21): a task that needs the user, a run
// that ended, a final review's verdict, a verification that failed, a plan ready for its approval, a
// harness update, the data server down. It notices each one as forge's run list changes, with
// forge-ui's rules (notify.js and runmodel.js statusEvents) kept here rather than in the page, and tells
// it once: what it last saw of each run is kept in notifications.json in the app's state folder with
// the notes, so neither a reload nor a restart tells the same thing twice, and what changed while the
// app was closed is told at its next look. The page shows the list (the "notifications" topic), a
// toast for a note that is new while it looks, and, once the user allowed them, a system notification
// while it is hidden.
package notify

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/Giamme/forge/dash/internal/userfile"
)

// Topic is the hub topic of the list.
const Topic = "notifications"

// EventsTopic is the hub topic of the run events (Contract 5 of the extensions plan): its snapshot
// is {last}, the newest event's number; a change is {last, events}, the events that are new.
const EventsTopic = "run-events"

// The run events. One stream feeds the bell and the extensions: each note about a run comes with its
// event, whatever the user's switches say, and the stream has task.status besides.
const (
	EventPlanReady    = "plan.ready"       // run, goal, project, tasks
	EventTaskStatus   = "task.status"      // run, task, status, before
	EventNeedsYou     = "task.needs_you"   // run, task, which: question, decision or person
	EventTaskFailed   = "task.failed"      // run, task, status
	EventVerification = "run.verification" // run, goal
	EventReview       = "run.review"       // run, verdict: PASS or FAIL
	EventRunEnded     = "run.ended"        // run, goal, outcome: finished, failed or stopped; branch, base
)

// EventNames are the run events, in the order the plan lists them.
var EventNames = []string{EventPlanReady, EventTaskStatus, EventNeedsYou, EventTaskFailed, EventVerification, EventReview, EventRunEnded}

// Event is one run event. Its number only grows, also across restarts: it is kept in the file.
type Event struct {
	Seq  int64          `json:"seq"`
	Name string         `json:"event"`
	At   int64          `json:"at"` // when it happened, epoch milliseconds, as the note's at
	Data map[string]any `json:"data"`
}

// Events is an answer of Events: those after a number, and the newest number. Gap says some that
// came after it are no longer kept.
type Events struct {
	Events []Event `json:"events"`
	Last   int64   `json:"last"`
	Gap    bool    `json:"gap,omitempty"`
}

// The kinds of notification. Each has a switch, the setting notifications.<kind>.
const (
	NeedsYou      = "needs-you"      // a task asks a question, needs a decision, or waits on a person
	RunEnded      = "run-ended"      // a run finished, ended with failures, or stopped
	Review        = "review"         // a final review's verdict
	Verification  = "verification"   // a run's verification failed
	PlanReady     = "plan-ready"     // a plan waits for its approval
	TaskFailed    = "task-failed"    // a task failed: off until the user turns it on, forge often retries
	HarnessUpdate = "harness-update" // a newer version of a harness is out
	DataDown      = "data-down"      // the data server stopped and did not come back at once
	Extension     = "extension"      // an extension's own notification (ui.notify)
	Terminal      = "terminal"       // a terminal waits for the user, or a long command ended in one
)

// Kinds are the kinds in the order Settings lists them, each with whether it is on by default.
var Kinds = []struct {
	ID      string
	Default bool
}{
	{NeedsYou, true}, {RunEnded, true}, {Review, true}, {Verification, true}, {PlanReady, true},
	{TaskFailed, false}, {HarnessUpdate, true}, {DataDown, true}, {Extension, true}, {Terminal, true},
}

// SettingPrefix is the settings' prefix: notifications.<kind> is true or false.
const SettingPrefix = "notifications."

// Version is the file's format: {"version": 1, "seq": N, "runs": {...}, "harness": {...}, "notes": [...]}.
const Version = 1

const (
	MaxNotes = 200
	// MaxOwn: the notes kept of one extension, so that one which tells of every step pushes none of forge's out.
	MaxOwn = 50
	// MaxLoud: the notes of one extension within a minute that show a toast or a system notification. Those
	// past it go to the list only.
	MaxLoud = 10
	// MaxEvents: the run events kept, for a page that catches up (runs.events).
	MaxEvents = 1000
	// EventsPage: the most events one answer of Events gives.
	EventsPage = 200
	// Fresh: a note about something older than this goes to the list with no toast and no system
	// notification (what ended while the app was closed, say).
	Fresh = 10 * time.Minute
	// NewPlan: a run seen for the first time is told as a plan ready only when it is this recent.
	NewPlan = 2 * time.Hour
	// Forget: a run the list has not named for this long is forgotten.
	Forget = 30 * 24 * time.Hour
	// Recheck: how often a run that stopped working is read again to see whether its scheduler still
	// runs (it may only be between tasks).
	Recheck = 30 * time.Second
	maxText = 160 // characters of a title or a meta line
)

// Note is one notification.
type Note struct {
	ID      string `json:"id"`
	Kind    string `json:"kind"`
	Title   string `json:"title"`
	Meta    string `json:"meta,omitempty"`
	Lamp    string `json:"lamp"`
	At      int64  `json:"at"` // when it happened, epoch milliseconds: forge's files say, else when the app saw it
	Run     string `json:"run,omitempty"`
	Task    string `json:"task,omitempty"`
	Harness string `json:"harness,omitempty"`
	// Extension: the id of the extension whose note it is (kind extension).
	Extension string `json:"extension,omitempty"`
	// Opens: the page of the extension that its own note leads to; without it, the extension's first one.
	Opens *Opens `json:"opens,omitempty"`
	// Offer: an extension's action that a run event's trigger offers (manifest on), which the bell's
	// note lets the user review in the confirm dialog. Nothing ran.
	Offer *Offer `json:"offer,omitempty"`
	// Terminal: the id of the terminal whose note it is (kind terminal). It leads there while that is open.
	Terminal string `json:"terminal,omitempty"`
	Read     bool   `json:"read"`
	// Waiting: a needs-you note whose task still waits (it turns false once the task moves on), or a terminal's
	// that waits for the user (it goes once they looked).
	Waiting bool `json:"waiting,omitempty"`
}

// KindState is a kind and whether the user has it on.
type KindState struct {
	ID string `json:"id"`
	On bool   `json:"on"`
}

// List is what GET /app/notifications answers and the topic carries.
type List struct {
	Notes  []Note      `json:"notes"`
	Unread int         `json:"unread"`
	Kinds  []KindState `json:"kinds"`
	// Fresh, only in the change pages already subscribed get: the notes just added that are worth
	// telling at once. A page that subscribes later gets the list without it, so a reload tells nothing.
	Fresh []string `json:"fresh,omitempty"`
}

// Update is a harness update that is ready, as the harness manager reports it.
type Update struct {
	Harness   string // its id: codex
	Version   string // the newest version
	Installed string // the version installed
	Channel   string // how it was installed, as the page names it: npm under nvm
}

// Options are what a Center needs.
type Options struct {
	Path string // notifications.json; "" keeps everything in memory
	// Fetch reads forge's data (forge-ui's JSON API): a run's detail, for a question's words and
	// whether its scheduler still runs.
	Fetch func(ctx context.Context, path string) ([]byte, error)
	// Publish sends the list: retained for pages that subscribe from now on, change to those
	// subscribed already (hub.PublishStream).
	Publish func(retained, change any)
	// PublishEvents sends the run events the same way, on EventsTopic.
	PublishEvents func(retained, change any)
	// Setting is the user's setting, when there is one (prefs: a JSON true or false).
	Setting func(key string) (value, ok bool)
	Now     func() time.Time
	// DownAfter is how long the data server stays down before it is told; it restarts by itself, and
	// a stop it recovers from at once is not news. 0 tells it at once.
	DownAfter time.Duration
}

// runMemo is what the center last saw of a run.
type runMemo struct {
	State        string            `json:"state"`
	Tasks        map[string]string `json:"tasks,omitempty"` // task → status
	Verification string            `json:"verification,omitempty"`
	Review       string            `json:"review,omitempty"`
	Approval     string            `json:"approval,omitempty"`
	Seen         int64             `json:"seen"` // the day it was last listed, days since 1970
}

type file struct {
	Version int                `json:"version"`
	Seq     int64              `json:"seq"`
	Runs    map[string]runMemo `json:"runs"`
	Harness map[string]string  `json:"harness"` // harness → the newest version already told
	// Told: the extensions' keys already told (extension id, a slash, the key), oldest first.
	Told  []string `json:"told,omitempty"`
	Notes []Note   `json:"notes"`
	// The run events kept, oldest first, and the newest event's number.
	EventSeq int64   `json:"event_seq,omitempty"`
	Events   []Event `json:"events,omitempty"`
}

// ErrNewer: the file was written by a later forge-dash; it is read and never written over.
var ErrNewer = errors.New("notifications.json was written by a later forge-dash: it is read, and left as it is")

// Center keeps the notifications.
type Center struct {
	opts Options

	mu      sync.Mutex
	state   file
	newer   bool
	pending []byte // the newest run list not looked at yet
	wake    chan struct{}
	checked map[string]time.Time   // run → when its scheduler was last asked about
	loud    map[string][]time.Time // an extension's id → when its notes of the last minute were told
	dataUp  bool
	down    *time.Timer
	downErr string
}

// Open reads the file at opts.Path. A missing file is a first start; a broken one is moved aside and
// the note says so.
func Open(opts Options) (*Center, string) {
	if opts.Now == nil {
		opts.Now = time.Now
	}
	if opts.Publish == nil {
		opts.Publish = func(any, any) {}
	}
	if opts.PublishEvents == nil {
		opts.PublishEvents = func(any, any) {}
	}
	if opts.Setting == nil {
		opts.Setting = func(string) (bool, bool) { return false, false }
	}
	c := &Center{opts: opts, wake: make(chan struct{}, 1), checked: map[string]time.Time{}, loud: map[string][]time.Time{}}
	c.state = file{Version: Version, Runs: map[string]runMemo{}, Harness: map[string]string{}, Notes: []Note{}}
	if opts.Path == "" {
		return c, ""
	}
	kept := c.state
	note := c.file().Load(func(data []byte) error {
		var read file
		if err := json.Unmarshal(data, &read); err != nil {
			return err
		}
		if read.Version < 1 {
			return errors.New("no version")
		}
		kept = read
		return nil
	}, opts.Now())
	if note != "" {
		return c, note
	}
	if kept.Runs == nil {
		kept.Runs = map[string]runMemo{}
	}
	if kept.Harness == nil {
		kept.Harness = map[string]string{}
	}
	if kept.Notes == nil {
		kept.Notes = []Note{}
	}
	// The terminals ended with the app: none of them waits.
	kept.Notes = slices.DeleteFunc(kept.Notes, func(n Note) bool { return n.Kind == Terminal && n.Waiting })
	c.state = kept
	if kept.Version > Version {
		c.newer = true
		return c, ErrNewer.Error()
	}
	return c, ""
}

func (c *Center) file() *userfile.File {
	return &userfile.File{Path: c.opts.Path, Name: "the notifications file", Most: 256 << 20}
}

// On says whether the user has a kind on.
func (c *Center) On(kind string) bool {
	if value, ok := c.opts.Setting(SettingPrefix + kind); ok {
		return value
	}
	for _, k := range Kinds {
		if k.ID == kind {
			return k.Default
		}
	}
	return false
}

// List is the notes, newest first.
func (c *Center) List() List {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.list(nil)
}

func (c *Center) list(fresh []string) List {
	notes := append([]Note{}, c.state.Notes...)
	unread := 0
	for _, n := range notes {
		if !n.Read {
			unread++
		}
	}
	kinds := make([]KindState, len(Kinds))
	for i, k := range Kinds {
		kinds[i] = KindState{ID: k.ID, On: c.On(k.ID)}
	}
	return List{Notes: notes, Unread: unread, Kinds: kinds, Fresh: fresh}
}

// Publish sends the list as it is: at start, and when a switch changed.
func (c *Center) Publish() {
	c.mu.Lock()
	list := c.list(nil)
	last := c.state.EventSeq
	c.mu.Unlock()
	c.opts.Publish(list, list)
	c.opts.PublishEvents(Events{Events: []Event{}, Last: last}, Events{Events: []Event{}, Last: last})
}

// Events are the run events after the number after, limit at most (EventsPage when 0 or more), and the
// newest number. 0 is the start of the stream.
func (c *Center) Events(after int64, limit int) Events {
	if limit <= 0 || limit > EventsPage {
		limit = EventsPage
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	out := Events{Events: []Event{}, Last: c.state.EventSeq}
	kept := c.state.Events
	if after < 0 {
		after = 0
	}
	if len(kept) > 0 && after < kept[0].Seq-1 {
		out.Gap = true
	} else if len(kept) == 0 && after < c.state.EventSeq {
		out.Gap = true
	}
	for _, e := range kept {
		if e.Seq <= after {
			continue
		}
		if len(out.Events) == limit {
			break
		}
		out.Events = append(out.Events, e)
	}
	return out
}

// record numbers new events and keeps them. Called with mu held.
func (c *Center) record(events []Event) []Event {
	now := c.opts.Now().UnixMilli()
	for i := range events {
		c.state.EventSeq++
		events[i].Seq = c.state.EventSeq
		if events[i].At <= 0 || events[i].At > now {
			events[i].At = now
		}
	}
	c.state.Events = append(c.state.Events, events...)
	if extra := len(c.state.Events) - MaxEvents; extra > 0 {
		c.state.Events = append([]Event(nil), c.state.Events[extra:]...)
	}
	return events
}

// changed saves the file and sends the list, with the notes worth telling at once. Called with mu held.
func (c *Center) changed(fresh []string) {
	c.save()
	retained := c.list(nil)
	change := retained
	change.Fresh = fresh
	c.opts.Publish(retained, change)
}

// MarkRead marks notes read: those named, or all of them.
func (c *Center) MarkRead(ids []string, all bool) List {
	c.mu.Lock()
	defer c.mu.Unlock()
	wanted := map[string]bool{}
	for _, id := range ids {
		wanted[id] = true
	}
	touched := false
	for i := range c.state.Notes {
		if !c.state.Notes[i].Read && (all || wanted[c.state.Notes[i].ID]) {
			c.state.Notes[i].Read = true
			touched = true
		}
	}
	if touched {
		c.changed(nil)
	}
	return c.list(nil)
}

// Clear forgets every note but those named in keep: the page keeps what still waits for the user. What the
// center saw of the runs stays: nothing is told again.
func (c *Center) Clear(keep []string) List {
	c.mu.Lock()
	defer c.mu.Unlock()
	had := len(c.state.Notes)
	c.state.Notes = slices.DeleteFunc(c.state.Notes, func(n Note) bool { return !slices.Contains(keep, n.ID) })
	if len(c.state.Notes) != had {
		c.changed(nil)
	}
	return c.list(nil)
}

// add records new notes of the kinds the user has on, newest first, and says which are fresh. Called
// with mu held.
func (c *Center) add(notes []Note) []string {
	now := c.opts.Now()
	var fresh []string
	var added []Note
	for _, n := range notes {
		if !c.On(n.Kind) {
			continue
		}
		c.state.Seq++
		n.ID = "n" + strconv.FormatInt(c.state.Seq, 10)
		if n.At <= 0 || n.At > now.UnixMilli() {
			n.At = now.UnixMilli()
		}
		n.Title, n.Meta = clip(n.Title), clip(n.Meta)
		added = append([]Note{n}, added...) // newest first, also among notes of the same moment
		if now.Sub(time.UnixMilli(n.At)) <= Fresh {
			fresh = append(fresh, n.ID)
		}
	}
	c.state.Notes = append(added, c.state.Notes...)
	sort.SliceStable(c.state.Notes, func(i, j int) bool { return c.state.Notes[i].At > c.state.Notes[j].At })
	if len(c.state.Notes) > MaxNotes {
		c.state.Notes = c.state.Notes[:MaxNotes]
	}
	kept := map[string]bool{}
	for _, n := range c.state.Notes {
		kept[n.ID] = true
	}
	out := fresh[:0]
	for _, id := range fresh {
		if kept[id] {
			out = append(out, id)
		}
	}
	return out
}

func (c *Center) save() {
	if c.opts.Path == "" || c.newer {
		return
	}
	data, err := json.Marshal(c.state)
	if err != nil {
		return
	}
	_ = c.file().Replace(append(data, '\n'))
}

// ---- the run list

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
// at waits; one that comes after it replaces it.
func (c *Center) Run(ctx context.Context) {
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
		}
		c.mu.Lock()
		body := c.pending
		c.pending = nil
		c.mu.Unlock()
		if body != nil {
			c.look(ctx, body)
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
	Goal         string         `json:"goal"`
	Updated      *float64       `json:"updated"` // epoch seconds
	Created      *float64       `json:"created"`
	TaskCount    int            `json:"task_count"`
	Counts       map[string]int `json:"counts"`
	Verification string         `json:"verification_status"`
	FinalReview  string         `json:"final_review"`
	Approval     string         `json:"approval"`
	RepoBranch   string         `json:"repo_branch"`
	Tasks        []struct {
		ID     string `json:"id"`
		Status string `json:"status"`
		Title  string `json:"title"`
	} `json:"task_statuses"`
}

// branch is the one the run's work lands on, which only a plan's run has. The pieces say the same of a run
// (web/src/lib/extension-pieces.ts).
func (s summary) branch() string {
	if s.Kind != "plan" || s.RunID == "" {
		return ""
	}
	return "forge/" + s.RunID + "-integration"
}

// detail is what the center reads of a run's detail (GET /api/runs/<key>).
type detail struct {
	Scheduler *struct {
		Live bool `json:"live"`
	} `json:"scheduler"`
	Tasks []struct {
		ID         string `json:"id"`
		Title      string `json:"title"`
		NeedsInput string `json:"needs_input"`
		Decision   *struct {
			Reasons []string `json:"reasons"`
			Text    string   `json:"text"`
		} `json:"decision"`
	} `json:"tasks"`
}

var (
	waitingStatus = set("NEEDS_INPUT", "NEEDS_DECISION", "EXTERNAL")
	// forge-ui's FAILING (runmodel.js): the statuses a task-failed note is about.
	failingStatus = set("FAIL", "ERROR", "CONFLICT", "TIMEOUT", "INVALIDATED", "INTERRUPTED", "BLOCKED")
	doneStatus    = set("MERGED", "PASS", "NOCHANGES")
	// endsFrom: the states a run is told as failed or stopped from. Not needs-you: a task the user
	// answered waits for the scheduler, which is the user's own doing.
	endsFrom = set("running", "planned")
)

func set(words ...string) map[string]bool {
	out := map[string]bool{}
	for _, w := range words {
		out[w] = true
	}
	return out
}

// stateOf is a run's state, as the page's runState (lib/status.ts) has it.
func stateOf(s summary) string {
	count := func(words ...string) int {
		n := 0
		for _, w := range words {
			n += s.Counts[w]
		}
		return n
	}
	if count("RUNNING") > 0 || s.Verification == "RUNNING" {
		return "running"
	}
	if count("NEEDS_INPUT", "NEEDS_DECISION", "EXTERNAL", "IMPLEMENTED") > 0 {
		return "needs-you"
	}
	total := 0
	for _, n := range s.Counts {
		total += n
	}
	total = max(total, s.TaskCount)
	if total == 0 || count("PENDING") == total {
		return "planned"
	}
	if count("FAIL", "ERROR", "CONFLICT", "TIMEOUT", "BLOCKED") > 0 {
		return "failed"
	}
	if count("MERGED", "PASS", "NOCHANGES") == total {
		return "finished"
	}
	return "stopped"
}

// look compares a run list with what the center saw before, and tells what changed.
func (c *Center) look(ctx context.Context, body []byte) {
	var list struct {
		Runs []summary `json:"runs"`
	}
	if json.Unmarshal(body, &list) != nil {
		return
	}
	now := c.opts.Now()
	today := now.Unix() / 86400
	var notes []Note
	var events []Event
	var answered [][2]string // run, task: a needs-you note's task moved on
	memos := map[string]runMemo{}
	c.mu.Lock()
	for key, memo := range c.state.Runs {
		memos[key] = memo
	}
	c.mu.Unlock()

	dirty := false
	for _, run := range list.Runs {
		if run.Key == "" {
			continue
		}
		before, known := memos[run.Key]
		after := runMemo{State: stateOf(run), Tasks: map[string]string{}, Verification: run.Verification,
			Review: run.FinalReview, Approval: run.Approval, Seen: today}
		for _, task := range run.Tasks {
			after.Tasks[task.ID] = task.Status
		}
		if !known {
			// A run seen for the first time is only where its story starts, unless it is a new plan.
			if run.Approval == "waiting" && now.Sub(runTime(run, now)) <= NewPlan {
				notes = append(notes, planNote(run, now))
				events = append(events, planEvent(run, now))
			}
		} else {
			var told []Note
			var happened []Event
			told, happened, answered = c.compare(ctx, run, before, &after, now, answered)
			notes = append(notes, told...)
			events = append(events, happened...)
		}
		if !reflect.DeepEqual(before, after) {
			memos[run.Key] = after
			dirty = true
		}
	}
	for key, memo := range memos {
		if today-memo.Seen > int64(Forget/(24*time.Hour)) {
			delete(memos, key)
			dirty = true
		}
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	c.state.Runs = memos
	for _, pair := range answered {
		for i := range c.state.Notes {
			n := &c.state.Notes[i]
			if n.Kind == NeedsYou && n.Waiting && n.Run == pair[0] && n.Task == pair[1] {
				n.Waiting = false
				dirty = true
			}
		}
	}
	if len(notes) == 0 && len(events) == 0 && !dirty {
		return
	}
	events = c.record(events)
	fresh := c.add(notes)
	c.changed(fresh)
	if len(events) > 0 {
		last := c.state.EventSeq
		c.opts.PublishEvents(Events{Events: []Event{}, Last: last}, Events{Events: events, Last: last})
	}
}

// compare tells what changed in a run the center knew. after may keep its state as before: a run that
// stopped working while its scheduler still runs is only between tasks, and is looked at again.
func (c *Center) compare(ctx context.Context, run summary, before runMemo, after *runMemo, now time.Time,
	answered [][2]string) ([]Note, []Event, [][2]string) {
	var notes []Note
	var events []Event
	at := runTime(run, now).UnixMilli()
	happened := func(name string, data map[string]any) {
		data["run"] = run.Key
		if run.RepoRoot != "" {
			data["project"] = run.RepoRoot
		}
		events = append(events, Event{Name: name, At: at, Data: data})
	}
	var read *detail
	tried := false
	readOnce := func() *detail { // one read of the run's detail at most, and only when a note needs it
		if !tried {
			tried = true
			read = c.detail(ctx, run.Key)
		}
		return read
	}
	if after.State == "running" {
		c.mu.Lock()
		delete(c.checked, run.Key)
		c.mu.Unlock()
	}

	for _, task := range run.Tasks {
		was, ok := before.Tasks[task.ID]
		if !ok || was == task.Status {
			continue
		}
		if waitingStatus[was] && !waitingStatus[task.Status] {
			answered = append(answered, [2]string{run.Key, task.ID})
		}
		happened(EventTaskStatus, map[string]any{"task": task.ID, "status": task.Status, "before": was})
		switch {
		case waitingStatus[task.Status]:
			var d *detail
			if task.Status != "EXTERNAL" && c.On(NeedsYou) {
				d = readOnce() // the question's words, for the note alone
			}
			notes = append(notes, needsNote(run, task.ID, task.Title, task.Status, d, at))
			happened(EventNeedsYou, map[string]any{"task": task.ID, "which": needsWhich[task.Status]})
		case failingStatus[task.Status]:
			notes = append(notes, Note{Kind: TaskFailed, Title: task.ID + " " + failedWords(task.Status),
				Meta: join(repoName(run), firstNonEmpty(task.Title, goalOf(run))), Lamp: "red", At: at, Run: run.Key, Task: task.ID})
			happened(EventTaskFailed, map[string]any{"task": task.ID, "status": task.Status})
		}
	}

	if after.Verification == "FAIL" && before.Verification != "FAIL" {
		notes = append(notes, Note{Kind: Verification, Title: "Verification failed: " + goalOf(run), Meta: repoName(run),
			Lamp: "red", At: at, Run: run.Key})
		happened(EventVerification, map[string]any{"goal": goalOf(run)})
	}
	if (after.Review == "PASS" || after.Review == "FAIL") && before.Review != after.Review {
		word, lamp := "passed", "green"
		if after.Review == "FAIL" {
			word, lamp = "failed", "red"
		}
		notes = append(notes, Note{Kind: Review, Title: "Final review " + word + ": " + goalOf(run), Meta: repoName(run),
			Lamp: lamp, At: at, Run: run.Key})
		happened(EventReview, map[string]any{"verdict": after.Review})
	}
	if after.Approval == "waiting" && before.Approval != "waiting" {
		notes = append(notes, planNote(run, now))
		plan := planEvent(run, now)
		happened(plan.Name, plan.Data)
	}
	ended := func(state string) {
		notes = append(notes, endNote(run, state, at))
		data := map[string]any{"goal": goalOf(run), "outcome": state}
		if branch := run.branch(); branch != "" {
			data["branch"] = branch
		}
		if run.RepoBranch != "" {
			data["base"] = run.RepoBranch
		}
		happened(EventRunEnded, data)
	}

	switch is := after.State; {
	case is == "finished" && before.State != "finished":
		ended(is)
	case (is == "failed" || is == "stopped") && endsFrom[before.State]:
		// Nothing works now, but the scheduler may only be between tasks: told once it has gone.
		c.mu.Lock()
		last, asked := c.checked[run.Key]
		c.mu.Unlock()
		if asked && now.Sub(last) < Recheck {
			after.State = before.State
			break
		}
		c.mu.Lock()
		c.checked[run.Key] = now
		c.mu.Unlock()
		d := readOnce()
		if d == nil || (d.Scheduler != nil && d.Scheduler.Live) {
			after.State = before.State
			break
		}
		c.mu.Lock()
		delete(c.checked, run.Key)
		c.mu.Unlock()
		ended(is)
	}
	return notes, events, answered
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

// detail reads a run's detail, or nil when it cannot.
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

// ---- the words of each note

// The reasons forge stops a task for a decision, as the Needs you panel words them.
var decisionReasons = map[string]string{
	"converging": "its reviews are not getting closer",
	"cap":        "it used every attempt it had",
	"split":      "it may be too big for one task",
}

var askedLine = regexp.MustCompile(`(?i)^the implementer asked:?$`)

func needsNote(run summary, id, title, status string, d *detail, at int64) Note {
	n := Note{Kind: NeedsYou, Lamp: "hollow-red", At: at, Run: run.Key, Task: id, Waiting: true}
	name := firstNonEmpty(title, id)
	var question string
	var reasons []string
	if d != nil {
		for _, t := range d.Tasks {
			if t.ID != id {
				continue
			}
			question = questionLine(t.NeedsInput)
			if t.Decision != nil {
				reasons = t.Decision.Reasons
				if len(reasons) == 0 {
					question = questionLine(t.Decision.Text)
				}
			}
		}
	}
	switch status {
	case "NEEDS_INPUT":
		n.Title = firstNonEmpty(question, name+" needs your answer")
		n.Meta = join(repoName(run), name)
	case "NEEDS_DECISION":
		n.Title = id + " needs your decision"
		if len(reasons) > 0 {
			n.Title = id + " stopped: " + firstNonEmpty(decisionReasons[reasons[0]], reasons[0])
		} else if question != "" {
			n.Title = question
		}
		n.Meta = join(repoName(run), name, "needs a decision")
	default: // EXTERNAL
		n.Title = name + " waits on a person"
		n.Meta = join(repoName(run), goalOf(run))
	}
	return n
}

// questionLine is the line of forge's needs_input text to read first ("The implementer asked:", then
// the end of the implementer's last message), as the page's questionOf has it.
func questionLine(text string) string {
	var lines []string
	for _, line := range strings.Split(text, "\n") {
		if line = strings.TrimSpace(line); line != "" {
			lines = append(lines, line)
		}
	}
	if len(lines) > 0 && askedLine.MatchString(lines[0]) {
		lines = lines[1:]
	}
	if len(lines) == 0 {
		return ""
	}
	return lines[0]
}

func planNote(run summary, now time.Time) Note {
	tasks := max(run.TaskCount, len(run.Tasks))
	return Note{Kind: PlanReady, Title: "Plan ready: " + goalOf(run), Meta: join(plural(tasks, "task"), repoName(run)),
		Lamp: "off", At: runTime(run, now).UnixMilli(), Run: run.Key}
}

func endNote(run summary, state string, at int64) Note {
	total := max(run.TaskCount, len(run.Tasks))
	done, failed := 0, 0
	for _, task := range run.Tasks {
		if doneStatus[task.Status] {
			done++
		}
		if failingStatus[task.Status] {
			failed++
		}
	}
	n := Note{Kind: RunEnded, At: at, Run: run.Key}
	switch state {
	case "finished":
		n.Title, n.Lamp = goalOf(run)+" finished", "green"
		n.Meta = join(repoName(run), plural(done, "task")+" merged")
		switch run.FinalReview {
		case "PASS":
			n.Meta = join(n.Meta, "final review passed")
		case "FAIL":
			n.Meta = join(n.Meta, "final review failed")
		}
	case "failed":
		n.Title, n.Lamp = goalOf(run)+" ended with failures", "red"
		n.Meta = join(repoName(run), fmt.Sprintf("%d of %d failed", failed, total))
	default:
		n.Title, n.Lamp = goalOf(run)+" stopped", "hollow-amber"
		n.Meta = join(repoName(run), fmt.Sprintf("%d of %d done", done, total))
	}
	return n
}

var failedWord = map[string]string{
	"FAIL": "failed", "ERROR": "stopped on an error", "CONFLICT": "hit a merge conflict", "TIMEOUT": "timed out",
	"INVALIDATED": "was invalidated", "INTERRUPTED": "was interrupted", "BLOCKED": "is blocked",
}

func failedWords(status string) string {
	return firstNonEmpty(failedWord[status], strings.ToLower(status))
}

// goalOf is a run's name in a note: its goal's first line, else its run id, else its key.
func goalOf(run summary) string {
	goal, _, _ := strings.Cut(strings.TrimSpace(run.Goal), "\n")
	return firstNonEmpty(strings.TrimSpace(goal), run.RunID, run.Key)
}

// repoName is the last part of the run's repository path.
func repoName(run summary) string {
	path := firstNonEmpty(run.RepoRoot, run.Repo)
	parts := strings.FieldsFunc(path, func(r rune) bool { return r == '/' || r == '\\' })
	if len(parts) == 0 {
		return path
	}
	return parts[len(parts)-1]
}

func plural(n int, word string) string {
	if n == 1 {
		return "1 " + word
	}
	return strconv.Itoa(n) + " " + word + "s"
}

func join(parts ...string) string {
	var kept []string
	for _, p := range parts {
		if p != "" {
			kept = append(kept, p)
		}
	}
	return strings.Join(kept, " · ")
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if v != "" {
			return v
		}
	}
	return ""
}

// clip keeps a line short enough for a row, on one line.
func clip(text string) string {
	text = strings.Join(strings.Fields(text), " ")
	if utf8.RuneCountInString(text) <= maxText {
		return text
	}
	runes := []rune(text)
	return strings.TrimSpace(string(runes[:maxText-1])) + "…"
}

// ---- harness updates and the data server

// Updates tells each harness update that is ready, once per version.
func (c *Center) Updates(ready []Update) {
	c.mu.Lock()
	defer c.mu.Unlock()
	var notes []Note
	dirty := false
	for _, u := range ready {
		if u.Harness == "" || u.Version == "" || c.state.Harness[u.Harness] == u.Version {
			continue
		}
		c.state.Harness[u.Harness] = u.Version
		dirty = true
		meta := ""
		if u.Installed != "" {
			meta = u.Installed + " installed"
			if u.Channel != "" {
				meta += ", through " + u.Channel
			}
		}
		notes = append(notes, Note{Kind: HarnessUpdate, Title: u.Harness + " " + u.Version + " is ready", Meta: meta,
			Lamp: "hollow-amber", Harness: u.Harness})
	}
	if !dirty {
		return
	}
	c.changed(c.add(notes))
}

// MaxTold is how many extension keys the center remembers; the oldest are forgotten first.
const MaxTold = 2000

// Opens is a page of an extension, by its id in the manifest, what it is told as it opens, and the project
// it is about.
type Opens struct {
	Panel   string          `json:"panel"`
	Context json.RawMessage `json:"context,omitempty"`
	Project string          `json:"project,omitempty"`
}

// ExtensionNote tells an extension's note once per key: false when that key was told before. opens is nil
// when it names no page.
func (c *Center) ExtensionNote(id, name, key, title, meta string, opens *Opens) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.tell(id + "/" + key) {
		return false
	}
	if meta == "" {
		meta = name
	} else {
		meta = name + " · " + meta
	}
	c.changed(c.addOwn(id, Note{Kind: Extension, Title: title, Meta: meta, Lamp: "hollow-amber", Extension: id, Opens: opens}))
	return true
}

// addOwn records a note of an extension: its oldest make room past MaxOwn, and past MaxLoud in a minute it is not
// fresh. Called with mu held.
func (c *Center) addOwn(id string, note Note) []string {
	if !c.On(note.Kind) {
		return nil
	}
	own := 0
	c.state.Notes = slices.DeleteFunc(c.state.Notes, func(n Note) bool {
		if n.Extension == id {
			own++
		}
		return n.Extension == id && own >= MaxOwn // the newest come first
	})
	fresh := c.add([]Note{note})
	now := c.opts.Now()
	recent := slices.DeleteFunc(c.loud[id], func(at time.Time) bool { return now.Sub(at) >= time.Minute })
	if len(fresh) > 0 && len(recent) < MaxLoud {
		recent = append(recent, now)
	} else {
		fresh = nil
	}
	c.loud[id] = recent
	return fresh
}

// Offer is an extension's action a trigger offers: the request of kind extension.act the confirm dialog
// takes, and the line it would run.
type Offer struct {
	Key     string         `json:"key"` // the extension's key
	Project string         `json:"project,omitempty"`
	Action  string         `json:"action"`
	Fields  map[string]any `json:"fields"`
	Line    string         `json:"line"`
	Trigger string         `json:"trigger"` // the run event: "run.ended #12"
}

// ExtensionOffer tells once per key that an extension's trigger offers an action: false when that key
// was told before.
func (c *Center) ExtensionOffer(id, name, key, title string, offer Offer) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.tell(id + "/" + key) {
		return false
	}
	c.changed(c.addOwn(id, Note{Kind: Extension, Title: title, Meta: name + " · " + offer.Trigger + " · " + offer.Line,
		Lamp: "hollow-amber", Extension: id, Offer: &offer}))
	return true
}

// tell records a key as told: false when it was told before. Called with mu held.
func (c *Center) tell(told string) bool {
	for _, t := range c.state.Told {
		if t == told {
			return false
		}
	}
	c.state.Told = append(c.state.Told, told)
	if len(c.state.Told) > MaxTold {
		c.state.Told = c.state.Told[len(c.state.Told)-MaxTold:]
	}
	return true
}

// DataServer follows the data server's state (dataserver.Status.State): a stop from up that lasts
// DownAfter is told once, until it is up again.
func (c *Center) DataServer(state, detail string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	switch state {
	case "up":
		c.dataUp = true
		if c.down != nil {
			c.down.Stop()
			c.down = nil
		}
	case "down":
		if !c.dataUp {
			return // it was not up: a start that failed is the status banner's news
		}
		c.dataUp = false
		c.downErr = detail
		if c.opts.DownAfter <= 0 {
			c.tellDown()
			return
		}
		c.down = time.AfterFunc(c.opts.DownAfter, func() {
			c.mu.Lock()
			defer c.mu.Unlock()
			if c.down == nil || c.dataUp {
				return
			}
			c.down = nil
			c.tellDown()
		})
	}
}

// tellDown records the data server's stop. Called with mu held.
func (c *Center) tellDown() {
	meta := "the app starts it again by itself"
	if c.downErr != "" {
		meta = c.downErr + " · " + meta
	}
	fresh := c.add([]Note{{Kind: DataDown, Title: "The data server stopped", Meta: meta, Lamp: "red"}})
	c.changed(fresh)
}
