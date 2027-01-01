package command

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// The commands that carry a run from its goal to its end: plan it, start it once the user approved its plan
// or throw the plan away (E12, E13: #328, #329), go on with one that stopped, and end one whose tasks are in.
// forge works on its own in each: the command ends at once, and the run says how it goes (`forge run show`).
//
//	run.plan       repo, goal, planner?, profile?,  forge run plan --repo REPO [--repo REPO]... --goal-file - --detach
//	               decompose_level?, gate?,           [--replace PLAN_DIR] [--planner SPEC] [--profile NAME]
//	               max_parallel?, timeout?,           [--decompose-level L] [--plan GATE] [--after PLAN_DIR [--at COMMIT]...]
//	               also?, replaces?, after?, at?,     [--chat CHAT_DIR [--chat-goal N]]
//	               chat?, chat_goal?                  [-- [--max-parallel N] [--timeout S]]   (the goal on stdin)
//	run.next       plan, planner?,                  forge run next PLAN_DIR --detach [--replace PLAN_DIR]
//	               decompose_level?,                  [--planner SPEC] [--decompose-level L]
//	               max_parallel?, timeout?,           [-- [--max-parallel N] [--timeout S]]
//	               replaces?
//	run.start      plan, max_parallel?, timeout?    forge run start PLAN_DIR [--max-parallel N] [--timeout S]
//	run.discard    plan                             forge run discard PLAN_DIR
//	run.resume     plan, retry?, take_over?,        [forge control stop PLAN_DIR --now --actor ui]   (stop_checks)
//	               stop_checks?                     forge control retry PLAN_DIR ID --wait --actor ui   (each task of retry)
//	                                                forge handoff resume PLAN_DIR --harness forge-dash [--take-over]
//	run.verify     plan                             forge run verify PLAN_DIR
//	run.review     plan, qa?                        forge run review PLAN_DIR [--qa SPEC]
//	run.integrate  plan, final_review?,             forge run integrate PLAN_DIR --approved [--final-review SPEC]
//	               no_final_review?                   [--no-final-review]
//	run.split      plan, task, reason, planner?,    forge run split PLAN_DIR TASK --reason=TEXT --approved [--planner SPEC]
//	               fresh?, take_over?                 [--fresh] [--take-over] --harness forge-dash --actor ui
//	run.split-stop plan                             forge run split PLAN_DIR --stop
//
// plan is a plan's key: one the app started, or a run forge lists (Plans.Dir). So are replaces, the plan that failed or
// was not approved and that the new one takes the place of, and after, the run whose work it goes on from: at a commit
// that has that work in it, where at names one (the merge with the user's branch that failed its checks). also are further
// repositories: it is one run that changes several, repo being the first, and at then a list of NAME=COMMIT, one for each
// repository that starts elsewhere, by its name in the run before. chat is the key of
// the planning chat that the goal comes from and chat_goal the number of the goal's message in it: the run's page has that
// chat. run.next plans the next stage of the goal of plan, with the settings of plan where the request has none. The user's yes in the
// dialog that shows `run integrate` is the approval it asks for: it puts the run's work on the branch the run started
// from. The yes to `run split` is the decision about its task, one of the plan's or a part of one that was split, by its
// path in the run (cart/cart-code): a planner is asked to split it, and the run goes on with the parts.

// Plans finds the plans the run.* commands act on, and is told how each ended (internal/plans).
type Plans interface {
	// Dir is the folder of the plan with this key. An error says why there is none.
	Dir(ctx context.Context, key string) (string, error)
	// Ended is told the end of every run.* command and of every triage.apply; it answers the key of the
	// plan the command made (run.plan, run.next, or the approval of a plan a triage proposed) or acted on.
	Ended(kind, key string, state State) string
}

// Chats finds the planning chat that a goal comes from (internal/chats).
type Chats interface {
	// Dir is the folder of the chat with this key, empty when there is none any more.
	Dir(ctx context.Context, key string) (string, error)
}

const (
	planTimeout = 2 * time.Minute // `forge run plan --detach` and `forge run start` return once it started
	maxGoal     = 32000           // characters: a goal is a paragraph or a short spec
	maxRetried  = 64              // tasks one run.resume tries again
	maxRepos    = 12              // that one run works in (forge_repos.MOST)
	maxPath     = 4096
)

