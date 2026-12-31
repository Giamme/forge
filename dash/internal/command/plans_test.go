package command

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakePlans knows the plans a test gives it, and answers made for the plan a run.plan made.
type fakePlans struct {
	mu    sync.Mutex
	dirs  map[string]string
	made  string
	ended []string // kind, key and state of each command told
}

func (f *fakePlans) Dir(_ context.Context, key string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if dir, ok := f.dirs[key]; ok {
		return dir, nil
	}
	return "", ErrNoRun
}

func (f *fakePlans) Ended(kind, key string, state State) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.ended = append(f.ended, kind+" "+key+" "+state.State)
	if (kind == "run.plan" || kind == "triage.apply") && state.State == Done {
		return f.made
	}
	return key
}

func (f *fakePlans) told() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.ended...)
}

func newPlansRunner(t *testing.T, mode string, fake *fakePlans) *harness {
	return newHarness(t, mode, func(o *Options) { o.Plans = fake })
}

func TestNewRunRequestsBuildTheirForgeCommands(t *testing.T) {
	repo := t.TempDir()
	fake := &fakePlans{dirs: map[string]string{"0a1b2c3d4e5f": "/data/plans/shop-20261217-101500"}}
	h := newPlansRunner(t, "echo", fake)
	cases := []struct {
		request string
		line    string
	}{
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"Paginate the search"}`,
			`forge run plan --repo ` + Quote(repo) + ` --goal-file - --detach`},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","planner":"opus:high","profile":"lite","decompose_level":"medium","gate":"always","max_parallel":2,"timeout":2700}`,
			`forge run plan --repo ` + Quote(repo) + ` --goal-file - --detach --planner opus:high --profile lite --decompose-level medium --plan always -- --max-parallel 2 --timeout 2700`},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","planner":"opus","replaces":"0a1b2c3d4e5f"}`,
			`forge run plan --repo ` + Quote(repo) + ` --goal-file - --detach --replace /data/plans/shop-20261217-101500 --planner opus`},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","after":"0a1b2c3d4e5f"}`,
			`forge run plan --repo ` + Quote(repo) + ` --goal-file - --detach --after /data/plans/shop-20261217-101500`},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","after":"0a1b2c3d4e5f","at":"` + strings.Repeat("3c", 20) + `"}`,
			`forge run plan --repo ` + Quote(repo) + ` --goal-file - --detach --after /data/plans/shop-20261217-101500 --at ` + strings.Repeat("3c", 20)},
		{`{"kind":"run.next","plan":"0a1b2c3d4e5f"}`, `forge run next /data/plans/shop-20261217-101500 --detach`},
		{`{"kind":"run.next","plan":"0a1b2c3d4e5f","replaces":"0a1b2c3d4e5f"}`,
			`forge run next /data/plans/shop-20261217-101500 --detach --replace /data/plans/shop-20261217-101500`},
		{`{"kind":"run.next","plan":"0a1b2c3d4e5f","planner":"opus:high","decompose_level":"low","max_parallel":2,"timeout":600}`,
			`forge run next /data/plans/shop-20261217-101500 --detach --planner opus:high --decompose-level low -- --max-parallel 2 --timeout 600`},
		{`{"kind":"run.start","plan":"0a1b2c3d4e5f"}`, `forge run start /data/plans/shop-20261217-101500`},
		{`{"kind":"run.start","plan":"0a1b2c3d4e5f","max_parallel":4,"timeout":600}`,
			`forge run start /data/plans/shop-20261217-101500 --max-parallel 4 --timeout 600`},
		{`{"kind":"run.discard","plan":"0a1b2c3d4e5f"}`, `forge run discard /data/plans/shop-20261217-101500`},
		{`{"kind":"run.resume","plan":"0a1b2c3d4e5f"}`, `forge handoff resume /data/plans/shop-20261217-101500 --harness forge-dash`},
		{`{"kind":"run.resume","plan":"0a1b2c3d4e5f","retry":["cart","api.v2"],"take_over":true}`,
			"forge control retry /data/plans/shop-20261217-101500 cart --wait --actor ui\n" +
				"forge control retry /data/plans/shop-20261217-101500 api.v2 --wait --actor ui\n" +
				"forge handoff resume /data/plans/shop-20261217-101500 --harness forge-dash --take-over"},
		{`{"kind":"run.resume","plan":"0a1b2c3d4e5f","retry":["cart"],"stop_checks":true}`,
			"forge control stop /data/plans/shop-20261217-101500 --now --actor ui\n" +
				"forge control retry /data/plans/shop-20261217-101500 cart --wait --actor ui\n" +
				"forge handoff resume /data/plans/shop-20261217-101500 --harness forge-dash"},
		{`{"kind":"run.verify","plan":"0a1b2c3d4e5f"}`, `forge run verify /data/plans/shop-20261217-101500`},
		{`{"kind":"run.review","plan":"0a1b2c3d4e5f"}`, `forge run review /data/plans/shop-20261217-101500`},
		{`{"kind":"run.review","plan":"0a1b2c3d4e5f","qa":"opus:high"}`, `forge run review /data/plans/shop-20261217-101500 --qa opus:high`},
		{`{"kind":"run.integrate","plan":"0a1b2c3d4e5f"}`, `forge run integrate /data/plans/shop-20261217-101500 --approved`},
		{`{"kind":"run.integrate","plan":"0a1b2c3d4e5f","final_review":"opus:high"}`,
			`forge run integrate /data/plans/shop-20261217-101500 --approved --final-review opus:high`},
		{`{"kind":"run.integrate","plan":"0a1b2c3d4e5f","no_final_review":true}`,
			`forge run integrate /data/plans/shop-20261217-101500 --approved --no-final-review`},
		{`{"kind":"run.split","plan":"0a1b2c3d4e5f","task":"cart","reason":" two\n things "}`,
			`forge run split /data/plans/shop-20261217-101500 cart '--reason=two things' --approved --harness forge-dash --actor ui`},
		{`{"kind":"run.split","plan":"0a1b2c3d4e5f","task":"cart/cart-code","reason":"big","planner":"opus:high","fresh":true,"take_over":true}`,
			"forge run split /data/plans/shop-20261217-101500 cart/cart-code --reason=big --approved --planner opus:high --fresh --take-over " +
				"--harness forge-dash --actor ui"},
		{`{"kind":"run.split-stop","plan":"0a1b2c3d4e5f"}`, `forge run split /data/plans/shop-20261217-101500 --stop`},
	}
	for _, c := range cases {
		state := h.prepare(c.request)
		if state.Line != c.line {
			t.Errorf("%s\n got  %s\n want %s", c.request, state.Line, c.line)
		}
		if strings.Contains(c.request, `"plan":`) && (state.Run != "0a1b2c3d4e5f" || state.Plan != "0a1b2c3d4e5f") {
			t.Errorf("%s: run %q plan %q, want the plan's key in both", c.request, state.Run, state.Plan)
		}
	}
	// The goal goes in on stdin, verbatim, and the copy pipes it in.
	state := h.prepare(`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"  Line one\nline two  "}`)
	if state.Input != "  Line one\nline two  " || !strings.HasPrefix(state.Copy, "printf '%s' '  Line one\nline two  ' | forge run plan") {
		t.Errorf("input %q copy %q", state.Input, state.Copy)
	}
}

