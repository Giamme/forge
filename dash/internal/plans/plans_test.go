package plans

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
)

// fakeForge answers `forge run show` from what a test wrote in states, by folder.
type fakeForge struct {
	mu     sync.Mutex
	states map[string]string // dir → its JSON; missing: forge refuses
	asked  []string
}

func (f *fakeForge) show(_ context.Context, dir string, logLines, events int) (json.RawMessage, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.asked = append(f.asked, fmt.Sprintf("%s %d %d", filepath.Base(dir), logLines, events))
	body, ok := f.states[dir]
	if !ok {
		return nil, errors.New("forge run show: " + dir + " is not a plan dir")
	}
	return json.RawMessage(body), nil
}

type topics struct {
	mu     sync.Mutex
	counts map[string]int
}

func (t *topics) publish(topic string, _ any) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.counts[topic]++
}

func (t *topics) count(topic string) int {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.counts[topic]
}

func newManager(t *testing.T, file string, forge *fakeForge, runs map[string]command.Run) (*Manager, *topics) {
	t.Helper()
	seen := &topics{counts: map[string]int{}}
	var mu sync.Mutex
	clock := time.Unix(1_800_000_000, 0)
	m, _ := New(Options{
		File: file, Show: forge.show, Publish: seen.publish,
		// Each look at the clock is a second later, so no answer of forge serves twice.
		Now: func() time.Time { mu.Lock(); defer mu.Unlock(); clock = clock.Add(time.Second); return clock },
		Locate: func(_ context.Context, key string) (command.Run, error) {
			if run, ok := runs[key]; ok {
				return run, nil
			}
			return command.Run{}, command.ErrNoRun
		},
	})
	return m, seen
}

func mkdir(t *testing.T, parts ...string) string {
	t.Helper()
	dir := filepath.Join(parts...)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	return dir
}

func TestAPlansKeyIsForgeUIsKeyOfItsRealFolder(t *testing.T) {
	base := t.TempDir()
	real := mkdir(t, base, "plans", "shop-20261217-101500")
	resolved, err := filepath.EvalSymlinks(real)
	if err != nil {
		t.Fatal(err)
	}
	sum := sha1.Sum([]byte(resolved))
	if got, want := Key(real), hex.EncodeToString(sum[:])[:12]; got != want {
		t.Errorf("Key = %s, want %s (sha1 of the real path)", got, want)
	}
	link := filepath.Join(base, "link")
	if err := os.Symlink(filepath.Join(base, "plans"), link); err == nil {
		if Key(filepath.Join(link, "shop-20261217-101500")) != Key(real) {
			t.Errorf("a folder reached through a link has another key")
		}
	}
	if runtime.GOOS != "windows" {
		// As forge-ui computes it: hashlib.sha1(os.fsencode(os.path.realpath(p))).hexdigest()[:12]
		if got := Key("/nonexistent/forge/plan"); got != "c2aaa4ca14b0" {
			t.Errorf("Key of a path that does not exist = %s", got)
		}
	}
}

func TestTheListKeepsThePlansTheAppStartedNewestFirst(t *testing.T) {
	file := filepath.Join(t.TempDir(), "state", "plans.json")
	base := t.TempDir()
	m, seen := newManager(t, file, &fakeForge{}, nil)
	one, two := mkdir(t, base, "one"), mkdir(t, base, "two")
	k1 := m.Remember(one)
	k2 := m.Remember(two)
	if k1 == k2 || k1 != Key(one) {
		t.Fatalf("keys %s %s", k1, k2)
	}
	m.Remember(one) // again: it moves to the top, once
	entries := m.Entries()
	if len(entries) != 2 || entries[0].Key != k1 || entries[1].Key != k2 || entries[0].Made <= entries[1].Made {
		t.Errorf("entries %+v, want one then two", entries)
	}
	if seen.count(Topic) != 3 {
		t.Errorf("published %d times, want once a change", seen.count(Topic))
	}
	// The list is in the file: a new app reads it back.
	again, _ := newManager(t, file, &fakeForge{}, nil)
	if got := again.Entries(); len(got) != 2 || got[0] != entries[0] || got[1] != entries[1] {
		t.Errorf("read back %+v, want %+v", got, entries)
	}
	m.Forget(k1)
	m.Forget("nothing")
	if got := m.Entries(); len(got) != 1 || got[0].Key != k2 || seen.count(Topic) != 4 {
		t.Errorf("after forget: %+v (%d publishes)", got, seen.count(Topic))
	}
	for i := 0; i < Kept+5; i++ {
		m.Remember(mkdir(t, base, fmt.Sprintf("p%02d", i)))
	}
	if got := m.Entries(); len(got) != Kept || got[0].Dir != filepath.Join(base, fmt.Sprintf("p%02d", Kept+4)) {
		t.Errorf("kept %d, newest %s", len(got), got[0].Dir)
	}
}

