package command

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
	"unicode/utf8"
)

// The test binary is also the fake forge the runner starts: with FAKE_FORGE set it does what that
// says, before the testing package reads any flag.
func TestMain(m *testing.M) {
	if mode := os.Getenv("FAKE_FORGE"); mode != "" {
		os.Exit(fakeForge(mode))
	}
	os.Exit(m.Run())
}

// fakeForge prints what it was given as one JSON object (its arguments and its standard input), or
// behaves as the mode says.
func fakeForge(mode string) int {
	input, _ := io.ReadAll(os.Stdin)
	if mark := os.Getenv("FAKE_MARK"); mark != "" {
		_ = os.WriteFile(mark, []byte("ran"), 0o600)
	}
	switch mode {
	case "fail":
		fmt.Fprintln(os.Stdout, "checking the plan")
		fmt.Fprintln(os.Stderr, "forge control: task t1 is MERGED: nothing to retry")
		return 3
	case "sleep":
		fmt.Println("started")
		time.Sleep(time.Minute)
		return 0
	case "steps":
		fmt.Println("first")
		time.Sleep(400 * time.Millisecond)
		fmt.Println("second")
		return 0
	case "spew":
		line := strings.Repeat("é", 50) + "\n" // two bytes a character: a cut must not split one
		for i := 0; i < 2000; i++ {
			fmt.Print(line)
		}
		return 0
	}
	out, _ := json.Marshal(map[string]any{"args": os.Args[1:], "stdin": string(input)})
	fmt.Println(string(out))
	return 0
}

type harness struct {
	t      *testing.T
	runner *Runner
	mu     sync.Mutex
	topics map[string][]any
	forgot []string
	now    time.Time
	log    *Log
	mark   string
}

var runs = map[string]Run{
	"p1":    {Key: "p1", Dir: "/work/runs/plan one", Kind: "plan"},
	"solo1": {Key: "solo1", Dir: "/work/runs/solo", Kind: "solo"},
}

func newHarness(t *testing.T, mode string, change ...func(*Options)) *harness {
	t.Helper()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	h := &harness{t: t, topics: map[string][]any{}, now: time.Unix(1_800_000_000, 0)}
	h.mark = filepath.Join(t.TempDir(), "ran")
	h.log = OpenLog(filepath.Join(t.TempDir(), "commands.jsonl"))
	opts := Options{
		Program: []string{exe},
		Shown:   "forge",
		Env:     append(os.Environ(), "FAKE_FORGE="+mode, "FAKE_MARK="+h.mark),
		Dir:     t.TempDir(),
		Locate: func(_ context.Context, key string) (Run, error) {
			run, ok := runs[key]
			if !ok {
				return Run{}, ErrNoRun
			}
			return run, nil
		},
		Publish: func(topic string, data any) {
			h.mu.Lock()
			defer h.mu.Unlock()
			h.topics[topic] = append(h.topics[topic], data)
		},
		Forget: func(topic string) {
			h.mu.Lock()
			defer h.mu.Unlock()
			h.forgot = append(h.forgot, topic)
		},
		Log:      h.log,
		Now:      func() time.Time { h.mu.Lock(); defer h.mu.Unlock(); return h.now },
		Grace:    time.Second,
		Throttle: 20 * time.Millisecond,
	}
	for _, c := range change {
		c(&opts)
	}
	h.runner = New(opts)
	t.Cleanup(h.runner.Close)
	return h
}

func (h *harness) advance(d time.Duration) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.now = h.now.Add(d)
}

func (h *harness) prepare(request string) State {
	h.t.Helper()
	state, err := h.runner.Prepare(context.Background(), []byte(request))
	if err != nil {
		h.t.Fatalf("Prepare(%s): %v", request, err)
	}
	return state
}

// finished waits for a started command's last state.
func (h *harness) finished(id string) State {
	h.t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		state, ok := h.runner.Get(id)
		if !ok {
			h.t.Fatalf("command %s is not kept", id)
		}
		if state.State != Prepared && state.State != Running {
			return state
		}
		time.Sleep(10 * time.Millisecond)
	}
	h.t.Fatalf("command %s did not finish", id)
	return State{}
}

// logged waits until the commands topic has told a command's end: finish adds it to the log and
// tells the topic just after the state turns final, so reading them right after finished races.
func (h *harness) logged(id string) []Entry {
	h.t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		h.mu.Lock()
		told := h.topics[RecentTopic]
		h.mu.Unlock()
		if len(told) > 0 {
			if entries, ok := told[len(told)-1].([]Entry); ok {
				for _, e := range entries {
					if e.ID == id {
						return entries
					}
				}
			}
		}
		time.Sleep(10 * time.Millisecond)
	}
	h.t.Fatalf("command %s is not told in the log", id)
	return nil
}

func (h *harness) published(topic string) []State {
	h.mu.Lock()
	defer h.mu.Unlock()
	var states []State
	for _, data := range h.topics[topic] {
		if state, ok := data.(State); ok {
			states = append(states, state)
		}
	}
	return states
}

func text(state State) string {
	var out strings.Builder
	for _, s := range state.Output {
		out.WriteString(s.Text)
	}
	return out.String()
}

// fakeSaw is what the fake forge printed it was given.
func fakeSaw(t *testing.T, state State) (args []string, stdin string) {
	t.Helper()
	var got struct {
		Args  []string `json:"args"`
		Stdin string   `json:"stdin"`
	}
	if err := json.Unmarshal([]byte(text(state)), &got); err != nil {
		t.Fatalf("the fake forge's output %q: %v", text(state), err)
	}
	return got.Args, got.Stdin
}