func TestOneRunIsPlannedForSeveralRepositories(t *testing.T) {
	web, api := t.TempDir(), t.TempDir()
	h := newPlansRunner(t, "echo", &fakePlans{dirs: map[string]string{"0a1b2c3d4e5f": "/data/plans/shop-20261217-101500"}})
	one, two := strings.Repeat("3c", 20), strings.Repeat("9f", 20)
	line := "forge run plan --repo " + Quote(web) + " --repo " + Quote(api) + " --goal-file - --detach"
	ask := func(also, fields string) string {
		return `{"kind":"run.plan","repo":` + quoteJSON(web) + `,"also":` + also + `,"goal":"x"` + fields + `}`
	}
	for request, want := range map[string]string{
		ask(`[`+quoteJSON(api)+`]`, ""): line,
		ask(`[]`, ""):                   "forge run plan --repo " + Quote(web) + " --goal-file - --detach",
		ask(`[`+quoteJSON(api)+`]`, `,"after":"0a1b2c3d4e5f","at":["web=`+one+`","api.v2=`+two+`"]`): line +
			" --after /data/plans/shop-20261217-101500 --at web=" + one + " --at api.v2=" + two,
		// The other was taken out of it since: what is left says whose it is all the same.
		ask(`[]`, `,"after":"0a1b2c3d4e5f","at":["web=`+one+`"]`): "forge run plan --repo " + Quote(web) +
			" --goal-file - --detach --after /data/plans/shop-20261217-101500 --at web=" + one,
	} {
		if state := h.prepare(request); state.Line != want {
			t.Errorf("%s\n got  %s\n want %s", request, state.Line, want)
		}
	}
	many := "[" + strings.Repeat(quoteJSON(api)+",", maxRepos-1) + quoteJSON(api) + "]"
	for request, says := range map[string]string{
		ask(`["api"]`, ""):             "repo must be an absolute path",
		ask(`"`+"api"+`"`, ""):         "also has the wrong type",
		ask(many, ""):                  "a run works in at most 12 repositories",
		ask(`[]`, `,"at":["`+one+`"]`): "at goes with after",
		ask(`[]`, `,"after":"0a1b2c3d4e5f","at":["web=`+one+`","api=`+two+`"]`):                "at must be a commit",
		ask(`[`+quoteJSON(api)+`]`, `,"after":"0a1b2c3d4e5f","at":["--upload-pack=`+one+`"]`):  "at must be a commit",
		ask(`[`+quoteJSON(api)+`]`, `,"after":"0a1b2c3d4e5f","at":["web=`+one+`","api=HEAD"]`): "at must be a commit",
		ask(`[`+quoteJSON(api)+`]`, `,"after":"0a1b2c3d4e5f","at":[7]`):                        "at must be a commit",
		ask(`[]`, `,"after":"0a1b2c3d4e5f","at":7`):                                            "at has the wrong type",
	} {
		_, err := h.runner.Prepare(context.Background(), []byte(request))
		var bad *Invalid
		if !errors.As(err, &bad) || !strings.Contains(bad.Detail, says) {
			t.Errorf("%s: %v, want %q", request, err, says)
		}
	}
}

