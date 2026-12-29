package command

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeHarnesses plans the steps a test gives it and says the harness is used while uses is not empty.
type fakeHarnesses struct {
	mu    sync.Mutex
	plan  Plan
	err   error
	uses  []string
	asked []string
	ended []State
}

func (f *fakeHarnesses) Plan(kind, harness, channel string) (Plan, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.asked = append(f.asked, kind+" "+harness+" "+channel)
	return f.plan, f.err
}

func (f *fakeHarnesses) InUse(context.Context, string) ([]string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.uses...), nil
}

func (f *fakeHarnesses) Ended(_, _ string, state State) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.ended = append(f.ended, state)
}

// endedStates waits a moment for the runner to tell a command's end: it does so after its last state.
func (f *fakeHarnesses) endedStates(want int) []State {
	deadline := time.Now().Add(5 * time.Second)
	for {
		f.mu.Lock()
		ended := append([]State(nil), f.ended...)
		f.mu.Unlock()
		if len(ended) >= want || time.Now().After(deadline) {
			return ended
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func (f *fakeHarnesses) plans() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.asked...)
}

func (f *fakeHarnesses) setUses(uses ...string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.uses = uses
}

// fakeStep is a step that runs the test binary as a fake program in mode.
func fakeStep(t *testing.T, mode, line string) Step {
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	return Step{Argv: []string{exe, line}, Line: line, Env: []string{"FAKE_FORGE=" + mode}}
}

func newHarnessRunner(t *testing.T, fake *fakeHarnesses) *harness {
	return newHarness(t, "echo", func(o *Options) {
		o.Harnesses = fake
		o.Idle = 20 * time.Millisecond
	})
}

// settled waits for a command to leave Prepared, Waiting and Running.
func (h *harness) settled(id string) State {
	h.t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		state, _ := h.runner.Get(id)
		if state.State != Prepared && state.State != Waiting && state.State != Running {
			return state
		}
		time.Sleep(10 * time.Millisecond)
	}
	h.t.Fatalf("command %s did not end", id)
	return State{}
}

func TestAnUpdateRunsItsStepsInOrderAndForgeLast(t *testing.T) {
	fake := &fakeHarnesses{}
	h := newHarnessRunner(t, fake)
	fake.plan = Plan{Lock: "harness:codex", WaitIdle: true, Timeout: time.Minute, Steps: []Step{
		fakeStep(t, "echo", "npm install -g @openai/codex@latest"),
		fakeStep(t, "echo", "codex --version"),
		{Argv: []string{"doctor"}, Forge: true, Check: true},
	}}
	state := h.prepare(`{"kind":"harness.update","harness":"codex"}`)
	if state.Line != "npm install -g @openai/codex@latest\ncodex --version\nforge doctor" ||
		state.Copy != "npm install -g @openai/codex@latest && codex --version && forge doctor" ||
		len(state.Steps) != 3 || state.Harness != "codex" {
		t.Fatalf("prepared %+v", state)
	}
	if asked := fake.plans(); asked[0] != "harness.update codex " {
		t.Errorf("planned %q", asked)
	}
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	done := h.settled(state.ID)
	if done.State != Done || done.Exit == nil || *done.Exit != 0 || done.Step != 2 {
		t.Fatalf("state %s, exit %v, step %d: %+v", done.State, done.Exit, done.Step, done.Output)
	}
	var steps []string
	for _, s := range done.Output {
		if s.Stream == "step" {
			steps = append(steps, s.Text)
		}
	}
	if strings.Join(steps, "|") != "codex --version|forge doctor" {
		t.Errorf("step marks %q", steps)
	}
	if !strings.Contains(text(done), `"args":["doctor"]`) {
		t.Errorf("forge doctor ran through forge's program: %s", text(done))
	}
	if ended := fake.endedStates(1); len(ended) != 1 || ended[0].State != Done {
		t.Errorf("told %+v", ended)
	}
}

