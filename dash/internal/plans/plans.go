// Package plans is the app's side of New run (E12, E13: #328, #329): the plans it started with
// `forge run plan`, and what `forge run show` says of a plan.
//
// forge plans in the background (`forge run plan --detach`), so a plan outlives the app: closing it
// while the planner works loses nothing. The app keeps the folders of the plans it started in
// <state>/plans.json, by the key forge-ui gives a run (the first 12 hex digits of the SHA-1 of the
// folder's real path), so a plan and the run it becomes share one key. Any other plan (one a /forge
// session planned and left at its approval table) is found through forge's run list.
package plans

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/paths"
	"github.com/Giamme/forge/dash/internal/userfile"
)

// Topic says when the plans the app started changed: one was made, started or discarded. The page
// reads GET /app/plans again.
const Topic = "plans"

// Changed is what the topic carries.
type Changed struct {
	At int64 `json:"at"` // epoch milliseconds
}

// Kept is how many plans the list keeps, newest first.
const Kept = 20

// Fresh is how long one answer of `forge run show` serves every page that asks for the same plan the
// same way: two panels that follow one plan, or two windows, cost one forge call. A change the app makes
// (a plan made, started or discarded) drops what it kept.
const Fresh = time.Second

// ErrUnknown: the app did not start this plan, and forge does not list a run with its key. It is a
// command.ErrNoRun, so a command about it is refused as not found.
var ErrUnknown error = unknownPlan{}

type unknownPlan struct{}

func (unknownPlan) Error() string {
	return "this plan is not known: the app did not start it, and forge does not list it"
}

func (unknownPlan) Is(target error) bool { return target == command.ErrNoRun }

// Entry is a plan the app started.
type Entry struct {
	Key  string `json:"key"`
	Dir  string `json:"dir"`
	Made int64  `json:"made"` // epoch milliseconds
	// Started: forge said that its run started. It is a run from then on, which forge's run list
	// describes, so the plans' list does not ask forge about it again: each answer is a process.
	Started bool `json:"started,omitempty"`
	// Ended: its planning has ended, with a plan or without one.
	Ended bool `json:"ended,omitempty"`
}

// Failed is a planning that ended without a plan.
type Failed struct {
	Key  string
	Goal string
	Repo string // its folder, or the names of several
	Why  string // a sentence
	At   time.Time
}

// Options configure a Manager.
type Options struct {
	// File is the list's file; "" keeps it in memory only.
	File string
	// Show runs `forge run show DIR --log-lines N --planner-events N` and answers its JSON. An error
	// says what forge said (its exit and its stderr).
	Show func(ctx context.Context, dir string, logLines, events int) (json.RawMessage, error)
	// Locate finds a run's folder in forge's run list by its key; command.ErrNoRun when forge does not
	// list it.
	Locate  func(ctx context.Context, key string) (command.Run, error)
	Publish func(topic string, data any)
	// NoPlan is told once of each planning that ended without a plan, and Gone of each plan that leaves the list: it was
	// thrown away, or another one took its place.
	NoPlan func(Failed)
	Gone   func(key string)
	Now    func() time.Time
}

// Manager keeps the plans the app started.
type Manager struct {
	opts  Options
	mu    sync.Mutex
	list  []Entry           // newest first
	shown map[string]*shown // the latest answers of forge run show, by folder and size
}

// shown is one answer of `forge run show`, or one on its way (ready not closed yet).
type shown struct {
	ready chan struct{}
	at    time.Time // when it came
	body  json.RawMessage
	err   error
}

// New reads the list from its file. A broken one is moved aside, and the note says so.
func New(opts Options) (*Manager, string) {
	if opts.Now == nil {
		opts.Now = time.Now
	}
	if opts.Publish == nil {
		opts.Publish = func(string, any) {}
	}
	if opts.NoPlan == nil {
		opts.NoPlan = func(Failed) {}
	}
	if opts.Gone == nil {
		opts.Gone = func(string) {}
	}
	m := &Manager{opts: opts}
	if opts.File == "" {
		return m, ""
	}
	var list []Entry
	note := m.file().Load(func(data []byte) error { return json.Unmarshal(data, &list) }, opts.Now())
	if note != "" {
		return m, note
	}
	for _, e := range list {
		if e.Key != "" && filepath.IsAbs(e.Dir) {
			m.list = append(m.list, e)
		}
	}
	return m, ""
}