// fakeChats knows the folders of the chats a test gives it.
type fakeChats map[string]string

func (f fakeChats) Dir(_ context.Context, key string) (string, error) { return f[key], nil }

func TestARunIsPlannedFromTheChatItsGoalComesFrom(t *testing.T) {
	repo := t.TempDir()
	h := newHarness(t, "echo", func(o *Options) {
		o.Plans, o.Chats = &fakePlans{}, fakeChats{"0a1b2c3d4e5f": "/data/chats/shop-20261231-181500"}
	})
	line := "forge run plan --repo " + Quote(repo) + " --goal-file - --detach"
	for fields, want := range map[string]string{
		`"chat":"0a1b2c3d4e5f","chat_goal":4,"planner":"opus"`: line + " --chat /data/chats/shop-20261231-181500 --chat-goal 4 --planner opus",
		`"chat":"0a1b2c3d4e5f"`:                                line + " --chat /data/chats/shop-20261231-181500",
		`"chat":"ffffffffffff","chat_goal":4`:                  line, // it was removed: its goal can be planned all the same
	} {
		if state := h.prepare(`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x",` + fields + `}`); state.Line != want {
			t.Errorf("%s\n got  %s\n want %s", fields, state.Line, want)
		}
	}
	for _, fields := range []string{`"chat":"/data/chats/x"`, `"chat_goal":4`, `"chat":"0a1b2c3d4e5f","chat_goal":-1`} {
		_, err := h.runner.Prepare(context.Background(), []byte(`{"kind":"run.plan","repo":`+quoteJSON(repo)+`,"goal":"x",`+fields+`}`))
		var bad *Invalid
		if !errors.As(err, &bad) || !strings.Contains(bad.Detail, "chat is not a chat's key") {
			t.Errorf("%s: %v", fields, err)
		}
	}
}