var runKinds = map[string][]string{
	"run.plan":       {"repo", "also", "goal", "planner", "profile", "decompose_level", "gate", "max_parallel", "timeout", "replaces", "after", "at", "chat", "chat_goal"},
	"run.next":       {"plan", "planner", "decompose_level", "max_parallel", "timeout", "replaces"},
	"run.start":      {"plan", "max_parallel", "timeout"},
	"run.discard":    {"plan"},
	"run.resume":     {"plan", "retry", "take_over", "stop_checks"},
	"run.verify":     {"plan"},
	"run.review":     {"plan", "qa"},
	"run.integrate":  {"plan", "final_review", "no_final_review"},
	"run.split":      {"plan", "task", "reason", "planner", "fresh", "take_over"},
	"run.split-stop": {"plan"},
}

var (
	levels = []string{"low", "medium", "high"}
	gates  = []string{"auto", "always", "never"}
)

type runRequest struct {
	Kind           string   `json:"kind"`
	Repo           string   `json:"repo"`
	Also           []string `json:"also"`
	Goal           string   `json:"goal"`
	Planner        *string  `json:"planner"`
	Profile        *string  `json:"profile"`
	DecomposeLevel *string  `json:"decompose_level"`
	Gate           *string  `json:"gate"`
	MaxParallel    *int     `json:"max_parallel"`
	Timeout        *int     `json:"timeout"`
	Replaces       string   `json:"replaces"`
	After          string   `json:"after"`
	At             any      `json:"at"`
	Chat           string   `json:"chat"`
	ChatGoal       int      `json:"chat_goal"`
	Plan           string   `json:"plan"`
	Retry          []string `json:"retry"`
	TakeOver       bool     `json:"take_over"`
	StopChecks     bool     `json:"stop_checks"`
	QA             *string  `json:"qa"`
	FinalReview    *string  `json:"final_review"`
	NoFinalReview  bool     `json:"no_final_review"`
	Task           string   `json:"task"`
	Reason         string   `json:"reason"`
	Fresh          bool     `json:"fresh"`
}

// startsOf are the commits that a run in so many repositories starts from in place of the end of the run before it: one, or
// a list with at most one for each, which has the name of its repository in front (NAME=COMMIT) to say whose it is.
func startsOf(at any, repos int) ([]string, error) {
	list, ok := at.([]any)
	if one, single := at.(string); single && one != "" {
		list = []any{one}
	} else if !ok && !single && at != nil {
		return nil, invalid("at has the wrong type")
	}
	starts := make([]string, len(list))
	for i, one := range list {
		text, _ := one.(string)
		commit := text
		if name, rest, named := strings.Cut(text, "="); named && repoWord.MatchString(name) {
			commit = rest
		}
		if starts[i] = text; !wholeCommit.MatchString(commit) || len(list) > repos {
			return nil, invalid("at must be a commit, or NAME=COMMIT for each of several repositories")
		}
	}
	return starts, nil
}

// runKind is the kind of a New run request, if the body is one.
func runKind(body []byte) (string, bool) {
	var head struct {
		Kind string `json:"kind"`
	}
	if json.Unmarshal(body, &head) != nil || !strings.HasPrefix(head.Kind, "run.") {
		return "", false
	}
	return head.Kind, true
}