func (m *Manager) file() *userfile.File {
	return &userfile.File{Path: m.opts.File, Name: "the list of plans", Most: 16 << 20}
}

// Key is forge-ui's key for a run folder: the first 12 hex digits of the SHA-1 of its real path.
func Key(dir string) string {
	real, err := filepath.EvalSymlinks(dir)
	if err != nil {
		real = dir
	}
	if abs, err := filepath.Abs(real); err == nil {
		real = abs
	}
	sum := sha1.Sum([]byte(real))
	return hex.EncodeToString(sum[:])[:12]
}

// Entries are the plans the app started, newest first.
func (m *Manager) Entries() []Entry {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]Entry(nil), m.list...)
}

// Planning is how many plans forge makes now.
func (m *Manager) Planning() int {
	n := 0
	for _, e := range m.Entries() {
		if !e.Started && !e.Ended {
			n++
		}
	}
	return n
}

// Remember adds a plan the app started, and answers its key.
func (m *Manager) Remember(dir string) string {
	key := Key(dir)
	m.mu.Lock()
	list := []Entry{{Key: key, Dir: dir, Made: m.opts.Now().UnixMilli()}}
	for _, e := range m.list {
		if e.Key != key && len(list) < Kept {
			list = append(list, e)
		}
	}
	m.list = list
	m.saveLocked()
	m.mu.Unlock()
	m.changed()
	return key
}

// Forget drops a plan from the list (it was discarded, or its folder is gone).
func (m *Manager) Forget(key string) {
	m.mu.Lock()
	kept := m.list[:0:0]
	for _, e := range m.list {
		if e.Key != key {
			kept = append(kept, e)
		}
	}
	changed := len(kept) != len(m.list)
	m.list = kept
	if changed {
		m.saveLocked()
	}
	m.mu.Unlock()
	if changed {
		m.changed()
		m.opts.Gone(key)
	}
}

// forgetGone drops the plans whose folder is gone.
func (m *Manager) forgetGone() {
	for _, e := range m.Entries() {
		if _, err := os.Stat(e.Dir); errors.Is(err, os.ErrNotExist) {
			m.Forget(e.Key)
		}
	}
}

func (m *Manager) changed() {
	m.mu.Lock()
	m.shown = nil
	m.mu.Unlock()
	m.opts.Publish(Topic, Changed{At: m.opts.Now().UnixMilli()})
}

func (m *Manager) saveLocked() {
	if m.opts.File == "" {
		return
	}
	data, err := json.MarshalIndent(m.list, "", "  ")
	if err != nil {
		return
	}
	_ = m.file().Replace(append(data, '\n'))
}

// keep changes what the list says of a plan, and answers whether that is new.
func (m *Manager) keep(key string, change func(*Entry)) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	for i, e := range m.list {
		if e.Key != key {
			continue
		}
		change(&m.list[i])
		if m.list[i] != e {
			m.saveLocked()
			return true
		}
	}
	return false
}

func (m *Manager) entry(key string) (Entry, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, e := range m.list {
		if e.Key == key {
			return e, true
		}
	}
	return Entry{}, false
}

// Dir is the folder of a plan: one the app started, else a run forge lists.
func (m *Manager) Dir(ctx context.Context, key string) (string, error) {
	if e, ok := m.entry(key); ok {
		return e.Dir, nil
	}
	if m.opts.Locate == nil {
		return "", ErrUnknown
	}
	run, err := m.opts.Locate(ctx, key)
	switch {
	case errors.Is(err, command.ErrNoRun):
		return "", ErrUnknown
	case err != nil:
		return "", err
	case run.Kind != "plan":
		return "", ErrUnknown
	}
	return run.Dir, nil
}

// Show is what `forge run show` says of a plan, with its key and whether the app started it. A plan
// the app started whose folder is gone leaves the list, and is not known any more.
func (m *Manager) Show(ctx context.Context, key string, logLines, events int) (json.RawMessage, error) {
	dir, err := m.Dir(ctx, key)
	if err != nil {
		return nil, err
	}
	if _, err := os.Stat(dir); errors.Is(err, os.ErrNotExist) {
		m.Forget(key)
		return nil, ErrUnknown
	}
	_, mine := m.entry(key)
	return m.show(ctx, key, dir, mine, logLines, events)
}