func TestAPlanIsFoundInTheListElseInForgesRunList(t *testing.T) {
	base := t.TempDir()
	mine, theirs := mkdir(t, base, "mine"), mkdir(t, base, "theirs")
	forge := &fakeForge{states: map[string]string{
		mine:   `{"plan_dir":"` + filepath.ToSlash(mine) + `","state":"planning","made":1800000000}`,
		theirs: `{"plan_dir":"theirs","state":"waiting","made":null,"tasks":[]}`,
	}}
	runs := map[string]command.Run{
		"aaaaaaaaaaaa": {Key: "aaaaaaaaaaaa", Dir: theirs, Kind: "plan"},
		"bbbbbbbbbbbb": {Key: "bbbbbbbbbbbb", Dir: base, Kind: "solo"},
	}
	m, _ := newManager(t, "", forge, runs)
	key := m.Remember(mine)
	for _, c := range []struct {
		key, dir string
		app      bool
	}{{key, mine, true}, {"aaaaaaaaaaaa", theirs, false}} {
		dir, err := m.Dir(context.Background(), c.key)
		if err != nil || dir != c.dir {
			t.Errorf("Dir(%s) = %q, %v", c.key, dir, err)
		}
		body, err := m.Show(context.Background(), c.key, 40, 30)
		if err != nil {
			t.Fatalf("Show(%s): %v", c.key, err)
		}
		var shown struct {
			Key   string `json:"key"`
			App   bool   `json:"app"`
			State string `json:"state"`
		}
		if json.Unmarshal(body, &shown) != nil || shown.Key != c.key || shown.App != c.app || shown.State == "" {
			t.Errorf("Show(%s) = %s", c.key, body)
		}
	}
	for _, unknown := range []string{"bbbbbbbbbbbb", "cccccccccccc"} {
		if _, err := m.Dir(context.Background(), unknown); !errors.Is(err, ErrUnknown) || !errors.Is(err, command.ErrNoRun) {
			t.Errorf("Dir(%s): %v, want ErrUnknown (a solo run is no plan)", unknown, err)
		}
	}
	if got := strings.Join(forge.asked, ","); got != "mine 40 30,theirs 40 30" {
		t.Errorf("forge was asked %s", got)
	}
	// A plan whose folder is gone is not known any more, and leaves the list.
	if err := os.RemoveAll(mine); err != nil {
		t.Fatal(err)
	}
	if _, err := m.Show(context.Background(), key, 0, 0); !errors.Is(err, ErrUnknown) || len(m.Entries()) != 0 {
		t.Errorf("a gone plan: %v, entries %+v", err, m.Entries())
	}
}

func TestAPlanThatGoesOnFromAnotherNamesItsPage(t *testing.T) {
	base := t.TempDir()
	first, second := mkdir(t, base, "first"), mkdir(t, base, "second")
	said, _ := json.Marshal(map[string]any{"state": "waiting", "follows": map[string]any{"plan_dir": first, "goal": "Paginate", "stage": 2}})
	m, _ := newManager(t, "", &fakeForge{states: map[string]string{first: `{"state":"waiting","follows":null}`, second: string(said)}}, nil)
	for dir, want := range map[string]string{
		first:  `null`,
		second: fmt.Sprintf(`{"goal":"Paginate","key":%q,"plan_dir":%s,"stage":2}`, Key(first), quoted(first)),
	} {
		var shown struct {
			Follows json.RawMessage `json:"follows"`
		}
		body, err := m.Show(context.Background(), m.Remember(dir), 0, 0)
		if err != nil || json.Unmarshal(body, &shown) != nil || string(shown.Follows) != want {
			t.Errorf("%s follows %s (%v), want %s", filepath.Base(dir), shown.Follows, err, want)
		}
	}
}