func (r *Runner) prepareRun(ctx context.Context, kind string, body []byte) (State, error) {
	fields, known := runKinds[kind]
	if !known {
		return State{}, invalid("kind must be one of %s", strings.Join(sortedKeys(runKinds), ", "))
	}
	if r.opts.Unavailable != "" {
		return State{}, &Unavailable{Detail: r.opts.Unavailable}
	}
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(body, &raw); err != nil || raw == nil {
		return State{}, invalid("the request must be a JSON object")
	}
	for name := range raw {
		if name != "kind" && !contains(fields, name) {
			return State{}, invalid("unknown field %q for %s", name, kind)
		}
	}
	var q runRequest
	if err := json.NewDecoder(bytes.NewReader(body)).Decode(&q); err != nil {
		var typeErr *json.UnmarshalTypeError
		if errors.As(err, &typeErr) {
			return State{}, invalid("%s has the wrong type", typeErr.Field)
		}
		return State{}, invalid("the request is not valid JSON")
	}
	runFlags, err := runFlagsOf(q)
	if err != nil {
		return State{}, err
	}
	c := &command{kind: kind, timeout: planTimeout, state: Prepared}
	if kind != "run.plan" {
		if err := r.ofPlan(ctx, c, q.Plan); err != nil {
			return State{}, err
		}
	}
	dir := c.run.Dir
	var args []string
	var before [][]string // what runs before it
	switch kind {
	case "run.plan":
		args = []string{"run", "plan"}
		if len(q.Also) >= maxRepos {
			return State{}, invalid("a run works in at most %d repositories", maxRepos)
		}
		for _, path := range append([]string{q.Repo}, q.Also...) {
			repo, err := repoOf(path)
			if err != nil {
				return State{}, err
			}
			args = append(args, "--repo", repo)
		}
		goal, err := goalOf(q.Goal)
		if err != nil {
			return State{}, err
		}
		args = append(args, "--goal-file", "-", "--detach")
		if args, c.lock, err = r.withPlan(ctx, args, "--replace", "replaces", q.Replaces); err != nil {
			return State{}, err
		}
		starts, err := startsOf(q.At, 1+len(q.Also))
		if err != nil {
			return State{}, err
		}
		if len(starts) > 0 && q.After == "" {
			return State{}, invalid("at goes with after: it is a commit that has the work of that run in it")
		}
		if args, _, err = r.withPlan(ctx, args, "--after", "after", q.After); err != nil {
			return State{}, err
		}
		for _, at := range starts {
			args = append(args, "--at", at)
		}
		if args, err = r.withChat(ctx, args, q.Chat, q.ChatGoal); err != nil {
			return State{}, err
		}
		if args, err = withSpec(args, "--planner", "planner", q.Planner); err != nil {
			return State{}, err
		}
		if q.Profile != nil {
			if !profile.MatchString(*q.Profile) {
				return State{}, invalid("profile is not a profile's name")
			}
			args = append(args, "--profile", *q.Profile)
		}
		if args, err = withLevel(args, q.DecomposeLevel); err != nil {
			return State{}, err
		}
		if q.Gate != nil {
			if !contains(gates, *q.Gate) {
				return State{}, invalid("gate must be auto, always or never")
			}
			args = append(args, "--plan", *q.Gate)
		}
		args = withRunFlags(args, runFlags)
		c.input = goal
	case "run.next":
		if args, _, err = r.withPlan(ctx, []string{"run", "next", dir, "--detach"}, "--replace", "replaces", q.Replaces); err != nil {
			return State{}, err
		}
		if args, err = withSpec(args, "--planner", "planner", q.Planner); err != nil {
			return State{}, err
		}
		if args, err = withLevel(args, q.DecomposeLevel); err != nil {
			return State{}, err
		}
		args = withRunFlags(args, runFlags)
	case "run.start", "run.discard", "run.verify":
		args = append([]string{"run", strings.TrimPrefix(kind, "run."), dir}, runFlags...)
	case "run.resume":
		if before, err = retries(dir, q.Retry); err != nil {
			return State{}, err
		}
		if q.StopChecks {
			before = append([][]string{stopChecks(dir)}, before...)
		}
		args = goOn(dir, q.TakeOver)
		c.timeout = goOnTimeout
	case "run.review":
		args = []string{"run", "review", dir}
		if args, err = withSpec(args, "--qa", "qa", q.QA); err != nil {
			return State{}, err
		}
	case "run.integrate":
		args = []string{"run", "integrate", dir, "--approved"}
		if args, err = withSpec(args, "--final-review", "final_review", q.FinalReview); err != nil {
			return State{}, err
		}
		if q.NoFinalReview {
			if q.FinalReview != nil {
				return State{}, invalid("give final_review or no_final_review, not both")
			}
			args = append(args, "--no-final-review")
		}
	case "run.split":
		if _, _, ok := taskIn(dir, q.Task); !ok {
			return State{}, invalid("task must be the id of a task of the run, or the path of a part of one")
		}
		reason, err := reasonOf(q.Reason)
		if err != nil {
			return State{}, err
		}
		args = []string{"run", "split", dir, q.Task, "--reason=" + reason, "--approved"}
		if args, err = withSpec(args, "--planner", "planner", q.Planner); err != nil {
			return State{}, err
		}
		if q.Fresh {
			args = append(args, "--fresh")
		}
		if q.TakeOver {
			args = append(args, "--take-over")
		}
		args = append(append(args, "--harness", driver), actorUI...)
		c.task = q.Task
	case "run.split-stop":
		args = []string{"run", "split", dir, "--stop"}
	}
	if r.opts.Timeouts > 0 {
		c.timeout = r.opts.Timeouts
	}
	r.carry(c, append(before, args), len(before))
	return r.keep(c)
}

// ofPlan makes c a command on the plan with this key: one at a time for a plan, as for a run.
func (r *Runner) ofPlan(ctx context.Context, c *command, key string) error {
	if key == "" {
		return invalid("plan is required for %s", c.kind)
	}
	dir, err := r.planDir(ctx, "plan", key)
	if err != nil {
		return err
	}
	c.run = Run{Key: key, Dir: dir, Kind: "plan"}
	c.plan = key
	c.lock = dir
	return nil
}