func TestEachRequestBuildsItsForgeCommand(t *testing.T) {
	h := newHarness(t, "echo")
	cases := []struct {
		request string
		line    string
	}{
		{`{"kind":"control.set","run":"p1","key":"qa-threshold","value":"P1"}`,
			`forge control set '/work/runs/plan one' qa-threshold P1 --actor ui`},
		{`{"kind":"control.set","run":"p1","key":"retry-budget","value":"inherit","task":"api.v2"}`,
			`forge control set '/work/runs/plan one' retry-budget inherit --task api.v2 --actor ui`},
		{`{"kind":"control.drain","run":"p1"}`, `forge control drain '/work/runs/plan one' --actor ui`},
		{`{"kind":"control.resume","run":"p1"}`, `forge control resume '/work/runs/plan one' --actor ui`},
		{`{"kind":"control.stop","run":"p1"}`, `forge control stop '/work/runs/plan one' --actor ui`},
		{`{"kind":"control.stop","run":"p1","now":true}`, `forge control stop '/work/runs/plan one' --now --actor ui`},
		{`{"kind":"control.stop","run":"solo1","now":true}`, `forge control stop /work/runs/solo --now --actor ui`},
		{`{"kind":"control.models","run":"p1","tier":"high","dwarf":"sol:xhigh,opus:high","qa":"opus"}`,
			`forge control models '/work/runs/plan one' high --dwarf sol:xhigh,opus:high --qa opus --actor ui`},
		{`{"kind":"control.agents","run":"p1","tier":"low","qa":"inherit"}`,
			`forge control agents '/work/runs/plan one' low --qa inherit --actor ui`},
		{`{"kind":"control.agent","run":"p1","task":"t1","agent":"backend","role":"qa"}`,
			`forge control agent '/work/runs/plan one' t1 backend --role qa --actor ui`},
		{`{"kind":"control.extensions","run":"p1","task":"t1","give":["svg"],"take":["design"]}`,
			`forge control extensions '/work/runs/plan one' t1 +svg --block=design --actor ui`},
		{`{"kind":"control.skills","run":"p1","task":"t1","block":["docx"],"force":["tdd"],"drop":["pdf"],"clear":true,"role":"dwarf"}`,
			`forge control skills '/work/runs/plan one' t1 +tdd '=pdf' --block=docx --role dwarf --clear --actor ui`},
		{`{"kind":"control.pin","run":"p1","task":"t1","spec":"sol:high:codex"}`,
			`forge control pin '/work/runs/plan one' t1 sol:high:codex --actor ui`},
		{`{"kind":"control.unpin","run":"p1","task":"t1"}`, `forge control unpin '/work/runs/plan one' t1 --actor ui`},
		{`{"kind":"control.retry","run":"p1","task":"t1"}`, `forge control retry '/work/runs/plan one' t1 --wait --actor ui`},
		{`{"kind":"control.retry","run":"p1","task":"t1","dwarf":"opus:high"}`,
			`forge control retry '/work/runs/plan one' t1 --dwarf opus:high --wait --actor ui`},
		{`{"kind":"control.retry","run":"p1","task":"t1","dwarf":"opus:high","text":"round once"}`,
			`forge control retry '/work/runs/plan one' t1 --dwarf opus:high --steer-file - --wait --actor ui`},
		{`{"kind":"control.answer","run":"p1","task":"t1","text":"  the value date  "}`,
			`forge control retry '/work/runs/plan one' t1 --answer-file - --wait --actor ui`},
		{`{"kind":"control.decide","run":"p1","task":"t1","choice":"retry=3","reason":"the fix is\nclose"}`,
			`forge control retry '/work/runs/plan one' t1 --decide retry=3 '--reason=the fix is close' --approved --wait --actor ui`},
		{`{"kind":"control.decide","run":"p1","task":"t1","files":["docs/cart.md","src/tax.py"],"reason":"the review needs them"}`,
			`forge control retry '/work/runs/plan one' t1 --decide files+=docs/cart.md,src/tax.py '--reason=the review needs them' --approved --wait --actor ui`},
		{`{"kind":"control.decide","run":"p1","task":"t1","dwarf":"opus:high","reason":"stronger"}`,
			`forge control retry '/work/runs/plan one' t1 --dwarf opus:high --reason=stronger --approved --wait --actor ui`},
		{`{"kind":"control.accept","run":"p1","task":"t1","reason":"it's fine"}`,
			`forge control accept '/work/runs/plan one' t1 '--reason=it'\''s fine' --approved --wait --actor ui`},
		{`{"kind":"control.accept","run":"p1","tasks":["t1","t2"],"reason":"it is there already"}`,
			"forge control accept '/work/runs/plan one' t1 '--reason=it is there already' --approved --wait --actor ui\n" +
				`forge control accept '/work/runs/plan one' t2 '--reason=it is there already' --approved --wait --actor ui`},
		{`{"kind":"control.steer","run":"p1","task":"t1","text":"use the v2 client","now":true}`,
			`forge control steer '/work/runs/plan one' t1 --file - --now --actor ui`},
		{`{"kind":"control.done","run":"p1","task":"deploy","evidence":"https://ci.example/run/7  deployed"}`,
			`forge control done '/work/runs/plan one' deploy '--evidence=https://ci.example/run/7 deployed' --actor ui`},
		{`{"kind":"group.retry","run":"p1","group":"w1","tasks":["cart","api.v2"]}`,
			`forge group retry '/work/runs/plan one' w1 --tasks cart,api.v2`},
		{`{"kind":"group.retry","run":"p1","group":"w1"}`, `forge group retry '/work/runs/plan one' w1`},
		{`{"kind":"group.alone","run":"p1","group":"w1"}`, `forge group set '/work/runs/plan one' w1 --review task`},
		{`{"kind":"runs.rm","run":"solo1","dry_run":true,"worktrees":true,"branches":true,"archive":false}`,
			`forge runs rm /work/runs/solo --dry-run --no-archive --worktrees --branches`},
		{`{"kind":"handoff.note","run":"solo1","text":"back after\tlunch"}`,
			`forge handoff note /work/runs/solo 'back after lunch' --actor ui`},
		{`{"kind":"profile.use","name":"lite"}`, `forge config profile use lite`},
		{`{"kind":"profile.use","none":true}`, `forge config profile use --none`},
		{`{"kind":"profile.create","name":"mine","body":{"routing":{"planner":"opus:high"}}}`, `forge config profile create mine --file -`},
		{`{"kind":"profile.edit","name":"mine","body":{"routing":{"planner":"opus:high"}}}`, `forge config profile edit mine --file -`},
		{`{"kind":"profile.rm","name":"mine"}`, `forge config profile rm mine`},
	}
	for _, c := range cases {
		state := h.prepare(c.request)
		if state.Line != c.line {
			t.Errorf("%s\n got  %s\n want %s", c.request, state.Line, c.line)
		}
		if state.State != Prepared || state.ID == "" || state.Timeout <= 0 {
			t.Errorf("%s: state %+v", c.request, state)
		}
	}
	answer := h.prepare(`{"kind":"control.answer","run":"p1","task":"t1","text":"  it's the value date  "}`)
	if answer.Input != "it's the value date" {
		t.Errorf("the answer is read as %q", answer.Input)
	}
	if want := `printf '%s' 'it'\''s the value date' | ` + answer.Line; answer.Copy != want {
		t.Errorf("copy\n got  %s\n want %s", answer.Copy, want)
	}
	if h.prepare(`{"kind":"control.drain","run":"p1"}`).Copy != `forge control drain '/work/runs/plan one' --actor ui` {
		t.Error("a command with no input is copied as it is shown")
	}
	if got := h.prepare(`{"kind":"runs.rm","run":"p1","dry_run":true}`).Timeout; got != 900 {
		t.Errorf("a delete may take %d s, want 900", got)
	}
}

