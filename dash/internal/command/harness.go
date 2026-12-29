package command

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

// The harness commands (G4 and G5): installing, updating and linking an agent harness. They are not
// forge commands, though forge's own steps (forge install, forge doctor) end some of them. The harness
// package plans them from what it found on the machine and its catalogue; the runner runs them like any
// other command, shown first, step by step, and an update waits until nothing uses its harness.
//
//	harness.update   harness           its channel's update, `<harness> --version`, then forge doctor
//	harness.install  harness, channel  the channel's install command
//	harness.link     (nothing)         forge install: links forge into every harness found

// Harnesses plans harness commands and is told how they ended (internal/harness).
type Harnesses interface {
	// Plan is what a harness command runs. An error says why it cannot be planned (Invalid for a bad
	// request).
	Plan(kind, harness, channel string) (Plan, error)
	// InUse names what uses a harness now: its terminal sessions and forge's agents running on it.
	InUse(ctx context.Context, harness string) ([]string, error)
	// Ended is told the end of every harness command, to look at the machine again and keep a history.
	Ended(kind, harness string, state State)
}

// Plan is a harness command: its steps, in order.
type Plan struct {
	Steps []Step
	// Lock: one command holding a lock runs at a time.
	Lock string
	// WaitIdle: it runs only while nothing uses the harness (an update).
	WaitIdle bool
	Timeout  time.Duration
}

// Step is one program of a harness command.
type Step struct {
	Argv  []string // the program and its arguments; with Forge, forge's arguments
	Forge bool     // a forge command: the runner starts forge the way it starts every forge command
	Line  string   // as it reads in the dialog; empty: the argument list, quoted
	Env   []string // added to the command's environment
	Check bool     // its exit code fails nothing (forge doctor exits 1 when any harness is missing)
	Guard Guard    // looks after what the program must not leave half done; nil: nothing
}

// Guard looks after a step that could leave something half done where it is ended in the middle.
type Guard interface {
	Begins()               // before the program runs
	Runs(pid int)          // once it does
	Ends(well bool) string // and once it has ended; what a step that did not do its work left, in words
}

var harnessKinds = map[string][]string{
	"harness.update":  {"harness"},
	"harness.install": {"harness", "channel"},
	"harness.link":    {},
}

// harnessKind is the kind of a harness command request, if the body is one.
func harnessKind(body []byte) (string, bool) {
	var head struct {
		Kind string `json:"kind"`
	}
	if json.Unmarshal(body, &head) != nil || !strings.HasPrefix(head.Kind, "harness.") {
		return "", false
	}
	return head.Kind, true
}

func (r *Runner) prepareHarness(kind string, body []byte) (State, error) {
	fields, known := harnessKinds[kind]
	if !known {
		return State{}, invalid("unknown kind %q", kind)
	}
	if r.opts.Harnesses == nil {
		return State{}, &Unavailable{Detail: "the app manages no harness here"}
	}
	var q struct {
		Kind    string `json:"kind"`
		Harness string `json:"harness"`
		Channel string `json:"channel"`
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&q); err != nil {
		return State{}, invalid("a %s request takes kind and %s only", kind, strings.Join(fields, " and "))
	}
	for _, name := range fields {
		value := map[string]string{"harness": q.Harness, "channel": q.Channel}[name]
		if value == "" {
			return State{}, invalid("%s is required for %s", name, kind)
		}
	}
	plan, err := r.opts.Harnesses.Plan(kind, q.Harness, q.Channel)
	if err != nil {
		return State{}, err
	}
	if len(plan.Steps) == 0 {
		return State{}, errors.New("nothing to run")
	}
	timeout := plan.Timeout
	if r.opts.Timeouts > 0 {
		timeout = r.opts.Timeouts
	}
	c := &command{kind: kind, harness: q.Harness, timeout: timeout, lock: plan.Lock, state: Prepared, idle: plan.WaitIdle}
	if kind == "harness.link" {
		c.harness = "forge"
	}
	var lines []string
	for _, s := range plan.Steps {
		argv, line := s.Argv, s.Line
		if s.Forge {
			if r.opts.Unavailable != "" {
				return State{}, &Unavailable{Detail: r.opts.Unavailable}
			}
			argv = append(append([]string{}, r.opts.Program...), s.Argv...)
			if line == "" {
				line = Line(append([]string{r.opts.Shown}, s.Argv...))
			}
		}
		if len(argv) == 0 || argv[0] == "" {
			return State{}, errors.New("a step names no program")
		}
		if line == "" {
			line = Line(argv)
		}
		c.steps = append(c.steps, step{argv: argv, line: line, env: s.Env, check: s.Check, guard: s.Guard})
		lines = append(lines, line)
	}
	c.argv = c.steps[0].argv
	c.line = strings.Join(lines, "\n")
	c.copy = strings.Join(lines, " && ")
	return r.keep(c)
}