// planDir is the folder of the plan whose key the request's field gives.
func (r *Runner) planDir(ctx context.Context, field, key string) (string, error) {
	if !runKey.MatchString(key) {
		return "", invalid("%s is not a plan's key", field)
	}
	if r.opts.Plans == nil {
		return "", &Unavailable{Detail: "the app starts no run here"}
	}
	return r.opts.Plans.Dir(ctx, key)
}

// withPlan adds a flag and the folder of the plan the request's field names, when it names one; it answers that too.
func (r *Runner) withPlan(ctx context.Context, args []string, flag, field, key string) ([]string, string, error) {
	if key == "" {
		return args, "", nil
	}
	dir, err := r.planDir(ctx, field, key)
	if err != nil {
		return nil, "", err
	}
	return append(args, flag, dir), dir, nil
}

// withChat adds the planning chat that the goal comes from. A goal outlives its chat: of one that was removed nothing is said.
func (r *Runner) withChat(ctx context.Context, args []string, key string, goal int) ([]string, error) {
	if key == "" && goal == 0 {
		return args, nil
	}
	if !runKey.MatchString(key) || goal < 0 {
		return nil, invalid("chat is not a chat's key, or chat_goal not the number of a goal in it")
	}
	if r.opts.Chats == nil {
		return nil, &Unavailable{Detail: "the app has no chats here"}
	}
	dir, err := r.opts.Chats.Dir(ctx, key)
	if err != nil || dir == "" {
		return args, err
	}
	args = append(args, "--chat", dir)
	if goal > 0 {
		args = append(args, "--chat-goal", strconv.Itoa(goal))
	}
	return args, nil
}

// withLevel adds how finely the planner splits the goal, when the request says so.
func withLevel(args []string, level *string) ([]string, error) {
	if level == nil {
		return args, nil
	}
	if !contains(levels, *level) {
		return nil, invalid("decompose_level must be low, medium or high")
	}
	return append(args, "--decompose-level", *level), nil
}

// withRunFlags adds what a planning keeps for the run of its plan.
func withRunFlags(args, flags []string) []string {
	if len(flags) == 0 {
		return args
	}
	return append(append(args, "--"), flags...)
}

// withSpec adds a flag and its model spec, when there is one.
func withSpec(args []string, flag, name string, value *string) ([]string, error) {
	if value == nil {
		return args, nil
	}
	spec, err := field(name, *value)
	if err != nil {
		return nil, err
	}
	return append(args, flag, spec), nil
}

// runFlagsOf are the run flags a plan or a start takes: how many tasks run at once, and each
// dispatch's time limit.
func runFlagsOf(q runRequest) ([]string, error) {
	var flags []string
	if q.MaxParallel != nil {
		if *q.MaxParallel < 1 || *q.MaxParallel > 64 {
			return nil, invalid("max_parallel must be 1 to 64")
		}
		flags = append(flags, "--max-parallel", strconv.Itoa(*q.MaxParallel))
	}
	if q.Timeout != nil {
		if *q.Timeout < 60 || *q.Timeout > 86400 {
			return nil, invalid("timeout must be 60 to 86400 seconds")
		}
		flags = append(flags, "--timeout", strconv.Itoa(*q.Timeout))
	}
	return flags, nil
}

// repoOf is the repository a plan works in: an absolute path to a folder on this machine.
func repoOf(path string) (string, error) {
	switch {
	case strings.TrimSpace(path) == "":
		return "", invalid("repo must not be empty: the folder of the repository to work in")
	case utf8.RuneCountInString(path) > maxPath || !printable(path):
		return "", invalid("repo is not an acceptable path")
	case !filepath.IsAbs(path):
		return "", invalid("repo must be an absolute path")
	}
	info, err := os.Stat(path)
	if err != nil || !info.IsDir() {
		return "", invalid("there is no folder at %s", path)
	}
	return filepath.Clean(path), nil
}

// goalOf is what the run is to do, as forge keeps it: the text as typed, 1 to 32,000 characters, no NUL.
func goalOf(text string) (string, error) {
	switch {
	case strings.ContainsRune(text, 0):
		return "", invalid("goal must not contain a NUL")
	case strings.TrimSpace(text) == "":
		return "", invalid("goal must not be empty: what the run is to do")
	case utf8.RuneCountInString(text) > maxGoal:
		return "", invalid("goal is at most %d characters", maxGoal)
	}
	return text, nil
}

func sortedKeys(m map[string][]string) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}