func TestARequestOfTheWrongShapeIsRefused(t *testing.T) {
	h := newHarness(t, "echo")
	cases := map[string]string{
		`[]`:                                    "a JSON object",
		`{"kind":"control.explode"}`:            "kind must be one of",
		`{"kind":"control.drain"}`:              "run is required",
		`{"kind":"control.drain","run":"../x"}`: "not a run's key",
		`{"kind":"control.drain","run":"p1","now":true}`:                                                 `unknown field "now"`,
		`{"kind":"control.set","run":"p1","key":"timeout"}`:                                              "value must not be empty",
		`{"kind":"control.set","run":"p1","key":"timeout","value":"-1"}`:                                 "value is not an acceptable value",
		`{"kind":"control.set","run":"p1","key":"timeout","value":"1\n2"}`:                               "value is not an acceptable value",
		`{"kind":"control.set","run":"p1","key":"timeout","value":7}`:                                    "value has the wrong type",
		`{"kind":"control.set","run":"p1","key":"x","value":"1","task":"-t"}`:                            "not a task's id",
		`{"kind":"control.pin","run":"p1","task":"t1"}`:                                                  "spec must not be empty",
		`{"kind":"control.models","run":"p1","tier":"low"}`:                                              "needs dwarf, qa or both",
		`{"kind":"control.agent","run":"p1","task":"t1","agent":"a","role":"boss"}`:                      "role must be dwarf or qa",
		`{"kind":"control.extensions","run":"p1","task":"t1"}`:                                           "needs give or take",
		`{"kind":"control.extensions","run":"p1","task":"t1","give":["../x"]}`:                           "not an extension's id",
		`{"kind":"control.skills","run":"p1","task":"t1"}`:                                               "needs force, block, drop or clear",
		`{"kind":"control.skills","run":"p1","task":"t1","force":["a b"]}`:                               "not a skill name",
		`{"kind":"control.answer","run":"p1","task":"t1","text":"   "}`:                                  "1 to 8000 characters",
		`{"kind":"control.decide","run":"p1","task":"t1","reason":"x"}`:                                  "needs a choice, files or a dwarf",
		`{"kind":"control.decide","run":"p1","task":"t1","files":["../x"],"reason":"x"}`:                 "paths inside the repository",
		`{"kind":"control.decide","run":"p1","task":"t1","files":["/etc/x"],"reason":"x"}`:               "paths inside the repository",
		`{"kind":"control.decide","run":"p1","task":"t1","files":["a","a"],"reason":"x"}`:                "each once",
		`{"kind":"control.decide","run":"p1","task":"t1","files":["a"],"choice":"retry=1","reason":"x"}`: "one of a choice, files or another dwarf",
		`{"kind":"control.decide","run":"p1","task":"t1","choice":"retry=21","reason":"x"}`:              "retry=N (1 to 20)",
		`{"kind":"control.decide","run":"p1","task":"t1","choice":"retry=2"}`:                            "reason must not be empty",
		`{"kind":"control.accept","run":"solo1","task":"solo","reason":"x"}`:                             "works on a plan",
		`{"kind":"control.accept","run":"p1","reason":"x"}`:                                              "task is required",
		`{"kind":"control.accept","run":"p1","task":"t1","tasks":["t2"],"reason":"x"}`:                   "task or tasks, not both",
		`{"kind":"control.accept","run":"p1","tasks":["t1","t1"],"reason":"x"}`:                          "tasks must hold task ids, each once",
		`{"kind":"control.accept","run":"p1","tasks":["t1","-t"],"reason":"x"}`:                          "tasks must hold task ids, each once",
		`{"kind":"control.accept","run":"p1","tasks":["t1"]}`:                                            "reason must not be empty",
		`{"kind":"control.drain","run":"gone"}`:                                                          "does not list",
		`{"kind":"handoff.note","run":"p1","text":"-- later"}`:                                           "cannot start with -",
		`{"kind":"control.done","run":"p1","task":"deploy","evidence":" "}`:                              "evidence must not be empty",
		`{"kind":"group.retry","run":"p1","group":"../w1"}`:                                              "one of the plan's groups",
		`{"kind":"group.alone","run":"p1","group":"--title"}`:                                            "one of the plan's groups",
		`{"kind":"group.retry","run":"p1","group":"w1","tasks":["a","a"]}`:                               "tasks must hold task ids, each once",
		`{"kind":"group.retry","run":"p1","group":"w1","tasks":["a,b"]}`:                                 "tasks must hold task ids, each once",
		`{"kind":"group.retry","run":"p1","group":"w1","tasks":["a"],"retry":["a"]}`:                     "retry goes with go_on",
		`{"kind":"profile.use","name":"--none"}`:                                                         "not a profile's name",
		`{"kind":"profile.use"}`:                                                                         "not a profile's name",
		`{"kind":"profile.use","name":"lite","none":true}`:                                               "a name or none, not both",
		`{"kind":"profile.use","name":"lite","run":"p1"}`:                                                `unknown field "run"`,
		`{"kind":"profile.edit","name":"mine"}`:                                                          "body must be a JSON object",
		`{"kind":"profile.rm","name":"--repo"}`:                                                          "not a profile's name",
		`{"kind":"profile.rm","name":"mine","body":{}}`:                                                  `unknown field "body"`,
		`{"kind":"profile.create","name":"mine","body":["a"]}`:                                           "body must be a JSON object",
		`{"kind":"profile.create","name":"-x","body":{}}`:                                                "not a profile's name",
	}
	for request, want := range cases {
		_, err := h.runner.Prepare(context.Background(), []byte(request))
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: got %v, want an error with %q", request, err, want)
		}
	}
	long := `{"kind":"control.steer","run":"p1","task":"t1","text":"` + strings.Repeat("ü", 8001) + `"}`
	if _, err := h.runner.Prepare(context.Background(), []byte(long)); err == nil {
		t.Error("a message over 8,000 characters is refused")
	}
	if _, err := h.runner.Prepare(context.Background(), []byte(`{"kind":"control.drain","run":"gone"}`)); !errors.Is(err, ErrNoRun) {
		t.Errorf("a run forge does not list: %v", err)
	}
}