func TestAFailingStepEndsTheUpdateButACheckDoesNot(t *testing.T) {
	fake := &fakeHarnesses{}
	h := newHarnessRunner(t, fake)
	fake.plan = Plan{Timeout: time.Minute, Steps: []Step{
		fakeStep(t, "fail", "npm install -g @openai/codex@latest"),
		fakeStep(t, "echo", "codex --version"),
	}}
	failed := h.prepare(`{"kind":"harness.update","harness":"codex"}`)
	if _, err := h.runner.Start(failed.ID); err != nil {
		t.Fatal(err)
	}
	done := h.settled(failed.ID)
	if done.State != Failed || done.Exit == nil || *done.Exit != 3 || done.Step != 0 || strings.Contains(text(done), "--version") {
		t.Errorf("a failed first step: %s exit %v step %d %q", done.State, done.Exit, done.Step, text(done))
	}

	check := fakeStep(t, "fail", "forge doctor")
	check.Check = true
	fake.plan = Plan{Timeout: time.Minute, Steps: []Step{fakeStep(t, "echo", "codex --version"), check}}
	checked := h.prepare(`{"kind":"harness.update","harness":"codex"}`)
	if _, err := h.runner.Start(checked.ID); err != nil {
		t.Fatal(err)
	}
	if done := h.settled(checked.ID); done.State != Done || *done.Exit != 0 || !strings.Contains(text(done), "nothing to retry") {
		t.Errorf("a check that exits 3: %s exit %v", done.State, *done.Exit)
	}
}

// watched is a Guard that keeps what it is told.
type watched struct {
	mu   sync.Mutex
	told []string
}

func (w *watched) tell(what string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.told = append(w.told, what)
}

func (w *watched) Begins() { w.tell("begins") }

func (w *watched) Runs(pid int) { w.tell(fmt.Sprintf("runs %t", pid > 0)) }

func (w *watched) Ends(well bool) string {
	w.tell(fmt.Sprintf("ends %t", well))
	if well {
		return ""
	}
	return "0.178.0 is back in its place"
}

func (w *watched) all() string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return strings.Join(w.told, ", ")
}

func TestAStepThatCouldLeaveSomethingHalfDoneIsLookedAfter(t *testing.T) {
	fake := &fakeHarnesses{}
	h := newHarnessRunner(t, fake)
	start := func(mode string, timeout time.Duration) (*watched, State) {
		t.Helper()
		guard := &watched{}
		step := fakeStep(t, mode, "npm install -g @openai/codex@latest")
		if mode == "" {
			step.Argv = []string{t.TempDir() + "/no-such-npm"}
		}
		step.Guard = guard
		fake.plan = Plan{Timeout: timeout, Steps: []Step{step, fakeStep(t, "echo", "codex --version")}}
		update := h.prepare(`{"kind":"harness.update","harness":"codex"}`)
		if _, err := h.runner.Start(update.ID); err != nil {
			t.Fatal(err)
		}
		return guard, update
	}
	for _, tc := range []struct{ mode, told, state, detail string }{
		{"echo", "begins, runs true, ends true", Done, ""},
		{"fail", "begins, runs true, ends false", Failed, "0.178.0 is back in its place"},
		{"", "begins, ends false", Error, "cannot run"},
	} {
		guard, update := start(tc.mode, time.Minute)
		if done := h.settled(update.ID); done.State != tc.state || !strings.HasPrefix(done.Detail, tc.detail) || guard.all() != tc.told {
			t.Errorf("a step that does %q: %s %q, and its guard was told %q: want %s %q, and %q", tc.mode, done.State, done.Detail,
				guard.all(), tc.state, tc.detail, tc.told)
		}
	}
	guard, late := start("sleep", 300*time.Millisecond)
	if done := h.settled(late.ID); done.State != Timeout || !strings.Contains(done.Detail, "was stopped; 0.178.0 is back in its place") {
		t.Errorf("one that takes too long: %s %q", done.State, done.Detail)
	}
	if guard.all() != "begins, runs true, ends false" {
		t.Errorf("the guard of one that takes too long was told %q", guard.all())
	}
	_, last := start("sleep", time.Minute)
	h.runner.Close()
	if done, _ := h.runner.Get(last.ID); done.Detail != "the app stopped while it ran; 0.178.0 is back in its place" {
		t.Errorf("one that the app's end cut off: %q", done.Detail)
	}
}

func TestNoUpdateStartsWhileItsHarnessIsInUse(t *testing.T) {
	fake := &fakeHarnesses{uses: []string{"codex · catalog-service"}}
	h := newHarnessRunner(t, fake)
	h.mark = ""
	mark := t.TempDir() + "/ran"
	step := fakeStep(t, "echo", "npm install -g @openai/codex@latest")
	step.Env = append(step.Env, "FAKE_MARK="+mark)
	fake.plan = Plan{Lock: "harness:codex", WaitIdle: true, Timeout: time.Minute, Steps: []Step{step}}

	refused := h.prepare(`{"kind":"harness.update","harness":"codex"}`)
	_, err := h.runner.Start(refused.ID)
	var inUse *InUse
	if !errors.As(err, &inUse) || inUse.Uses[0] != "codex · catalog-service" {
		t.Fatalf("Start while in use: %v", err)
	}

	state, err := h.runner.StartWhenIdle(refused.ID)
	if err != nil || state.State != Waiting || len(state.WaitsFor) != 1 {
		t.Fatalf("StartWhenIdle while in use: %+v, %v", state, err)
	}
	time.Sleep(100 * time.Millisecond)
	if _, err := os.Stat(mark); err == nil {
		t.Fatal("the update ran while its harness was in use")
	}
	fake.setUses() // the session ended
	done := h.settled(refused.ID)
	if done.State != Done {
		t.Fatalf("after the session ended: %s %q", done.State, done.Detail)
	}
	if _, err := os.Stat(mark); err != nil {
		t.Error("the update ran once nothing used its harness")
	}
}