func TestAPlanNamesTheChatItComesFrom(t *testing.T) {
	base := t.TempDir()
	chat, planned, session := mkdir(t, base, "chat"), mkdir(t, base, "planned"), mkdir(t, base, "session")
	said, _ := json.Marshal(map[string]any{"state": "waiting", "origin": map[string]any{"kind": "chat", "chat": chat, "message": 4}})
	m, _ := newManager(t, "", &fakeForge{states: map[string]string{
		planned: string(said), session: `{"state":"waiting","origin":{"kind":"session","harness":"claude"}}`}}, nil)
	for dir, want := range map[string]string{
		planned: fmt.Sprintf(`{"chat":%s,"key":%q,"kind":"chat","message":4}`, quoted(chat), Key(chat)),
		session: `{"kind":"session","harness":"claude"}`,
	} {
		var shown struct {
			Origin json.RawMessage `json:"origin"`
		}
		body, err := m.Show(context.Background(), m.Remember(dir), 0, 0)
		if err != nil || json.Unmarshal(body, &shown) != nil || string(shown.Origin) != want {
			t.Errorf("%s comes from %s (%v), want %s", filepath.Base(dir), shown.Origin, err, want)
		}
	}
}

func quoted(text string) string {
	body, _ := json.Marshal(text)
	return string(body)
}

func TestTheListShowsEachPlanAndSaysWhyForgeCouldNotReadOne(t *testing.T) {
	base := t.TempDir()
	good, bad, gone := mkdir(t, base, "good"), mkdir(t, base, "bad"), mkdir(t, base, "gone")
	forge := &fakeForge{states: map[string]string{good: `{"plan_dir":"good","state":"waiting","made":1}`}}
	m, _ := newManager(t, "", forge, nil)
	m.Remember(gone)
	m.Remember(bad)
	m.Remember(good)
	if err := os.RemoveAll(gone); err != nil {
		t.Fatal(err)
	}
	list := m.List(context.Background())
	if len(list) != 2 {
		t.Fatalf("listed %d plans: %s", len(list), list)
	}
	var first, second map[string]any
	_ = json.Unmarshal(list[0], &first)
	_ = json.Unmarshal(list[1], &second)
	if first["state"] != "waiting" || first["key"] != Key(good) || first["app"] != true {
		t.Errorf("first %v", first)
	}
	if second["state"] != "unknown" || !strings.Contains(fmt.Sprint(second["error"]), "is not a plan dir") || second["key"] != Key(bad) {
		t.Errorf("second %v", second)
	}
	if len(m.Entries()) != 2 {
		t.Errorf("the gone plan stayed: %+v", m.Entries())
	}
	if got := strings.Join(forge.asked, ","); !strings.Contains(got, "good 0 0") {
		t.Errorf("the list asked %s, want no log and no events", got)
	}
}

func TestTheListAsksForgeNoMoreAboutAPlanThatStarted(t *testing.T) {
	base := t.TempDir()
	file := filepath.Join(base, "state", "plans.json")
	ran, waits := mkdir(t, base, "ran"), mkdir(t, base, "waits")
	forge := &fakeForge{states: map[string]string{
		ran:   `{"plan_dir":"ran", "state": "waiting", "goal":"Paginate the search"}`,
		waits: `{"plan_dir":"waits","state":"waiting"}`,
	}}
	m, _ := newManager(t, file, forge, nil)
	m.Remember(ran)
	m.Remember(waits)
	states := func(m *Manager) string {
		var out []string
		for _, body := range m.List(context.Background()) {
			var plan struct{ Key, State string }
			_ = json.Unmarshal(body, &plan)
			out = append(out, plan.Key+" "+plan.State)
		}
		return strings.Join(out, ", ")
	}
	want := Key(waits) + " waiting, " + Key(ran) + " waiting"
	if got := states(m); got != want {
		t.Fatalf("listed %s, want %s", got, want)
	}
	forge.states[ran] = `{"plan_dir":"ran", "state": "started", "goal":"Paginate the search"}`
	want = Key(waits) + " waiting, " + Key(ran) + " started"
	if got := states(m); got != want {
		t.Fatalf("listed %s, want %s", got, want)
	}

	// Known now, over a restart of the app too: only the plan that waits costs a forge call.
	next, _ := New(Options{File: file, Show: forge.show})
	for name, m := range map[string]*Manager{"the same app": m, "the next one": next} {
		forge.asked = nil
		if got := states(m); got != want {
			t.Errorf("%s listed %s, want %s", name, got, want)
		}
		if got := strings.Join(forge.asked, ", "); got != "waits 0 0" {
			t.Errorf("%s asked forge about %s, want the plan that waits alone", name, got)
		}
	}

	// Its own view still asks: it says what became of the run.
	body, err := m.Show(context.Background(), Key(ran), 40, 60)
	if err != nil || !strings.Contains(string(body), "Paginate the search") {
		t.Errorf("Show: %s, %v", body, err)
	}
}