func TestEveryArgumentReachesForgeWhole(t *testing.T) {
	h := newHarness(t, "echo")
	value := `a b 'c' "d"; rm -rf ~ $(x) && |`
	state := h.prepare(`{"kind":"control.set","run":"p1","key":"brief-model","value":` + strconv.Quote(value) + `}`)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	done := h.finished(state.ID)
	args, stdin := fakeSaw(t, done)
	want := []string{"control", "set", "/work/runs/plan one", "brief-model", value, "--actor", "ui"}
	if !slices.Equal(args, want) {
		t.Errorf("forge got %q, want %q", args, want)
	}
	if stdin != "" {
		t.Errorf("a command with no input reads %q", stdin)
	}
	if done.State != Done || done.Exit == nil || *done.Exit != 0 {
		t.Errorf("state %s, exit %v", done.State, done.Exit)
	}
	// The line the dialog showed is the command that ran: the same words, quoted for a shell.
	if state.Line != Line(append([]string{"forge"}, args...)) {
		t.Errorf("shown %s, ran %q", state.Line, args)
	}
}

func TestTheLogHasACommandBeforeItsEndIsSeen(t *testing.T) {
	var logged []int
	h := newHarness(t, "echo", func(o *Options) {
		publish := o.Publish
		o.Publish = func(topic string, data any) {
			if state, ok := data.(State); ok && state.State == Done {
				logged = append(logged, len(o.Log.Recent()))
			}
			publish(topic, data)
		}
	})
	id := h.prepare(`{"kind":"control.drain","run":"p1"}`).ID
	if _, err := h.runner.Start(id); err != nil {
		t.Fatal(err)
	}
	h.finished(id)
	h.runner.Close() // once it has told everybody
	if len(logged) != 1 || logged[0] != 1 {
		t.Errorf("as its end was told, the log had %v commands", logged)
	}
}

func TestAnAnswerIsWrittenToForgesInput(t *testing.T) {
	h := newHarness(t, "echo")
	state := h.prepare(`{"kind":"control.answer","run":"p1","task":"t1","text":"The value date.\nNot the booking date; see 'docs'."}`)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	args, stdin := fakeSaw(t, h.finished(state.ID))
	if stdin != "The value date.\nNot the booking date; see 'docs'." {
		t.Errorf("forge read %q", stdin)
	}
	if !slices.Contains(args, "--answer-file") || slices.Contains(args, stdin) {
		t.Errorf("the answer goes on stdin, not in the arguments: %q", args)
	}
}

func TestAnAnswerGoesOnWithARunThatStopped(t *testing.T) {
	var ended atomic.Int32
	h := newHarness(t, "echo", func(o *Options) { o.Ended = func() { ended.Add(1) } })
	state := h.prepare(`{"kind":"control.answer","run":"p1","task":"t1","text":"cents","go_on":true,"take_over":true}`)
	want := []string{
		`forge control retry '/work/runs/plan one' t1 --answer-file - --wait --actor ui`,
		`forge handoff resume '/work/runs/plan one' --harness forge-dash --take-over`,
	}
	if !slices.Equal(state.Steps, want) || state.Line != strings.Join(want, "\n") {
		t.Fatalf("steps %q, line %q", state.Steps, state.Line)
	}
	if state.Copy != "printf '%s' cents | "+want[0]+" && "+want[1] {
		t.Errorf("the copy is %q", state.Copy)
	}
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	last := h.finished(state.ID)
	h.logged(state.ID) // the end is told just before it is logged
	if last.State != Done || last.Step != 1 || ended.Load() != 1 {
		t.Fatalf("%s at step %d, %d ends told", last.State, last.Step, ended.Load())
	}
	var read []string // what each of the two read
	for _, segment := range last.Output {
		if segment.Stream == "out" {
			_, stdin := fakeSaw(t, State{Output: []Segment{segment}})
			read = append(read, stdin)
		}
	}
	if !slices.Equal(read, []string{"cents", ""}) {
		t.Errorf("the two commands read %q", read)
	}
	_, err := h.runner.Prepare(context.Background(), []byte(`{"kind":"control.retry","run":"p1","task":"t1","take_over":true}`))
	if err == nil || !strings.Contains(err.Error(), "take_over goes with go_on") {
		t.Errorf("take_over alone: %v", err)
	}
}

func TestARunAtItsChecksStopsThemBeforeItTakesAnAnswer(t *testing.T) {
	h := newHarness(t, "echo")
	state := h.prepare(`{"kind":"control.answer","run":"p1","task":"t1","text":"cents","stop_checks":true,"go_on":true}`)
	want := []string{
		`forge control stop '/work/runs/plan one' --now --actor ui`,
		`forge control retry '/work/runs/plan one' t1 --answer-file - --wait --actor ui`,
		`forge handoff resume '/work/runs/plan one' --harness forge-dash`,
	}
	if !slices.Equal(state.Steps, want) {
		t.Fatalf("steps %q", state.Steps)
	}
	if state.Copy != want[0]+" && printf '%s' cents | "+want[1]+" && "+want[2] {
		t.Errorf("the copy is %q", state.Copy)
	}
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	var read []string
	for _, segment := range h.finished(state.ID).Output {
		if segment.Stream == "out" {
			_, stdin := fakeSaw(t, State{Output: []Segment{segment}})
			read = append(read, stdin)
		}
	}
	if !slices.Equal(read, []string{"", "cents", ""}) {
		t.Errorf("the three commands read %q", read)
	}
}