func TestANewRunRequestIsCheckedBeforeItIsBuilt(t *testing.T) {
	repo := t.TempDir()
	file := filepath.Join(repo, "README.md")
	writeFile(t, file, "x")
	h := newPlansRunner(t, "echo", &fakePlans{dirs: map[string]string{}})
	cases := []struct{ request, says string }{
		{`{"kind":"run.plan","goal":"x"}`, "repo must not be empty"},
		{`{"kind":"run.plan","repo":"src/shop","goal":"x"}`, "repo must be an absolute path"},
		{`{"kind":"run.plan","repo":` + quoteJSON(file) + `,"goal":"x"}`, "there is no folder at"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"  \n "}`, "goal must not be empty"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"` + strings.Repeat("a", maxGoal+1) + `"}`, "goal is at most"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","planner":"--yolo"}`, "planner is not an acceptable value"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","profile":"../x"}`, "profile is not a profile's name"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","decompose_level":"max"}`, "decompose_level must be"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","gate":"maybe"}`, "gate must be"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","max_parallel":0}`, "max_parallel must be 1 to 64"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","timeout":30}`, "timeout must be 60 to 86400"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","max_parallel":"2"}`, "max_parallel has the wrong type"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","plan":"0a1b"}`, `unknown field "plan"`},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","replaces":"/data/plans/x"}`, "replaces is not a plan's key"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","after":"/data/plans/x"}`, "after is not a plan's key"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","at":"` + strings.Repeat("3c", 20) + `"}`, "at goes with after"},
		{`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x","after":"0a1b2c3d4e5f","at":"--upload-pack=x"}`, "at must be a commit"},
		{`{"kind":"run.next","plan":"0a1b","profile":"lite"}`, `unknown field "profile"`},
		{`{"kind":"run.start"}`, "plan is required"},
		{`{"kind":"run.start","plan":"../x"}`, "plan is not a plan's key"},
		{`{"kind":"run.discard","plan":"0a1b","timeout":600}`, `unknown field "timeout"`},
		{`{"kind":"run.go"}`, "kind must be one of run.discard, run.integrate, run.next, run.plan, run.resume, run.review, " +
			"run.split, run.split-stop, run.start, run.verify"},
	}
	for _, c := range cases {
		_, err := h.runner.Prepare(context.Background(), []byte(c.request))
		var bad *Invalid
		if !errors.As(err, &bad) || !strings.Contains(err.Error(), c.says) {
			t.Errorf("%.80s: %v, want Invalid saying %q", c.request, err, c.says)
		}
	}
	if _, err := h.runner.Prepare(context.Background(), []byte(`{"kind":"run.start","plan":"0a1b2c3d4e5f"}`)); !errors.Is(err, ErrNoRun) {
		t.Errorf("an unknown plan: %v, want ErrNoRun", err)
	}
	known := newPlansRunner(t, "echo", &fakePlans{dirs: map[string]string{"0a1b": "/data/plans/shop"}})
	for request, says := range map[string]string{
		`{"kind":"run.resume","plan":"0a1b","retry":["cart","--now"]}`:                       "retry must hold task ids, each once",
		`{"kind":"run.resume","plan":"0a1b","retry":["cart","cart"]}`:                        "retry must hold task ids, each once",
		`{"kind":"run.resume","plan":"0a1b","retry":"cart"}`:                                 "retry has the wrong type",
		`{"kind":"run.next","plan":"0a1b","decompose_level":"huge"}`:                         "decompose_level must be low, medium or high",
		`{"kind":"run.next","plan":"0a1b","planner":"--yolo"}`:                               "planner is not an acceptable value",
		`{"kind":"run.review","plan":"0a1b","qa":"--yolo-qa"}`:                               "qa is not an acceptable value",
		`{"kind":"run.integrate","plan":"0a1b","final_review":""}`:                           "final_review must not be empty",
		`{"kind":"run.integrate","plan":"0a1b","final_review":"sol","no_final_review":true}`: "give final_review or no_final_review, not both",
		`{"kind":"run.verify","plan":"0a1b","max_parallel":2}`:                               `unknown field "max_parallel"`,
		`{"kind":"run.split","plan":"0a1b","reason":"big"}`:                                  "task must be the id of a task of the run",
		`{"kind":"run.split","plan":"0a1b","task":"../x","reason":"big"}`:                    "task must be the id of a task of the run",
		`{"kind":"run.split","plan":"0a1b","task":"cart","reason":" "}`:                      "reason must not be empty",
		`{"kind":"run.split","plan":"0a1b","task":"cart","reason":"big","planner":"--yolo"}`: "planner is not an acceptable value",
		`{"kind":"run.split-stop","plan":"0a1b","task":"cart"}`:                              `unknown field "task"`,
	} {
		var bad *Invalid
		if _, err := known.runner.Prepare(context.Background(), []byte(request)); !errors.As(err, &bad) || !strings.Contains(err.Error(), says) {
			t.Errorf("%s: %v, want Invalid saying %q", request, err, says)
		}
	}
	none := newHarness(t, "echo")
	var missing *Unavailable
	if _, err := none.runner.Prepare(context.Background(), []byte(`{"kind":"run.discard","plan":"0a1b2c3d4e5f"}`)); !errors.As(err, &missing) {
		t.Errorf("no plans: %v, want Unavailable", err)
	}
}