func TestTheAppKnowsWhichHarnessItIsChanging(t *testing.T) {
	fake := &fakeHarnesses{}
	h := newHarnessRunner(t, fake)
	fake.plan = Plan{Timeout: time.Minute, Steps: []Step{fakeStep(t, "sleep", "codex update")}}
	update := h.prepare(`{"kind":"harness.update","harness":"codex"}`)
	if h.runner.Changing("codex") {
		t.Error("nobody has said yes to it yet")
	}
	if _, err := h.runner.Start(update.ID); err != nil {
		t.Fatal(err)
	}
	if !h.runner.Changing("codex") || h.runner.Changing("claude") {
		t.Error("codex is being updated, and claude is not")
	}
	h.runner.Close()
	if h.runner.Changing("codex") {
		t.Error("it is over")
	}
}

func TestAWaitingUpdateCanBeCancelledAndStopsWithTheApp(t *testing.T) {
	fake := &fakeHarnesses{uses: []string{"docs · dwarf"}}
	h := newHarnessRunner(t, fake)
	fake.plan = Plan{WaitIdle: true, Timeout: time.Minute, Steps: []Step{fakeStep(t, "echo", "codex update")}}

	first := h.prepare(`{"kind":"harness.update","harness":"codex"}`)
	if _, err := h.runner.StartWhenIdle(first.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := h.runner.Cancel(first.ID); err != nil {
		t.Fatal(err)
	}
	if done := h.settled(first.ID); done.State != Stopped || done.Detail != "cancelled before it ran" || done.Exit != nil {
		t.Errorf("cancelled: %+v", done)
	}
	if _, err := h.runner.Cancel(first.ID); !errors.Is(err, ErrNotWaiting) {
		t.Errorf("a second cancel: %v", err)
	}

	second := h.prepare(`{"kind":"harness.update","harness":"codex"}`)
	if _, err := h.runner.StartWhenIdle(second.ID); err != nil {
		t.Fatal(err)
	}
	if at := h.runner.AtWork(); len(at) != 1 || at[0] != second.Line { // not the one that was cancelled
		t.Errorf("at work are %q", at)
	}
	if h.runner.Changing("codex") {
		t.Error("an update that waits changes the harness")
	}
	h.runner.Close()
	if state, _ := h.runner.Get(second.ID); state.State != Stopped || state.Detail != "the app stopped before it ran" {
		t.Errorf("after Close: %+v", state)
	}
	if len(h.log.Recent()) != 2 {
		t.Errorf("both are in the log: %+v", h.log.Recent())
	}
}

func TestAHarnessRequestIsCheckedBeforeItIsPlanned(t *testing.T) {
	fake := &fakeHarnesses{plan: Plan{Steps: []Step{{Argv: []string{"x"}}}}}
	h := newHarnessRunner(t, fake)
	for _, body := range []string{
		`{"kind":"harness.update"}`,
		`{"kind":"harness.install","harness":"codex"}`,
		`{"kind":"harness.update","harness":"codex","run":"p1"}`,
		`{"kind":"harness.unknown","harness":"codex"}`,
	} {
		var bad *Invalid
		if _, err := h.runner.Prepare(context.Background(), []byte(body)); !errors.As(err, &bad) {
			t.Errorf("%s: %v, want Invalid", body, err)
		}
	}
	if asked := fake.plans(); len(asked) != 0 {
		t.Errorf("planned %q", asked)
	}
	fake.plan = Plan{}
	if _, err := h.runner.Prepare(context.Background(), []byte(`{"kind":"harness.link"}`)); err == nil {
		t.Error("a plan with no step prepares nothing")
	}
	none := newHarness(t, "echo")
	var missing *Unavailable
	if _, err := none.runner.Prepare(context.Background(), []byte(`{"kind":"harness.link"}`)); !errors.As(err, &missing) {
		t.Errorf("without harnesses: %v", err)
	}
}