func TestTheDecisionOfAGroupTriesItsTasksAgainThenGoesOn(t *testing.T) {
	h := newHarness(t, "echo")
	state := h.prepare(`{"kind":"group.retry","run":"p1","group":"w1","tasks":["cart"],"retry":["cart","prices"],"go_on":true}`)
	want := []string{
		`forge group retry '/work/runs/plan one' w1 --tasks cart`,
		`forge control retry '/work/runs/plan one' cart --wait --actor ui`,
		`forge control retry '/work/runs/plan one' prices --wait --actor ui`,
		`forge handoff resume '/work/runs/plan one' --harness forge-dash`,
	}
	if !slices.Equal(state.Steps, want) {
		t.Errorf("steps %q\n want %q", state.Steps, want)
	}
}

func TestAPartOfASplitTaskIsReachedInItsOwnPlan(t *testing.T) {
	h := newHarness(t, "echo")
	sub := func(path ...string) string {
		return Quote(filepath.Join(append([]string{"/work/runs/plan one"}, path...)...))
	}
	cart, deep := sub("tasks", "cart", "sub"), sub("tasks", "cart", "sub", "tasks", "code", "sub")
	const goesOn = `forge handoff resume '/work/runs/plan one' --harness forge-dash`
	cases := []struct {
		request string
		steps   []string
	}{
		{`{"kind":"control.answer","run":"p1","task":"cart/code","text":"cents","go_on":true}`,
			[]string{"forge control retry " + cart + " code --answer-file - --wait --actor ui", goesOn}},
		{`{"kind":"control.retry","run":"p1","task":"cart/code/tax","stop_checks":true,"go_on":true}`,
			[]string{`forge control stop '/work/runs/plan one' --now --actor ui`,
				"forge control retry " + deep + " tax --wait --actor ui", goesOn}},
		{`{"kind":"control.accept","run":"p1","tasks":["cart/code","prices"],"reason":"fine"}`,
			[]string{"forge control accept " + cart + " code --reason=fine --approved --wait --actor ui",
				`forge control accept '/work/runs/plan one' prices --reason=fine --approved --wait --actor ui`}},
		{`{"kind":"group.retry","run":"p1","group":"w1","retry":["cart/code","prices"],"go_on":true}`,
			[]string{`forge group retry '/work/runs/plan one' w1`, "forge control retry " + cart + " code --wait --actor ui",
				`forge control retry '/work/runs/plan one' prices --wait --actor ui`, goesOn}},
		{`{"kind":"control.steer","run":"p1","task":"cart/code","text":"use the v2 client"}`,
			[]string{"forge control steer " + cart + " code --file - --actor ui"}},
		{`{"kind":"control.set","run":"p1","key":"qa-threshold","value":"P1","task":"cart/code"}`,
			[]string{"forge control set " + cart + " qa-threshold P1 --task code --actor ui"}},
		{`{"kind":"control.decide","run":"p1","task":"cart/code","choice":"retry=1","reason":"close"}`,
			[]string{"forge control retry " + cart + " code --decide retry=1 --reason=close --approved --wait --actor ui"}},
		{`{"kind":"control.pin","run":"p1","task":"cart/code","spec":"opus:high"}`,
			[]string{"forge control pin " + cart + " code opus:high --actor ui"}},
		{`{"kind":"control.unpin","run":"p1","task":"cart/code"}`, []string{"forge control unpin " + cart + " code --actor ui"}},
		{`{"kind":"control.agent","run":"p1","task":"cart/code","agent":"backend"}`,
			[]string{"forge control agent " + cart + " code backend --actor ui"}},
		{`{"kind":"control.skills","run":"p1","task":"cart/code","force":["tdd"]}`,
			[]string{"forge control skills " + cart + " code +tdd --actor ui"}},
		{`{"kind":"control.done","run":"p1","task":"cart/deploy","evidence":"deployed"}`,
			[]string{"forge control done " + cart + " deploy --evidence=deployed --actor ui"}},
	}
	for _, c := range cases {
		if got, want := h.prepare(c.request).Line, strings.Join(c.steps, "\n"); got != want {
			t.Errorf("%s\n got  %s\n want %s", c.request, got, want)
		}
	}
	for _, task := range []string{"cart/", "/cart", "cart//code", "cart/..", "cart/../../other", `cart\\code`, "cart/-x", strings.Repeat("a/", 9) + "a"} {
		request := `{"kind":"control.retry","run":"p1","task":"` + task + `"}`
		if _, err := h.runner.Prepare(context.Background(), []byte(request)); err == nil || !strings.Contains(err.Error(), "task is not a task's id") {
			t.Errorf("%s: %v", request, err)
		}
	}
	_, err := h.runner.Prepare(context.Background(), []byte(`{"kind":"group.retry","run":"p1","group":"w1","tasks":["cart/code"]}`))
	if err == nil || !strings.Contains(err.Error(), "tasks must hold task ids") {
		t.Errorf("a part is no member of the run's group: %v", err)
	}
}

func TestAChangeThatFailsDoesNotGoOn(t *testing.T) {
	h := newHarness(t, "fail")
	state := h.prepare(`{"kind":"control.retry","run":"p1","task":"t1","go_on":true}`)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	if last := h.finished(state.ID); last.State != Failed || last.Step != 0 || last.Exit == nil || *last.Exit != 3 {
		t.Fatalf("%+v", last)
	}
}