func TestAPlanCommandTellsWhichPlanItMade(t *testing.T) {
	repo := t.TempDir()
	fake := &fakePlans{dirs: map[string]string{"0a1b2c3d4e5f": "/data/plans/shop"}, made: "f00dfeedbeef"}
	h := newPlansRunner(t, "echo", fake)
	state := h.prepare(`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"Paginate the search"}`)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	end := h.finished(state.ID)
	args, stdin := fakeSaw(t, end)
	if stdin != "Paginate the search" || strings.Join(args, " ") != "run plan --repo "+repo+" --goal-file - --detach" {
		t.Errorf("forge got %q on stdin and %q", stdin, args)
	}
	if end.State != Done || end.Plan != "f00dfeedbeef" {
		t.Errorf("end %s, plan %q: want done, and the plan it made", end.State, end.Plan)
	}
	published := h.published(Topic(state.ID))
	if last := published[len(published)-1]; last.Plan != "f00dfeedbeef" {
		t.Errorf("the published end names plan %q", last.Plan)
	}
	if entries := h.logged(state.ID); len(entries) == 0 || entries[0].Run != "f00dfeedbeef" {
		t.Errorf("the command log names %+v, want the plan made", entries)
	}

	// A start and a discard are told too, with their plan, and lock the plan dir while they run.
	start := h.prepare(`{"kind":"run.start","plan":"0a1b2c3d4e5f"}`)
	if _, err := h.runner.Start(start.ID); err != nil {
		t.Fatal(err)
	}
	if end := h.finished(start.ID); end.Plan != "0a1b2c3d4e5f" || end.State != Done {
		t.Errorf("start ended %s with plan %q", end.State, end.Plan)
	}
	deadline := time.Now().Add(5 * time.Second)
	for len(fake.told()) < 2 && time.Now().Before(deadline) {
		time.Sleep(5 * time.Millisecond)
	}
	if told := fake.told(); len(told) != 2 || told[0] != "run.plan  done" || told[1] != "run.start 0a1b2c3d4e5f done" {
		t.Errorf("plans were told %q", told)
	}
}

func TestAnApprovedPlanIsNamedInTheEndOfItsApproval(t *testing.T) {
	fake := &fakePlans{made: "f00dfeedbeef"}
	h := newHarness(t, "echo", func(o *Options) { o.Library, o.Plans = fakeLibrary{}, fake })
	// Turning one down makes no plan, and nobody is asked for it.
	for _, one := range []struct{ request, plan string }{
		{`{"kind":"triage.reject","project":"1a2b3c4d","triage":"3","proposal":"p5"}`, ""},
		{`{"kind":"triage.apply","project":"1a2b3c4d","triage":"3","proposal":"p5","hash":"0a1b2c3d4e5f"}`, "f00dfeedbeef"},
	} {
		state := h.prepare(one.request)
		if _, err := h.runner.Start(state.ID); err != nil {
			t.Fatal(err)
		}
		if end := h.finished(state.ID); end.State != Done || end.Plan != one.plan {
			t.Errorf("%s ended %s with plan %q, want %q", one.request, end.State, end.Plan, one.plan)
		}
	}
	if told := fake.told(); len(told) != 1 || told[0] != "triage.apply  done" {
		t.Errorf("plans were told %q", told)
	}
}

// slowPlans takes its time to find the plan a command made, as the real one can: it reads files.
type slowPlans struct {
	*fakePlans
	asked, goOn chan struct{}
}

func (s slowPlans) Ended(kind, key string, state State) string {
	close(s.asked)
	<-s.goOn
	return s.fakePlans.Ended(kind, key, state)
}

func TestACommandHasEndedOnlyOnceItsPlanIsKnown(t *testing.T) {
	slow := slowPlans{&fakePlans{made: "f00dfeedbeef"}, make(chan struct{}), make(chan struct{})}
	h := newHarness(t, "echo", func(o *Options) { o.Plans = slow })
	state := h.prepare(`{"kind":"run.plan","repo":` + quoteJSON(t.TempDir()) + `,"goal":"x"}`)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	<-slow.asked
	if now, _ := h.runner.Get(state.ID); now.State != Running {
		t.Errorf("it is %s with plan %q while its plan is looked for", now.State, now.Plan)
	}
	close(slow.goOn)
	if end := h.finished(state.ID); end.State != Done || end.Plan != "f00dfeedbeef" {
		t.Errorf("end %s, plan %q: want done, and the plan it made", end.State, end.Plan)
	}
}

func TestAFailedPlanCommandMadeNoPlan(t *testing.T) {
	repo := t.TempDir()
	fake := &fakePlans{made: "f00dfeedbeef"}
	h := newPlansRunner(t, "fail", fake)
	state := h.prepare(`{"kind":"run.plan","repo":` + quoteJSON(repo) + `,"goal":"x"}`)
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	if end := h.finished(state.ID); end.State != Failed || end.Plan != "" {
		t.Errorf("end %s with plan %q: want failed, and no plan", end.State, end.Plan)
	}
}

func quoteJSON(s string) string {
	out, _ := json.Marshal(s)
	return string(out)
}

func writeFile(t *testing.T, path, text string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}