func (m *Manager) show(ctx context.Context, key, dir string, mine bool, logLines, events int) (json.RawMessage, error) {
	if m.opts.Show == nil {
		return nil, errors.New("forge is not here to read the plan")
	}
	body, err := m.read(ctx, dir, logLines, events)
	if err != nil {
		return nil, err
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(body, &fields); err != nil || fields == nil {
		return nil, errors.New("forge run show did not answer a JSON object")
	}
	if mine && string(fields["state"]) == `"started"` {
		m.keep(key, func(e *Entry) { e.Started = true })
	}
	fields["key"], _ = json.Marshal(key)
	fields["app"], _ = json.Marshal(mine)
	// The plan it goes on from has a page too.
	var follows map[string]any
	if json.Unmarshal(fields["follows"], &follows) == nil {
		if dir, ok := follows["plan_dir"].(string); ok {
			follows["key"] = Key(dir)
			fields["follows"], _ = json.Marshal(follows)
		}
	}
	// So has the planning chat that its goal comes from.
	var origin map[string]any
	if json.Unmarshal(fields["origin"], &origin) == nil {
		if dir, ok := origin["chat"].(string); ok {
			origin["key"] = Key(dir)
			fields["origin"], _ = json.Marshal(origin)
		}
	}
	return json.Marshal(fields)
}

// read is `forge run show` of a folder: an answer under Fresh old, or the one on its way, else a new one.
// The call outlives a caller that stops waiting, so the others waiting for it still get it.
func (m *Manager) read(ctx context.Context, dir string, logLines, events int) (json.RawMessage, error) {
	id := fmt.Sprintf("%s\x00%d\x00%d", dir, logLines, events)
	now := m.opts.Now()
	m.mu.Lock()
	s, ok := m.shown[id]
	if !ok || (!s.at.IsZero() && now.Sub(s.at) >= Fresh) {
		for other, old := range m.shown {
			if !old.at.IsZero() && now.Sub(old.at) >= Fresh {
				delete(m.shown, other)
			}
		}
		if m.shown == nil {
			m.shown = map[string]*shown{}
		}
		s = &shown{ready: make(chan struct{})}
		m.shown[id] = s
		m.mu.Unlock()
		go func() {
			body, err := m.opts.Show(context.WithoutCancel(ctx), dir, logLines, events)
			m.mu.Lock()
			s.body, s.err, s.at = body, err, m.opts.Now()
			if err != nil && m.shown[id] == s {
				delete(m.shown, id) // a failure is not kept: the next caller asks forge again
			}
			m.mu.Unlock()
			close(s.ready)
		}()
	} else {
		m.mu.Unlock()
	}
	select {
	case <-s.ready:
		return s.body, s.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// List is every plan the app started, newest first, each as `forge run show` says with no log; a plan
// forge cannot read says why in error. One whose run started says only that: Show has the rest. A plan
// whose folder is gone leaves the list.
func (m *Manager) List(ctx context.Context) []json.RawMessage {
	m.forgetGone()
	entries := m.Entries()
	out := make([]json.RawMessage, len(entries))
	var wg sync.WaitGroup
	slots := make(chan struct{}, 4)
	for i, e := range entries {
		if e.Started {
			out[i], _ = json.Marshal(map[string]any{"key": e.Key, "plan_dir": e.Dir, "state": "started", "app": true, "made": e.Made / 1000})
			continue
		}
		wg.Add(1)
		go func(i int, e Entry) {
			defer wg.Done()
			slots <- struct{}{}
			defer func() { <-slots }()
			body, err := m.show(ctx, e.Key, e.Dir, true, 0, 0)
			if err != nil {
				body, _ = json.Marshal(map[string]any{"key": e.Key, "plan_dir": e.Dir, "state": "unknown", "app": true,
					"made": e.Made / 1000, "error": err.Error()})
			}
			out[i] = body
		}(i, e)
	}
	wg.Wait()
	kept := out[:0]
	for _, body := range out {
		if body != nil {
			kept = append(kept, body)
		}
	}
	return kept
}

const (
	// followEvery: how often the plannings that go on are looked at, for the file that forge writes as one ends.
	followEvery = 2 * time.Second
	// askEvery: how often forge is asked about one that wrote none. Something may have ended it.
	askEvery = 30 * time.Second
	// tellFor: a planning that failed longer ago than this is not told any more.
	tellFor = 24 * time.Hour
)

// Follow watches the plannings that go on until ctx is done, and tells of each that ends without a plan: forge's run list
// has none of it.
func (m *Manager) Follow(ctx context.Context) {
	tick := time.NewTicker(followEvery)
	defer tick.Stop()
	asked := map[string]time.Time{}
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			m.follow(ctx, asked)
		}
	}
}

// follow looks at the plannings once. asked is when forge was last asked about each.
func (m *Manager) follow(ctx context.Context, asked map[string]time.Time) {
	for _, e := range m.Entries() {
		if e.Started || e.Ended {
			delete(asked, e.Key)
			continue
		}
		now := m.opts.Now()
		ended, wrote := modified(filepath.Join(e.Dir, "plan.done"))
		if now.Sub(asked[e.Key]) < askEvery && !(wrote && ended.After(asked[e.Key].Add(-time.Second))) {
			continue
		}
		asked[e.Key] = now
		body, err := m.Show(ctx, e.Key, 0, 0)
		var plan struct {
			State   string       `json:"state"`
			Goal    string       `json:"goal"`
			Repo    string       `json:"repo"`
			Repos   []paths.Repo `json:"repos"`
			Failure *struct {
				Text string `json:"text"`
			} `json:"failure"`
		}
		if err != nil || json.Unmarshal(body, &plan) != nil || plan.State == "planning" || plan.State == "" {
			continue
		}
		if !m.keep(e.Key, func(e *Entry) { e.Ended = true }) {
			continue
		}
		m.changed()
		if plan.State != "failed" && plan.State != "stopped" {
			continue
		}
		if !wrote { // nothing says when it ended: it wrote no more after this
			if ended, wrote = modified(filepath.Join(e.Dir, "plan.log")); !wrote {
				ended = now
			}
		}
		if now.Sub(ended) > tellFor {
			continue
		}
		failed := Failed{Key: e.Key, Goal: plan.Goal, Repo: paths.Where(plan.Repo, plan.Repos), At: ended}
		if plan.Failure != nil {
			failed.Why = plan.Failure.Text
		}
		m.opts.NoPlan(failed)
	}
}

// modified is when a file was last written, if it is there.
func modified(path string) (time.Time, bool) {
	info, err := os.Stat(path)
	if err != nil {
		return time.Time{}, false
	}
	return info.ModTime(), true
}

// Ended is told the end of every run.* command and of a triage's approvals (command.Plans): a plan that
// `forge run plan` made joins the list, and so does one an approval made; a discarded one leaves it. It
// answers the key of the plan the command made or acted on.
func (m *Manager) Ended(kind, key string, state command.State) string {
	if state.State != command.Done {
		return key
	}
	switch kind {
	case "run.plan", "run.next":
		var printed struct {
			PlanDir string `json:"plan_dir"`
		}
		if json.Unmarshal([]byte(stdout(state)), &printed) != nil || !filepath.IsAbs(printed.PlanDir) {
			return key
		}
		made := m.Remember(printed.PlanDir)
		m.forgetGone() // the one that it took the place of
		return made
	case "triage.apply":
		if dir := planDirOf(stdout(state)); dir != "" {
			return m.Remember(dir)
		}
	case "run.discard":
		m.Forget(key)
	case "run.start", "run.resume", "run.verify", "run.review", "run.integrate", "run.split", "run.split-stop":
		m.changed() // its state changed: the pages read it again
	}
	return key
}

// planDirOf is the folder of the plan an approval made, from what `forge findings apply --json` printed; ""
// for a proposal of another kind. It reads the line and not the whole answer, which holds the plan itself: of a
// long one the command kept only the end (command.MaxOutput), and the folder comes last.
func planDirOf(printed string) string {
	at := strings.LastIndex(printed, "\n  \"plan_dir\": ")
	if at < 0 {
		return ""
	}
	line, _, _ := strings.Cut(printed[at+len("\n  \"plan_dir\": "):], "\n")
	var dir string
	if json.Unmarshal([]byte(strings.TrimSuffix(strings.TrimSpace(line), ",")), &dir) != nil || !filepath.IsAbs(dir) {
		return ""
	}
	return dir
}

// stdout is what a command printed on its standard output.
func stdout(state command.State) string {
	var out strings.Builder
	for _, segment := range state.Output {
		if segment.Stream == "out" {
			out.WriteString(segment.Text)
		}
	}
	return out.String()
}