func TestReadOnlyPreparesButNeverRuns(t *testing.T) {
	h := newHarness(t, "echo", func(o *Options) { o.ReadOnly = true })
	state := h.prepare(`{"kind":"control.stop","run":"p1","now":true}`)
	if !state.ReadOnly || state.Copy == "" {
		t.Errorf("a read-only app shows the command to copy: %+v", state)
	}
	if _, err := h.runner.Start(state.ID); !errors.Is(err, ErrReadOnly) {
		t.Errorf("Start: %v, want ErrReadOnly", err)
	}
	time.Sleep(100 * time.Millisecond)
	if _, err := os.Stat(h.mark); err == nil {
		t.Error("forge ran in read-only mode")
	}
	if len(h.log.Recent()) != 0 {
		t.Error("nothing ran, so nothing is logged")
	}
	// A delete shows beside its dry run, to copy: nothing runs, so no dry run has to come first.
	del := h.prepare(`{"kind":"runs.rm","run":"p1","worktrees":true}`)
	if !del.ReadOnly || !strings.Contains(del.Line, "--yes") {
		t.Errorf("a read-only delete is shown to copy: %+v", del)
	}
	if _, err := h.runner.Start(del.ID); !errors.Is(err, ErrReadOnly) {
		t.Errorf("Start: %v, want ErrReadOnly", err)
	}
}

func TestTheReadOnlySettingIsReadAtEachRun(t *testing.T) {
	var locked atomic.Bool
	locked.Store(true)
	h := newHarness(t, "echo", func(o *Options) { o.Locked = locked.Load })
	state := h.prepare(`{"kind":"control.drain","run":"p1"}`)
	if !state.ReadOnly || !h.runner.ReadOnly() {
		t.Fatalf("with the setting on, the command is to copy: %+v", state)
	}
	if _, err := h.runner.Start(state.ID); !errors.Is(err, ErrReadOnly) {
		t.Fatalf("Start with the setting on: %v, want ErrReadOnly", err)
	}
	// Turned off, the command already prepared runs.
	locked.Store(false)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatalf("Start with the setting off: %v", err)
	}
	if done := h.finished(state.ID); done.State != Done {
		t.Fatalf("the command ended %+v", done)
	}
}

func TestACommandRunsOnce(t *testing.T) {
	h := newHarness(t, "echo")
	state := h.prepare(`{"kind":"control.drain","run":"p1"}`)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := h.runner.Start(state.ID); !errors.Is(err, ErrStarted) {
		t.Errorf("a second confirm: %v, want ErrStarted", err)
	}
	h.finished(state.ID)
	if _, err := h.runner.Start(state.ID); !errors.Is(err, ErrStarted) {
		t.Errorf("a confirm after the end: %v, want ErrStarted", err)
	}
	if _, err := h.runner.Start("nope"); !errors.Is(err, ErrUnknown) {
		t.Errorf("an unknown command: %v", err)
	}
}