func TestTheEndOfACommandUpdatesTheList(t *testing.T) {
	base := t.TempDir()
	made := mkdir(t, base, "shop-20261217-101500")
	m, seen := newManager(t, "", &fakeForge{}, nil)
	printed := func(text string) command.State {
		return command.State{State: command.Done, Output: []command.Segment{
			{Stream: "err", Text: "forge: planning\n"}, {Stream: "out", Text: text}}}
	}
	body, _ := json.Marshal(map[string]string{"plan_dir": made, "state": "planning"})
	key := m.Ended("run.plan", "", printed(string(body)))
	if key != Key(made) || len(m.Entries()) != 1 || m.Entries()[0].Dir != made {
		t.Fatalf("run.plan made %q, entries %+v", key, m.Entries())
	}
	failed := printed(string(body))
	failed.State = command.Failed
	if got := m.Ended("run.plan", "", failed); got != "" {
		t.Errorf("a failed plan command made %q", got)
	}
	if got := m.Ended("run.plan", "", printed("not json")); got != "" || len(m.Entries()) != 1 {
		t.Errorf("an answer with no plan dir made %q", got)
	}
	// The next stage is asked for on the plan before it, and is a plan of its own.
	stage := mkdir(t, base, "shop-20261217-121500")
	body, _ = json.Marshal(map[string]string{"plan_dir": stage, "state": "planning"})
	if got := m.Ended("run.next", key, printed(string(body))); got != Key(stage) || len(m.Entries()) != 2 {
		t.Errorf("run.next made %q, entries %+v", got, m.Entries())
	}
	m.Forget(Key(stage))
	// A plan that a triage proposed joins the list once it is approved. Its answer holds the plan itself, so the end
	// of a long one is what is left of it.
	approved := mkdir(t, base, "triage-1-p5")
	dir, _ := json.Marshal(approved)
	answer := "{\n  \"proposal\": {\n    \"id\": \"p5\",\n    \"plan_dir\": \"/not/this/one\"\n  },\n  \"changed\": [],\n" +
		"  \"plan_dir\": " + string(dir) + ",\n  \"next\": \"forge run start\"\n}\n"
	for name, text := range map[string]string{"whole": answer, "the end of it": answer[40:], "of Windows": strings.ReplaceAll(answer, "\n", "\r\n")} {
		m.Forget(Key(approved))
		if got := m.Ended("triage.apply", "", printed(text)); got != Key(approved) || len(m.Entries()) != 2 || m.Entries()[0].Dir != approved {
			t.Errorf("%s: triage.apply made %q, entries %+v", name, got, m.Entries())
		}
	}
	m.Forget(Key(approved))
	for _, text := range []string{"{\n  \"proposal\": {},\n  \"changed\": [\"0a1b2c3d4e5f\"]\n}\n", "{\n  \"plan_dir\": \"plans/x\"\n}", "{\n  \"plan_dir\": 7\n}", ""} {
		if got := m.Ended("triage.apply", "", printed(text)); got != "" || len(m.Entries()) != 1 {
			t.Errorf("an approval that made no plan answered %q for %q", got, text)
		}
	}

	before := seen.count(Topic)
	if got := m.Ended("run.start", key, printed("{}")); got != key || seen.count(Topic) != before+1 {
		t.Errorf("run.start: %q, %d publishes", got, seen.count(Topic)-before)
	}
	if got := m.Ended("run.discard", key, printed("{}")); got != key || len(m.Entries()) != 0 {
		t.Errorf("run.discard kept %+v", m.Entries())
	}
}

