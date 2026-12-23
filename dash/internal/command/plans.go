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
//	run.plan       repo, goal, planner?, profile?,  forge run plan --repo REPO --goal-file - --detach
//	               decompose_level?, gate?,           [--replace PLAN_DIR] [--planner SPEC] [--profile NAME]
//	               max_parallel?, timeout?,           [--decompose-level L] [--plan GATE]
//	               replaces?                          [-- [--max-parallel N] [--timeout S]]   (the goal on stdin)
//	run.start      plan, max_parallel?, timeout?    forge run start PLAN_DIR [--max-parallel N] [--timeout S]
//	run.discard    plan                             forge run discard PLAN_DIR
//	run.resume     plan, retry?, take_over?         forge control retry PLAN_DIR ID --actor ui   (each task of retry)
//	                                                forge handoff resume PLAN_DIR --harness forge-dash [--take-over]
//	run.verify     plan                             forge run verify PLAN_DIR
//	run.review     plan, qa?                        forge run review PLAN_DIR [--qa SPEC]
//	run.integrate  plan, final_review?              forge run integrate PLAN_DIR --approved [--final-review SPEC]
//
// plan is a plan's key: one the app started, or a run forge lists (Plans.Dir). So is replaces, the plan that failed or
// was not approved and that the new one takes the place of. The user's yes in the dialog that
// shows `run integrate` is the approval it asks for: it puts the run's work on the branch the run started from.

// Plans finds the plans the run.* commands act on, and is told how each ended (internal/plans).
type Plans interface {
	// Dir is the folder of the plan with this key. An error says why there is none.
	Dir(ctx context.Context, key string) (string, error)
	// Ended is told the end of every run.* command and of every triage.apply; it answers the key of the
	// plan the command made (run.plan, or the approval of a plan a triage proposed) or acted on.
	Ended(kind, key string, state State) string
}

const (
	planTimeout = 2 * time.Minute // `forge run plan --detach` and `forge run start` return once it started
	maxGoal     = 32000           // characters: a goal is a paragraph or a short spec
	maxRetried  = 64              // tasks one run.resume tries again
	maxPath     = 4096
)

var runKinds = map[string][]string{
	"run.plan":      {"repo", "goal", "planner", "profile", "decompose_level", "gate", "max_parallel", "timeout", "replaces"},
	"run.start":     {"plan", "max_parallel", "timeout"},
	"run.discard":   {"plan"},
	"run.resume":    {"plan", "retry", "take_over"},
	"run.verify":    {"plan"},
	"run.review":    {"plan", "qa"},
	"run.integrate": {"plan", "final_review"},
}

var (
	levels = []string{"low", "medium", "high"}
	gates  = []string{"auto", "always", "never"}
)

type runRequest struct {
	Kind           string   `json:"kind"`
	Repo           string   `json:"repo"`
	Goal           string   `json:"goal"`
	Planner        *string  `json:"planner"`
	Profile        *string  `json:"profile"`
	DecomposeLevel *string  `json:"decompose_level"`
	Gate           *string  `json:"gate"`
	MaxParallel    *int     `json:"max_parallel"`
	Timeout        *int     `json:"timeout"`
	Replaces       string   `json:"replaces"`
	Plan           string   `json:"plan"`
	Retry          []string `json:"retry"`
	TakeOver       bool     `json:"take_over"`
	QA             *string  `json:"qa"`
	FinalReview    *string  `json:"final_review"`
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
		repo, err := repoOf(q.Repo)
		if err != nil {
			return State{}, err
		}
		goal, err := goalOf(q.Goal)
		if err != nil {
			return State{}, err
		}
		args = []string{"run", "plan", "--repo", repo, "--goal-file", "-", "--detach"}
		if q.Replaces != "" {
			old, err := r.planDir(ctx, "replaces", q.Replaces)
			if err != nil {
				return State{}, err
			}
			args = append(args, "--replace", old)
			c.lock = old
		}
		if q.Planner != nil {
			spec, err := field("planner", *q.Planner)
			if err != nil {
				return State{}, err
			}
			args = append(args, "--planner", spec)
		}
		if q.Profile != nil {
			if !profile.MatchString(*q.Profile) {
				return State{}, invalid("profile is not a profile's name")
			}
			args = append(args, "--profile", *q.Profile)
		}
		if q.DecomposeLevel != nil {
			if !contains(levels, *q.DecomposeLevel) {
				return State{}, invalid("decompose_level must be low, medium or high")
			}
			args = append(args, "--decompose-level", *q.DecomposeLevel)
		}
		if q.Gate != nil {
			if !contains(gates, *q.Gate) {
				return State{}, invalid("gate must be auto, always or never")
			}
			args = append(args, "--plan", *q.Gate)
		}
		if len(runFlags) > 0 {
			args = append(append(args, "--"), runFlags...)
		}
		c.input = goal
	case "run.start", "run.discard", "run.verify":
		args = append([]string{"run", strings.TrimPrefix(kind, "run."), dir}, runFlags...)
	case "run.resume":
		if len(q.Retry) > maxRetried {
			return State{}, invalid("retry is a list of at most %d tasks", maxRetried)
		}
		for i, task := range q.Retry {
			if !taskID.MatchString(task) || contains(q.Retry[:i], task) {
				return State{}, invalid("retry must hold task ids, each once")
			}
			before = append(before, append([]string{"control", "retry", dir, task}, actorUI...))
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
	}
	if r.opts.Timeouts > 0 {
		c.timeout = r.opts.Timeouts
	}
	r.carry(c, append(before, args), false)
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
		return "", invalid("repo is not a folder on this machine: %s", path)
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