func TestOneCommandChangesARunAtATime(t *testing.T) {
	h := newHarness(t, "sleep", func(o *Options) { o.Timeouts = 30 * time.Second })
	first := h.prepare(`{"kind":"control.drain","run":"p1"}`)
	second := h.prepare(`{"kind":"control.resume","run":"p1"}`)
	h.advance(time.Second)
	other := h.prepare(`{"kind":"runs.rm","run":"solo1","dry_run":true}`)
	if at := h.runner.AtWork(); len(at) != 0 {
		t.Errorf("nothing is confirmed, and at work are %q", at)
	}
	if _, err := h.runner.Start(first.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := h.runner.Start(second.ID); !errors.Is(err, ErrBusy) {
		t.Errorf("a second command on the same run: %v, want ErrBusy", err)
	}
	if _, err := h.runner.Start(other.ID); err != nil {
		t.Errorf("another run is not held up: %v", err)
	}
	if at := h.runner.AtWork(); !slices.Equal(at, []string{first.Line, other.Line}) {
		t.Errorf("at work are %q", at)
	}
	h.runner.Close() // stops both, as a timeout would
	if state, _ := h.runner.Get(first.ID); state.State != Stopped {
		t.Errorf("a command the app stopped: %s", state.State)
	}
	if at := h.runner.AtWork(); len(at) != 0 {
		t.Errorf("after the end, at work are %q", at)
	}
}

func TestACommandThatRunsTooLongIsStopped(t *testing.T) {
	h := newHarness(t, "sleep", func(o *Options) { o.Timeouts = 300 * time.Millisecond })
	state := h.prepare(`{"kind":"control.drain","run":"p1"}`)
	started := time.Now()
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	done := h.finished(state.ID)
	if done.State != Timeout || done.Exit != nil || !strings.Contains(done.Detail, "may have partly completed") {
		t.Errorf("state %s, exit %v, detail %q", done.State, done.Exit, done.Detail)
	}
	if elapsed := time.Since(started); elapsed > 10*time.Second {
		t.Errorf("stopping took %s", elapsed)
	}
	// The run is free again.
	next := h.prepare(`{"kind":"control.resume","run":"p1"}`)
	if _, err := h.runner.Start(next.ID); err != nil {
		t.Errorf("after a timeout the run takes a command again: %v", err)
	}
}

func TestAFailureKeepsItsOutputAndExitCode(t *testing.T) {
	h := newHarness(t, "fail")
	state := h.prepare(`{"kind":"control.retry","run":"p1","task":"t1"}`)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	done := h.finished(state.ID)
	if done.State != Failed || done.Exit == nil || *done.Exit != 3 {
		t.Fatalf("state %s, exit %v", done.State, done.Exit)
	}
	var errText string
	for _, s := range done.Output {
		if s.Stream == "err" {
			errText += s.Text
		}
	}
	if !strings.Contains(errText, "nothing to retry") || !strings.Contains(text(done), "checking the plan") {
		t.Errorf("output %+v", done.Output)
	}
	h.logged(state.ID) // the commands topic is told
	entries := h.log.Recent()
	if len(entries) != 1 || entries[0].State != Failed || entries[0].Exit == nil || *entries[0].Exit != 3 ||
		entries[0].Line != state.Line || entries[0].Run != "p1" {
		t.Errorf("log %+v", entries)
	}
}

func TestOutputIsSentAsItComes(t *testing.T) {
	h := newHarness(t, "steps")
	state := h.prepare(`{"kind":"control.drain","run":"p1"}`)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	done := h.finished(state.ID)
	if text(done) != "first\nsecond\n" {
		t.Errorf("output %q", text(done))
	}
	sawFirstAlone := false
	for _, s := range h.published(Topic(state.ID)) {
		if s.State == Running && text(s) == "first\n" {
			sawFirstAlone = true
		}
	}
	if !sawFirstAlone {
		t.Error("the first line is sent before the command ends")
	}
	states := h.published(Topic(state.ID))
	if states[0].State != Prepared || states[len(states)-1].State != Done {
		t.Errorf("topic states %v … %v", states[0].State, states[len(states)-1].State)
	}
}

func TestOnlyTheEndOfALongOutputIsKept(t *testing.T) {
	h := newHarness(t, "spew")
	state := h.prepare(`{"kind":"control.drain","run":"p1"}`)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	done := h.finished(state.ID)
	out := text(done)
	if len(out) > MaxOutput || done.Dropped == 0 || int64(len(out))+done.Dropped != 2000*101 {
		t.Errorf("kept %d bytes, dropped %d", len(out), done.Dropped)
	}
	if !utf8.ValidString(out) || strings.ContainsRune(out, '\uFFFD') {
		t.Error("the cut split a character")
	}
}

func TestADeleteRunsOnlyAfterItsDryRun(t *testing.T) {
	h := newHarness(t, "echo")
	if _, err := h.runner.Prepare(context.Background(), []byte(`{"kind":"runs.rm","run":"p1"}`)); !errors.Is(err, ErrDryRunFirst) {
		t.Fatalf("a delete with no dry run: %v", err)
	}
	dry := h.prepare(`{"kind":"runs.rm","run":"p1","dry_run":true,"worktrees":true}`)
	if !dry.DryRun || dry.Destructive {
		t.Errorf("a dry run is marked %+v", dry)
	}
	if _, err := h.runner.Start(dry.ID); err != nil {
		t.Fatal(err)
	}
	h.finished(dry.ID)
	if _, err := h.runner.Prepare(context.Background(), []byte(`{"kind":"runs.rm","run":"p1","worktrees":true,"branches":true}`)); !errors.Is(err, ErrDryRunFirst) {
		t.Errorf("a delete with other choices than its dry run: %v", err)
	}
	if _, err := h.runner.Prepare(context.Background(), []byte(`{"kind":"runs.rm","run":"solo1","worktrees":true}`)); !errors.Is(err, ErrDryRunFirst) {
		t.Errorf("a dry run of one run does not open another: %v", err)
	}
	real := h.prepare(`{"kind":"runs.rm","run":"p1","worktrees":true}`)
	if !real.Destructive || real.Line != `forge runs rm '/work/runs/plan one' --yes --worktrees` {
		t.Errorf("the delete %+v", real)
	}
	if _, err := h.runner.Start(real.ID); err != nil {
		t.Fatal(err)
	}
	h.finished(real.ID)
	if _, err := h.runner.Prepare(context.Background(), []byte(`{"kind":"runs.rm","run":"p1","worktrees":true}`)); !errors.Is(err, ErrDryRunFirst) {
		t.Errorf("each delete is shown its own dry run: %v", err)
	}
}

func TestAPreparedCommandExpires(t *testing.T) {
	h := newHarness(t, "echo")
	state := h.prepare(`{"kind":"control.drain","run":"p1"}`)
	h.advance(16 * time.Minute)
	if _, err := h.runner.Start(state.ID); !errors.Is(err, ErrUnknown) {
		t.Errorf("an expired command: %v", err)
	}
	h.prepare(`{"kind":"control.resume","run":"p1"}`) // sweeps
	h.mu.Lock()
	defer h.mu.Unlock()
	if !slices.Contains(h.forgot, Topic(state.ID)) {
		t.Error("an expired command's topic is dropped")
	}
}

func TestAMissingForgePreparesNothing(t *testing.T) {
	h := newHarness(t, "echo", func(o *Options) { o.Unavailable = "forge was not found" })
	_, err := h.runner.Prepare(context.Background(), []byte(`{"kind":"control.drain","run":"p1"}`))
	var missing *Unavailable
	if !errors.As(err, &missing) {
		t.Errorf("Prepare: %v", err)
	}
}

func TestTheLogKeepsItsNewestEntries(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state", "commands.jsonl")
	log := OpenLog(path)
	for i := 0; i < recentEntries+5; i++ {
		log.Add(Entry{At: int64(i), ID: strconv.Itoa(i), Kind: "control.drain", Line: "forge control drain /x", State: Done})
	}
	recent := log.Recent()
	if len(recent) != recentEntries || recent[0].ID != strconv.Itoa(recentEntries+4) {
		t.Errorf("recent: %d entries, newest %s", len(recent), recent[0].ID)
	}
	again := OpenLog(path).Recent()
	if len(again) != recentEntries || again[0].ID != recent[0].ID {
		t.Errorf("read back: %d entries", len(again))
	}
	if info, err := os.Stat(path); err != nil || info.Mode().Perm()&0o077 != 0 && !isWindows() {
		t.Errorf("the log is private to the user: %v %v", info, err)
	}
}

func TestTheLogGoesOnAfterAStretchOfZeros(t *testing.T) {
	path := filepath.Join(t.TempDir(), "commands.jsonl")
	entry := func(id string) Entry {
		return Entry{ID: id, Kind: "control.drain", Line: "forge control drain /x", State: Done}
	}
	OpenLog(path).Add(entry("before"))
	file, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.Write(make([]byte, 3<<20)); err != nil { // a power cut
		t.Fatal(err)
	}
	file.Close()

	log := OpenLog(path)
	log.Add(entry("after")) // the file is over what it may grow to: it is written anew
	log.Add(entry("last"))
	var got []string
	for _, e := range OpenLog(path).Recent() {
		got = append(got, e.ID)
	}
	if strings.Join(got, " ") != "last after before" {
		t.Errorf("read back: %q", got)
	}
	if info, err := os.Stat(path); err != nil || info.Size() > 1000 {
		t.Errorf("the zeros are still in it: %v %v", info.Size(), err)
	}
}

func isWindows() bool { return filepath.Separator == '\\' }

func TestQuote(t *testing.T) {
	cases := map[string]string{
		"plain":          "plain",
		"":               "''",
		"two words":      "'two words'",
		"it's":           `'it'\''s'`,
		"a;b":            "'a;b'",
		"=pdf":           "'=pdf'",
		"key=value":      "key=value",
		"$HOME":          "'$HOME'",
		"sol:high:codex": "sol:high:codex",
		"/a/b-c_d.e":     "/a/b-c_d.e",
		"été":            "'été'",
		"~":              "'~'",
	}
	for in, want := range cases {
		if got := Quote(in); got != want {
			t.Errorf("Quote(%q) = %s, want %s", in, got, want)
		}
	}
}

// A forge that PATH does not find is named by its path, in quotes where a shell needs them: once, so that a copy of the line
// runs in a terminal.
func TestALineHoldsForgesPathInQuotesOnce(t *testing.T) {
	root := filepath.Join(t.TempDir(), "Zoë's tools (2)")
	if err := os.MkdirAll(root, 0o755); err != nil {
		t.Fatal(err)
	}
	h := newHarness(t, "", func(o *Options) {
		_, o.Shown = Program(root, "linux", func(string) (string, error) { return "", errors.New("none") }, os.Getenv)
	})
	want := Quote(filepath.ToSlash(filepath.Join(root, "forge"))) + " control stop "
	if state := h.prepare(`{"kind":"control.stop","run":"p1"}`); !strings.HasPrefix(state.Line, want) {
		t.Errorf("the line %s, want it to start with %s", state.Line, want)
	}
}

func TestProgramNamesForgeAsTheShellWouldFindIt(t *testing.T) {
	root := t.TempDir()
	script := filepath.Join(root, "forge")
	if err := os.WriteFile(script, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	other := filepath.Join(t.TempDir(), "forge")
	if err := os.WriteFile(other, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	getenv := func(string) string { return "" }
	argv, shown := Program(root, "linux", func(string) (string, error) { return script, nil }, getenv)
	if !slices.Equal(argv, []string{script}) || shown != "forge" {
		t.Errorf("the forge on PATH: %q, %s", argv, shown)
	}
	// npm puts a link to forge.js on PATH, not to the script that the app runs.
	started := filepath.Join(root, "bin", "forge.js")
	if err := os.MkdirAll(filepath.Dir(started), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(started, []byte("// starts forge\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	if _, shown = Program(root, "linux", func(string) (string, error) { return started, nil }, getenv); shown != "forge" {
		t.Errorf("npm's forge on PATH: shown %s", shown)
	}
	_, shown = Program(root, "linux", func(string) (string, error) { return other, nil }, getenv)
	if shown != filepath.ToSlash(script) {
		t.Errorf("another forge on PATH: shown %s", shown)
	}
	_, shown = Program(root, "linux", func(string) (string, error) { return "", errors.New("none") }, getenv)
	if shown != filepath.ToSlash(script) {
		t.Errorf("no forge on PATH: shown %s", shown)
	}
	bash := filepath.Join(t.TempDir(), "bash.exe")
	if err := os.WriteFile(bash, nil, 0o755); err != nil {
		t.Fatal(err)
	}
	argv, _ = Program(root, "windows", func(string) (string, error) { return "", errors.New("none") },
		func(name string) string {
			if name == "FORGE_BASH" {
				return bash
			}
			return ""
		})
	if !slices.Equal(argv, []string{bash, script}) {
		t.Errorf("on Windows forge runs through Git Bash: %q", argv)
	}
}

// Git for Windows can be installed for one's own account, without an administrator, or on another drive. Every command of the
// app runs through its bash, and Git puts only its folder cmd on PATH, where there is none.
func TestGitBashIsFoundWhereverGitIsInstalled(t *testing.T) {
	root := t.TempDir()
	put := func(parts ...string) string {
		path := filepath.Join(append([]string{root}, parts...)...)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, nil, 0o755); err != nil {
			t.Fatal(err)
		}
		return path
	}
	windows := map[string]string{"ProgramFiles": filepath.Join(root, "Program Files"), "LocalAppData": filepath.Join(root, "AppData", "Local")}
	onPath := map[string]string{}
	find := func() string {
		return windowsBash(func(name string) (string, error) {
			if path, ok := onPath[name]; ok {
				return path, nil
			}
			return "", errors.New("none")
		}, func(name string) string { return windows[name] })
	}
	if got := find(); got != "bash" {
		t.Errorf("no Git at all: %s", got)
	}
	// Where WSL is on, Windows has a bash.exe of its own, which is another one's.
	for _, folder := range [][]string{{"Windows", "System32"}, {"Windows", "SysWOW64"}, {"AppData", "Local", "Microsoft", "WindowsApps"}} {
		onPath["bash"] = put(append(folder, "bash.exe")...)
		windows["BASH"] = onPath["bash"]
		if got := find(); got != "bash" {
			t.Errorf("the bash that starts WSL was taken: %s", got)
		}
	}
	delete(windows, "BASH")
	for _, c := range []struct{ name, git, bash string }{
		{"on another drive", "D/Tools/Git/cmd/git.exe", "D/Tools/Git/bin/bash.exe"},
		{"its inner folder on PATH", "E/Git/mingw64/bin/git.exe", "E/Git/bin/bash.exe"},
		{"for one's own account", "AppData/Local/Programs/Git/cmd/git.exe", "AppData/Local/Programs/Git/bin/bash.exe"},
		{"for everybody", "Program Files/Git/cmd/git.exe", "Program Files/Git/bin/bash.exe"},
	} {
		want := put(strings.Split(c.bash, "/")...)
		onPath["git"] = put(strings.Split(c.git, "/")...)
		if got := find(); got != want {
			t.Errorf("%s: %s, want %s", c.name, got, want)
		}
	}
	// Known by its place alone, where the app was started before Git was installed.
	delete(onPath, "git")
	if err := os.RemoveAll(filepath.Join(root, "Program Files")); err != nil {
		t.Fatal(err)
	}
	if got, want := find(), filepath.Join(root, "AppData", "Local", "Programs", "Git", "bin", "bash.exe"); got != want {
		t.Errorf("for one's own account, git not on PATH: %s", got)
	}
}