func TestPagesThatAskForOnePlanShareOneForgeCallForASecond(t *testing.T) {
	dir := mkdir(t, t.TempDir(), "plan")
	var mu sync.Mutex
	clock := time.Unix(1_800_000_000, 0)
	now := func() time.Time { mu.Lock(); defer mu.Unlock(); return clock }
	later := func(d time.Duration) { mu.Lock(); defer mu.Unlock(); clock = clock.Add(d) }
	calls := make(chan string, 16)
	gate := make(chan struct{}, 16) // one token lets one forge call answer
	fail := false
	m, _ := New(Options{
		Now: now,
		Show: func(_ context.Context, d string, logLines, events int) (json.RawMessage, error) {
			calls <- fmt.Sprintf("%d %d", logLines, events)
			<-gate
			mu.Lock()
			failing := fail
			mu.Unlock()
			if failing {
				return nil, errors.New("forge run show: no")
			}
			body, _ := json.Marshal(map[string]string{"plan_dir": d, "state": "planning"})
			return body, nil
		},
	})
	key := m.Remember(dir)
	count := func() int { return len(calls) }
	show := func(ctx context.Context, logLines int) error {
		_, err := m.Show(ctx, key, logLines, 60)
		return err
	}

	// One page waits for forge and gives up; another asks meanwhile: both wait for the one call, which
	// goes on for the one still waiting.
	ctx, cancel := context.WithCancel(context.Background())
	first := make(chan error, 1)
	go func() { first <- show(ctx, 40) }()
	for count() == 0 {
		time.Sleep(time.Millisecond)
	}
	second := make(chan error, 1)
	go func() { second <- show(context.Background(), 40) }()
	cancel()
	if err := <-first; !errors.Is(err, context.Canceled) {
		t.Fatalf("the page that gave up: %v", err)
	}
	gate <- struct{}{}
	if err := <-second; err != nil {
		t.Fatal(err)
	}
	if count() != 1 {
		t.Fatalf("forge was called %d times, want 1", count())
	}

	// The answer serves the same question for a second; another size is another question. (A token is
	// in the gate in case forge is called after all, so the test fails instead of hanging.)
	gate <- struct{}{}
	if err := show(context.Background(), 40); err != nil || count() != 1 {
		t.Fatalf("within the second: err %v, %d calls", err, count())
	}
	<-gate
	gate <- struct{}{}
	if err := show(context.Background(), 0); err != nil || count() != 2 {
		t.Fatalf("another size: err %v, %d calls", err, count())
	}
	later(Fresh)
	gate <- struct{}{}
	if err := show(context.Background(), 40); err != nil || count() != 3 {
		t.Fatalf("a second later: err %v, %d calls", err, count())
	}

	// A change the app makes drops what it kept.
	m.Ended("run.start", key, command.State{State: command.Done})
	gate <- struct{}{}
	if err := show(context.Background(), 40); err != nil || count() != 4 {
		t.Fatalf("after a change: err %v, %d calls", err, count())
	}

	// A failure is not kept.
	later(Fresh)
	mu.Lock()
	fail = true
	mu.Unlock()
	gate <- struct{}{}
	if err := show(context.Background(), 40); err == nil {
		t.Fatal("forge's failure was not told")
	}
	mu.Lock()
	fail = false
	mu.Unlock()
	gate <- struct{}{}
	if err := show(context.Background(), 40); err != nil || count() != 6 {
		t.Fatalf("after a failure: err %v, %d calls", err, count())
	}
}

func TestABrokenListOfPlansGoesAsideAndTheAppStarts(t *testing.T) {
	file := filepath.Join(t.TempDir(), "plans.json")
	if err := os.WriteFile(file, make([]byte, 512), 0o600); err != nil { // what a power cut can leave
		t.Fatal(err)
	}
	m, note := New(Options{File: file})
	if aside, _ := fs.Glob(os.DirFS(filepath.Dir(file)), filepath.Base(file)+".broken-*"); len(aside) != 1 || !strings.Contains(note, aside[0]) {
		t.Fatalf("aside %v, and it says %q", aside, note)
	}
	dir := t.TempDir()
	m.Remember(dir)
	again, note := New(Options{File: file})
	if got := again.Entries(); note != "" || len(got) != 1 || got[0].Dir != dir {
		t.Fatalf("after it: %v, %q", got, note)
	}
}

// A planning ends in the background, and forge's run list has none of it when no plan came: the app watches for it.
func TestAPlanningThatEndsWithoutAPlanIsToldOnce(t *testing.T) {
	base := t.TempDir()
	file := filepath.Join(base, "state", "plans.json")
	clock := time.Now().Truncate(time.Second)
	forge := &fakeForge{states: map[string]string{}}
	var told []Failed
	var gone []string
	seen := &topics{counts: map[string]int{}}
	open := func() *Manager {
		m, _ := New(Options{File: file, Show: forge.show, Publish: seen.publish, Now: func() time.Time { return clock },
			NoPlan: func(f Failed) { told = append(told, f) }, Gone: func(key string) { gone = append(gone, key) }})
		return m
	}
	m := open()
	asked := map[string]time.Time{}
	pass := func(d time.Duration) {
		clock = clock.Add(d)
		m.follow(context.Background(), asked)
	}
	is := func(dir, state, text string) {
		body, _ := json.Marshal(map[string]any{"plan_dir": dir, "state": state, "goal": "Orders", "repo": "/src/shop", "failure": map[string]any{"text": text}})
		forge.states[dir] = string(body)
	}
	done := func(dir, name string, at time.Time) {
		t.Helper()
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte("4\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(path, at, at); err != nil {
			t.Fatal(err)
		}
	}
	bad, good, killed := mkdir(t, base, "bad"), mkdir(t, base, "good"), mkdir(t, base, "killed")
	for _, dir := range []string{bad, good, killed} {
		is(dir, "planning", "")
		m.Remember(dir)
	}
	pass(followEvery)
	pass(followEvery)
	if len(forge.asked) != 3 || len(told) != 0 || m.Planning() != 3 {
		t.Fatalf("each is asked about once while it goes on: %v, %+v, %d in the making", forge.asked, told, m.Planning())
	}

	// forge writes that two of them ended.
	is(bad, "failed", "Claude's usage limit is reached.")
	is(good, "waiting", "")
	done(bad, "plan.done", clock)
	done(good, "plan.done", clock)
	news := seen.count(Topic)
	pass(followEvery)
	want := Failed{Key: Key(bad), Goal: "Orders", Repo: "/src/shop", Why: "Claude's usage limit is reached.", At: clock.Add(-followEvery)}
	if len(told) != 1 || !told[0].At.Equal(want.At) || told[0].Key != want.Key || told[0].Goal != want.Goal || told[0].Repo != want.Repo || told[0].Why != want.Why {
		t.Fatalf("told %+v, want %+v", told, want)
	}
	if seen.count(Topic) != news+2 || len(forge.asked) != 5 {
		t.Errorf("the pages read the two again: %d times, %v", seen.count(Topic)-news, forge.asked)
	}

	// Something ended the third, and nothing says so: forge is asked after a while. Its log says when.
	is(killed, "stopped", "The planning was stopped.")
	forge.states[killed] = strings.Replace(forge.states[killed], `"repo":"/src/shop"`, `"repo":"/src/web","repos":[{"name":"web","path":"/src/web"},{"name":"api","path":"/src/api"}]`, 1)
	done(killed, "plan.log", clock)
	last := clock
	pass(askEvery / 3)
	if len(told) != 1 {
		t.Fatalf("asked too often: %+v", told)
	}
	pass(askEvery)
	if len(told) != 2 || told[1].Key != Key(killed) || told[1].Repo != "web + api" || !told[1].At.Equal(last) || m.Planning() != 0 {
		t.Fatalf("%+v, %d in the making", told, m.Planning())
	}

	// Nothing is told twice, not by an app that starts again either.
	m = open()
	asked = map[string]time.Time{}
	n := len(forge.asked)
	pass(time.Hour)
	if len(told) != 2 || len(forge.asked) != n {
		t.Fatalf("again: %+v, %v", told, forge.asked[n:])
	}

	// One that failed days ago, while the app was closed, is no news any more. An hour ago is.
	old, late := mkdir(t, base, "old"), mkdir(t, base, "late")
	for dir, ago := range map[string]time.Duration{old: 25 * time.Hour, late: time.Hour} {
		is(dir, "failed", "No.")
		done(dir, "plan.done", clock.Add(-ago))
		m.Remember(dir)
	}
	pass(followEvery)
	if len(told) != 3 || told[2].Key != Key(late) {
		t.Fatalf("%+v", told)
	}

	// Another plan takes the place of the one that failed: whoever told of it hears that it went.
	key := Key(bad) // while its folder has a real path
	if err := os.RemoveAll(bad); err != nil {
		t.Fatal(err)
	}
	again := mkdir(t, base, "again")
	body, _ := json.Marshal(map[string]string{"plan_dir": again, "state": "planning"})
	m.Ended("run.plan", "", command.State{State: command.Done, Output: []command.Segment{{Stream: "out", Text: string(body)}}})
	if len(gone) != 1 || gone[0] != key {
		t.Fatalf("gone %v, want %s", gone, key)
	}
}

func TestFollowEndsWithTheApp(t *testing.T) {
	m, _ := newManager(t, "", &fakeForge{}, nil)
	ctx, cancel := context.WithCancel(context.Background())
	over := make(chan struct{})
	go func() { m.Follow(ctx); close(over) }()
	cancel()
	select {
	case <-over:
	case <-time.After(10 * time.Second):
		t.Fatal("it goes on after its app")
	}
}
