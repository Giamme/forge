// Package command is the one place through which the app changes anything (B5, #304): every change is
// a forge command the user saw first.
//
// A panel never starts a process. It sends the server a typed request (kinds.go); the server checks it
// the way forge-ui's write routes do (ui/forge_ui/control.py), finds the run's folder through forge's
// own data, builds the command as an argument list and answers the exact command line, which the confirm
// dialog shows. Once the user confirms, the page asks the server to run that prepared command: as an
// argument list, never through a shell, in a process group of its own, with a timeout, one command per
// run at a time, its output streamed on the hub's "command:<id>" topic as it comes. Read-only mode
// refuses every run here, whatever the page shows. Each run is written to the command log.
package command

import (
	"bytes"
	"cmp"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/Giamme/forge/dash/internal/proc"
)

// The states of a command.
const (
	Prepared = "prepared" // built and shown; it runs once the user confirms
	Waiting  = "waiting"  // confirmed, and waits until nothing uses its harness (an update)
	Running  = "running"
	Done     = "done"    // exit 0
	Failed   = "failed"  // another exit code
	Timeout  = "timeout" // stopped after its time ran out
	Stopped  = "stopped" // stopped as the app stopped
	Error    = "error"   // it could not be started
)

// Topic is the hub topic that carries one command's State; RecentTopic carries the command log.
func Topic(id string) string { return "command:" + id }

// RecentTopic carries the newest entries of the command log (Recent).
const RecentTopic = "commands"

// MaxOutput is how much of a command's output is kept, from its end.
const MaxOutput = 64 << 10

// MaxRequest is the largest request body: an answer or a steer message of 8,000 characters, in UTF-8.
const MaxRequest = 64 << 10

var (
	// ErrReadOnly refuses a run while the app is read-only.
	ErrReadOnly = errors.New("the app is read-only: copy the command and run it in a terminal")
	// ErrBusy: one command changes a run at a time, as in forge-ui (409 busy).
	ErrBusy = errors.New("another command is changing this run: wait for it to finish")
	// ErrStarted: a command runs once; a dialog cannot be confirmed twice.
	ErrStarted = errors.New("this command has already run")
	// ErrUnknown: no prepared command has this id (it expired, or the app restarted).
	ErrUnknown = errors.New("this command is not known any more: ask again")
	// ErrNoRun: forge does not list the run the request names.
	ErrNoRun = errors.New("forge does not list this run")
	// ErrNoData: the run's folder cannot be found while forge's data server is down.
	ErrNoData = errors.New("forge's data cannot be read now, so the run's folder is not known")
	// ErrDryRunFirst: what cannot be taken back runs only after its dry run, with the same choices, was shown.
	ErrDryRunFirst = errors.New("run the dry run first: what cannot be taken back runs only after its dry run, with the same choices, was shown")
	// ErrNotWaiting: only a command that waits can be cancelled.
	ErrNotWaiting = errors.New("this command does not wait: it ran already or has not been confirmed")
)

// InUse refuses to start an update while something uses its harness: it can wait instead.
type InUse struct{ Uses []string }

func (e *InUse) Error() string {
	return "it is in use by " + strings.Join(e.Uses, ", ") + ": update it when they end"
}

// Invalid is a request of the wrong shape; its text says what is wrong.
type Invalid struct{ Detail string }

func (e *Invalid) Error() string { return e.Detail }

// Unavailable: no command can be built, as forge is missing or too old.
type Unavailable struct{ Detail string }

func (e *Unavailable) Error() string { return e.Detail }

func invalid(format string, args ...any) error { return &Invalid{Detail: fmt.Sprintf(format, args...)} }

// Run is a run as forge lists it: its key, its folder and whether it is a plan or a solo run.
type Run struct {
	Key  string
	Dir  string
	Kind string // "plan" or "solo"
}

// Options configure a Runner.
type Options struct {
	Program []string // how forge is started: [<root>/forge], or bash and it on Windows (Program)
	Shown   string   // how the program reads in a command line: "forge" when that is the same forge, else its path
	Env     []string // every command's environment
	Dir     string   // the folder commands run in
	// ReadOnly refuses every run; a command can still be prepared, to be copied.
	ReadOnly bool
	// Locked, when set, refuses every run too while it says so: the read-only setting, which the
	// user can change while the app runs (ReadOnly is the launch flag, which stays).
	Locked func() bool
	// Unavailable, when set, says why no command can be prepared (forge was not found).
	Unavailable string
	// Locate finds a run's folder from its key, through forge's own data. ErrNoRun when forge does not
	// list it.
	Locate  func(ctx context.Context, key string) (Run, error)
	Publish func(topic string, data any)
	Forget  func(topic string)
	Log     *Log // the command log; nil keeps none
	Now     func() time.Time
	// Grace is the wait between the polite signal and the kill of a command whose time ran out (5 s).
	Grace time.Duration
	// Keep is how long a prepared command can be run, and a finished one read (15 min).
	Keep time.Duration
	// Throttle is the shortest wait between two updates of a running command's topic (100 ms).
	Throttle time.Duration
	// Timeouts replaces each kind's own limit, for tests; zero keeps it.
	Timeouts time.Duration
	// Harnesses plans the commands that install, update and link agent harnesses (harness.go); nil:
	// the app offers none.
	Harnesses Harnesses
	// Idle is how often an update that waits asks whether its harness is still in use (3 s).
	Idle time.Duration
	// Plans finds the plans of the New run commands (plans.go) and is told how each ended; nil: the app
	// starts no run.
	Plans Plans
	// Chats finds the planning chats that a goal can come from; nil: there are none.
	Chats Chats
	// Library finds the projects and worktrees the library commands act on (library.go); nil: forge's
	// data cannot be read, and those commands are refused.
	Library Library
	// HoldsHome says whether a folder is the person's home folder or one above it, which is never made a repository
	// (repository.go).
	HoldsHome func(dir string) bool
	// Looks is the app's own folder for the pictures of a look at a project's pages (screens.try), one folder in it for
	// each project; "": there is none, and that command is refused.
	Looks string
	// Extensions prepares the extensions' actions that change something (extension.go); nil: none runs.
	Extensions Extensions
	// Acted, when set, is told the end of each such action that ran.
	Acted func(ActEnd)
	// Ended, when set, is called as each command that ran ends, whatever its end: forge's data may have changed.
	Ended func()
}

// Segment is output from one stream, in order with the others.
type Segment struct {
	Stream string `json:"stream"` // "out" or "err"; "step" starts the next step of a command, its line as the text
	Text   string `json:"text"`
}

// State is a command as the page shows it: the "command:<id>" topic, and every endpoint's answer.
type State struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	Run  string `json:"run,omitempty"`  // the run's key
	Task string `json:"task,omitempty"` // the task it is about, if any
	// Line is the command as it runs, quoted for a POSIX shell: what the dialog shows under "Will run".
	// A command of several steps has one line each, in order.
	Line string `json:"line"`
	// Harness is the agent harness a harness command is about.
	Harness string `json:"harness,omitempty"`
	// Extension is the id of the extension whose action it is (extension.act), or that asked for the
	// run control (runs.control).
	Extension string `json:"extension,omitempty"`
	// Trigger is the run event whose trigger asked for it ("run.ended #12"), for an extension's action.
	Trigger string `json:"trigger,omitempty"`
	// Tool is the extension's tool an AI called that asked for it (an extension's action), by its name.
	Tool string `json:"tool,omitempty"`
	// Plan is the key of the plan a New run command acts on; for run.plan, the plan it made, once it
	// ended well.
	Plan string `json:"plan,omitempty"`
	// Takes is what the first commit of a repository takes in (repository.go).
	Takes *Takes `json:"takes,omitempty"`
	// Steps are the lines of a command of several steps, each run once the one before ended well.
	Steps []string `json:"steps,omitempty"`
	// Step is the step running now, from 0.
	Step int `json:"step,omitempty"`
	// WaitsFor are the sessions and agents a waiting update waits for.
	WaitsFor []string `json:"waits_for,omitempty"`
	// Input is the text the command reads on its standard input (an answer, a message), if any.
	Input string `json:"input,omitempty"`
	// Copy is Line ready to paste in a terminal: with its input piped in when it reads one.
	Copy  string `json:"copy"`
	State string `json:"state"`
	// Exit is the exit code once it ended by itself (-1: ended by a signal).
	Exit *int `json:"exit,omitempty"`
	// Output is the command's output so far, the newest MaxOutput bytes of it.
	Output []Segment `json:"output"`
	// Dropped is how many bytes of output were left out from the start.
	Dropped int64 `json:"dropped,omitempty"`
	// Detail says why it could not start, or that its time ran out.
	Detail   string `json:"detail,omitempty"`
	Prepared int64  `json:"prepared"`          // epoch milliseconds
	Started  int64  `json:"started,omitempty"` // epoch milliseconds
	Ended    int64  `json:"ended,omitempty"`
	// Timeout is the command's time limit, in seconds.
	Timeout int `json:"timeout"`
	// DryRun marks a dry run, which changes nothing; Destructive a command that runs only after one.
	DryRun      bool `json:"dry_run,omitempty"`
	Destructive bool `json:"destructive,omitempty"`
	ReadOnly    bool `json:"read_only,omitempty"` // the app is read-only: it can be copied, never run
}

// Runner prepares and runs the app's commands.
type Runner struct {
	opts Options

	mu       sync.Mutex
	commands map[string]*command
	busy     map[string]bool      // the folders a command is changing now
	dryRuns  map[string]time.Time // gate → when its dry run ended with exit 0
	running  sync.WaitGroup
	closed   bool
}

type command struct {
	id      string
	kind    string
	run     Run
	task    string
	argv    []string
	stdin   []byte
	line    string
	input   string
	copy    string
	timeout time.Duration
	lock    string // the folder it changes, "" when it changes no run
	gate    string // its dry run's key (a dry run), or the dry run it needs (a destructive command)
	dryRun  bool
	harness string
	// An extension's action: its id, its folder ("" for an empty one, made as it starts) and environment,
	// and whether its key is the red one.
	tool      string // the extension's tool an AI called that asked for it
	extension string
	trigger   string  // the run event whose trigger asked for it
	act       *ActEnd // what its pages hear once it ended
	dir       string
	env       []string
	danger    bool
	cleanup   func() // removes the empty folder it ran in
	fills     string // a folder of the app's own that it fills: emptied as it starts
	plan      string // the plan a run.* command acts on, or made
	takes     *Takes // what the first commit of a repository takes in
	steps     []step // a command of several steps (a harness command); nil: argv alone
	step      int
	idle      bool     // it waits until nothing uses its harness
	waits     []string // what it waits for
	cancel    chan struct{}
	stood     chan struct{} // closed once the waiter is done: the command ran, or ended without running

	state    string
	exit     *int
	output   []segment
	size     int
	dropped  int64
	detail   string
	prepared time.Time
	started  time.Time
	ended    time.Time
	cmd      *exec.Cmd
	stopping bool          // the app is stopping it
	done     chan struct{} // closed once the current step's process is gone
	waited   chan error    // its Wait's answer
	dirty    chan struct{} // output arrived since the last update
	locked   bool          // it holds its lock
}

type segment struct {
	stream string
	data   []byte
}

// step is one program of a command of several.
type step struct {
	argv  []string
	line  string
	env   []string
	check bool // its exit code is reported and fails nothing (forge doctor exits 1 when a harness is missing)
	mute  bool // it reads no input: the command's own was for the step before it
	// do is the step where no program does the same on every computer: the app does it itself, and line says how a
	// person would.
	do    func() error
	guard Guard
}

// New returns a Runner.
func New(opts Options) *Runner {
	opts.Env = withoutGit(opts.Env)
	if opts.Now == nil {
		opts.Now = time.Now
	}
	if opts.Grace <= 0 {
		opts.Grace = 5 * time.Second
	}
	if opts.Keep <= 0 {
		opts.Keep = 15 * time.Minute
	}
	if opts.Throttle <= 0 {
		opts.Throttle = 100 * time.Millisecond
	}
	if opts.Idle <= 0 {
		opts.Idle = 3 * time.Second
	}
	if opts.Publish == nil {
		opts.Publish = func(string, any) {}
	}
	if opts.Forget == nil {
		opts.Forget = func(string) {}
	}
	return &Runner{opts: opts, commands: map[string]*command{}, busy: map[string]bool{}, dryRuns: map[string]time.Time{}}
}

// ReadOnly says whether every run is refused now.
func (r *Runner) ReadOnly() bool { return r.readOnly() }

func (r *Runner) readOnly() bool {
	return r.opts.ReadOnly || (r.opts.Locked != nil && r.opts.Locked())
}

// Prepare checks a request, builds its command and keeps it for Start. Nothing runs. The answer is the
// command as the dialog shows it; its topic carries the same.
func (r *Runner) Prepare(ctx context.Context, body []byte) (State, error) {
	if extensionKind(body) {
		return r.prepareExtension(body)
	}
	if kind, ok := harnessKind(body); ok {
		return r.prepareHarness(kind, body)
	}
	if kind, ok := runKind(body); ok {
		return r.prepareRun(ctx, kind, body)
	}
	if kind, ok := libraryKind(body); ok {
		return r.prepareLibrary(ctx, kind, body)
	}
	if repositoryRequest(body) {
		return r.prepareRepository(ctx, body)
	}
	if r.opts.Unavailable != "" {
		return State{}, &Unavailable{Detail: r.opts.Unavailable}
	}
	body, asker, err := r.askedBy(body)
	if err != nil {
		return State{}, err
	}
	req, spec, err := parse(body)
	if err != nil {
		return State{}, err
	}
	var run Run
	if len(spec.runs) > 0 {
		if req.Run == "" {
			return State{}, invalid("run is required for %s", req.Kind)
		}
		if !runKey.MatchString(req.Run) {
			return State{}, invalid("run is not a run's key")
		}
		if r.opts.Locate == nil {
			return State{}, ErrNoData
		}
		run, err = r.opts.Locate(ctx, req.Run)
		if err != nil {
			return State{}, err
		}
		if !contains(spec.runs, run.Kind) {
			return State{}, invalid("%s works on a %s, and this run is a %s run", req.Kind, strings.Join(spec.runs, " or "), run.Kind)
		}
	}
	built, err := spec.build(&req, run)
	if err != nil {
		return State{}, err
	}
	timeout := spec.timeout
	if req.GoOn {
		timeout = goOnTimeout
	}
	if r.opts.Timeouts > 0 {
		timeout = r.opts.Timeouts
	}
	c := &command{
		kind: req.Kind, run: run, task: req.Task, timeout: timeout, input: built.input, lock: run.Dir,
		state: Prepared, dryRun: built.dryRun, extension: asker,
	}
	steps := append([][]string{built.args}, built.then...)
	reads := 0
	if req.StopChecks {
		steps = append([][]string{stopChecks(run.Dir)}, steps...)
		reads = 1
	}
	if req.GoOn {
		steps = append(steps, goOn(run.Dir, req.TakeOver))
	}
	r.carry(c, steps, reads)
	if built.gate != "" {
		c.gate = run.Dir + "\x00" + built.gate
	}
	return r.keep(c)
}

const eachReads = -1

// carry sets what a command runs: forge with each of these argument lists, one after the other. The step that reads
// gets its input, or each of them does.
func (r *Runner) carry(c *command, steps [][]string, reads int) {
	lines, copies := make([]string, len(steps)), make([]string, len(steps))
	c.steps = make([]step, len(steps))
	for i, args := range steps {
		lines[i] = Line(append([]string{r.opts.Shown}, args...))
		copies[i] = lines[i]
		mute := reads != eachReads && i != reads
		if c.input != "" && !mute {
			copies[i] = "printf '%s' " + Quote(c.input) + " | " + lines[i]
		}
		c.steps[i] = step{argv: append(append([]string{}, r.opts.Program...), args...), line: lines[i], mute: mute}
	}
	c.argv = c.steps[0].argv
	if len(steps) == 1 {
		c.steps = nil // one command: no steps to show
	}
	c.line = strings.Join(lines, "\n")
	c.copy = strings.Join(copies, " && ")
	if c.input != "" {
		c.stdin = []byte(c.input)
	}
}

// keep holds a prepared command for Start, and sends its state.
func (r *Runner) keep(c *command) (State, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return State{}, errors.New("the app is stopping")
	}
	r.sweep()
	// A read-only app runs nothing, so it shows a delete beside its dry run, both to copy.
	if c.gate != "" && !c.dryRun && !r.readOnly() && !r.dryRanLocked(c.gate) {
		return State{}, ErrDryRunFirst
	}
	c.id = newID()
	c.prepared = r.opts.Now()
	r.commands[c.id] = c
	state := c.snapshot(r.readOnly())
	r.opts.Publish(Topic(c.id), state)
	return state, nil
}

// Get is a command's state, while it is kept.
func (r *Runner) Get(id string) (State, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	c, ok := r.commands[id]
	if !ok {
		return State{}, false
	}
	return c.snapshot(r.readOnly()), true
}

// AtWork are the lines of the commands that are confirmed and not over, the oldest first: what ends with the app (Close).
// Of a command of several steps it is the line of the one that runs.
func (r *Runner) AtWork() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	var working []*command
	for _, c := range r.commands {
		if c.state == Running || c.state == Waiting {
			working = append(working, c)
		}
	}
	slices.SortFunc(working, func(a, b *command) int { return a.prepared.Compare(b.prepared) })
	lines := make([]string, len(working))
	for i, c := range working {
		lines[i] = c.line
		if c.step < len(c.steps) {
			lines[i] = c.steps[c.step].line
		}
	}
	return lines
}

// Changing says whether a command is changing harness now.
func (r *Runner) Changing(harness string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, c := range r.commands {
		if c.harness == harness && c.state == Running {
			return true
		}
	}
	return false
}

// Start runs a prepared command, once. It returns as soon as the process started; its topic follows it.
// An update whose harness is in use is refused (InUse): StartWhenIdle waits instead.
func (r *Runner) Start(id string) (State, error) { return r.start(id, false) }

// StartWhenIdle is Start for an update that waits: while anything uses its harness, the command waits,
// and it runs once nothing does. Every other command starts at once, as with Start.
func (r *Runner) StartWhenIdle(id string) (State, error) { return r.start(id, true) }

func (r *Runner) start(id string, wait bool) (State, error) {
	r.mu.Lock()
	c, ok := r.commands[id]
	if !ok || r.expired(c) {
		r.mu.Unlock()
		return State{}, ErrUnknown
	}
	if err := r.startable(c); err != nil {
		state := c.snapshot(r.readOnly())
		r.mu.Unlock()
		return state, err
	}
	idle := c.idle && r.opts.Harnesses != nil
	r.mu.Unlock()
	if idle {
		// Outside the lock: it reads forge's data, which can take a moment.
		uses, err := r.opts.Harnesses.InUse(context.Background(), c.harness)
		switch {
		case err != nil && !wait:
			return r.snapshotOf(c), fmt.Errorf("cannot tell whether %s is in use, so it does not start: %w", c.harness, err)
		case len(uses) > 0 && !wait:
			return r.snapshotOf(c), &InUse{Uses: uses}
		case err != nil || len(uses) > 0:
			if err != nil {
				uses = []string{"forge's data, which cannot be read now"}
			}
			return r.waitIdle(c, uses)
		}
	}
	r.mu.Lock()
	if err := r.startable(c); err != nil { // it may have started while the lock was free
		state := c.snapshot(r.readOnly())
		r.mu.Unlock()
		return state, err
	}
	r.begin(c, true)
	r.mu.Unlock()
	return r.launchFirst(c)
}

// startable says why a command cannot start now, if it cannot. The caller holds mu.
func (r *Runner) startable(c *command) error {
	switch {
	case r.readOnly():
		return ErrReadOnly
	case c.state != Prepared:
		return ErrStarted
	case r.closed:
		return errors.New("the app is stopping")
	case c.lock != "" && r.busy[c.lock]:
		return ErrBusy
	case c.gate != "" && !c.dryRun && !r.dryRanLocked(c.gate):
		return ErrDryRunFirst
	}
	return nil
}

func (r *Runner) snapshotOf(c *command) State {
	r.mu.Lock()
	defer r.mu.Unlock()
	return c.snapshot(r.readOnly())
}

// begin marks a command running and takes its lock. The caller holds mu; count adds it to the
// commands Close waits for (a waiting command was counted when it began to wait).
func (r *Runner) begin(c *command, count bool) {
	if c.lock != "" {
		r.busy[c.lock] = true
		c.locked = true
	}
	c.state = Running
	c.waits = nil
	c.started = r.opts.Now()
	c.dirty = make(chan struct{}, 1)
	if count {
		r.running.Add(1)
	}
}

// launchFirst starts a command's first process, and follows it.
func (r *Runner) launchFirst(c *command) (State, error) {
	if err := r.launch(c); err != nil {
		r.finish(c, nil, Error, err.Error())
		return r.snapshotOf(c), nil
	}
	state := r.snapshotOf(c)
	r.opts.Publish(Topic(c.id), state)
	go r.follow(c)
	return state, nil
}

// launch starts the process of the command's current step: as an argument list, never through a
// shell, in a process group of its own.
func (r *Runner) launch(c *command) error {
	if c.steps != nil && c.steps[c.step].do != nil {
		r.doItself(c, c.steps[c.step].do)
		return nil
	}
	argv, env := c.argv, r.opts.Env
	var guard Guard
	if c.fills != "" {
		if err := errors.Join(os.RemoveAll(c.fills), os.MkdirAll(c.fills, 0o700)); err != nil {
			return fmt.Errorf("no folder for its pictures: %w", err)
		}
	}
	if c.steps != nil {
		argv, guard = c.steps[c.step].argv, c.steps[c.step].guard
		env = append(append([]string{}, env...), c.steps[c.step].env...) // the last value of a name wins
	}
	cmd := exec.Command(argv[0], argv[1:]...)
	cmd.Dir = r.opts.Dir
	if c.kind == ExtensionKind {
		env = c.env
		cmd.Dir = c.dir
		if cmd.Dir == "" {
			dir, cleanup, err := emptyDir()
			if err != nil {
				return fmt.Errorf("no folder to run it in: %w", err)
			}
			cmd.Dir = dir
			r.mu.Lock()
			c.cleanup = cleanup
			r.mu.Unlock()
		}
	}
	cmd.Env = env
	if c.stdin != nil && (c.steps == nil || !c.steps[c.step].mute) {
		cmd.Stdin = bytes.NewReader(c.stdin)
	}
	cmd.Stdout = &stream{r: r, c: c, name: "out"}
	cmd.Stderr = &stream{r: r, c: c, name: "err"}
	// A child that keeps the output open after its program exited does not hold the command up.
	cmd.WaitDelay = 2 * time.Second
	proc.Group(cmd)
	proc.MSYSQuoting(cmd)
	if guard != nil {
		guard.Begins()
	}
	if err := proc.Start(cmd); err != nil {
		if guard != nil {
			guard.Ends(false)
		}
		return fmt.Errorf("cannot run %s: %w", programName(argv[0]), err)
	}
	if guard != nil {
		guard.Runs(cmd.Process.Pid)
	}
	done, waited := make(chan struct{}), make(chan error, 1)
	go func() {
		waited <- proc.Wait(cmd)
		close(done)
	}()
	r.mu.Lock()
	c.cmd, c.done, c.waited = cmd, done, waited
	stopping := r.closed // Close began while it started, and did not see it
	c.stopping = c.stopping || stopping
	r.mu.Unlock()
	if stopping {
		go proc.Stop(cmd, done, r.opts.Grace)
	}
	return nil
}

// doItself does a step that is the app's own work, and leaves it as a program that ended would be. There is none to stop
// meanwhile, for it takes no time.
func (r *Runner) doItself(c *command, do func() error) {
	err := do()
	if err != nil {
		fmt.Fprintln(&stream{r: r, c: c, name: "err"}, err)
	}
	done, waited := make(chan struct{}), make(chan error, 1)
	waited <- err
	close(done)
	r.mu.Lock()
	c.cmd, c.done, c.waited = nil, done, waited
	r.mu.Unlock()
}

// follow follows a started command to its end, step after step: it sends its output as it comes, at
// most once per Throttle, and stops it when its time runs out. A step that fails ends the command,
// unless it is a check.
func (r *Runner) follow(c *command) {
	timer := time.NewTimer(c.timeout)
	defer timer.Stop()
	timedOut := false
	for {
		r.mu.Lock()
		cmd, done, waited := c.cmd, c.done, c.waited
		r.mu.Unlock()
		var last time.Time
	watch:
		for {
			select {
			case <-c.dirty:
				if wait := r.opts.Throttle - time.Since(last); wait > 0 {
					select {
					case <-time.After(wait):
					case <-done:
					}
				}
				last = time.Now()
				r.publish(c)
				continue
			case <-timer.C:
				timedOut = true
				proc.Stop(cmd, done, r.opts.Grace)
			case <-done:
			}
			break watch
		}
		<-done
		err := <-waited
		back := ""
		if c.steps != nil && c.steps[c.step].guard != nil {
			back = c.steps[c.step].guard.Ends(cmd != nil && cmd.ProcessState != nil && cmd.ProcessState.Success())
		}
		r.mu.Lock()
		stopped := c.stopping
		r.mu.Unlock()
		switch {
		case timedOut:
			r.finish(c, nil, Timeout, fmt.Sprintf("it ran longer than %s and was stopped; %s", c.timeout.Round(time.Second),
				cmp.Or(back, "it may have partly completed: reload to see what changed")))
			return
		case stopped:
			r.finish(c, nil, Stopped, "the app stopped while it ran; "+cmp.Or(back, "it may have partly completed"))
			return
		}
		code := -1
		switch {
		case cmd == nil && err == nil:
			code = 0
		case cmd == nil:
			code = 1
		case cmd.ProcessState != nil:
			code = cmd.ProcessState.ExitCode()
		}
		check := c.steps != nil && c.steps[c.step].check
		if code != 0 && !check {
			r.finish(c, &code, Failed, back)
			return
		}
		if c.steps == nil || c.step+1 == len(c.steps) {
			zero := 0
			r.finish(c, &zero, Done, "")
			return
		}
		r.mu.Lock()
		c.step++
		line := c.steps[c.step].line
		c.output = append(c.output, segment{stream: "step", data: []byte(line)})
		c.size += len(line)
		r.mu.Unlock()
		if err := r.launch(c); err != nil {
			r.finish(c, nil, Error, err.Error())
			return
		}
		r.publish(c)
	}
}

// waitIdle makes a confirmed update wait until nothing uses its harness.
func (r *Runner) waitIdle(c *command, uses []string) (State, error) {
	r.mu.Lock()
	if err := r.startable(c); err != nil && !errors.Is(err, ErrBusy) {
		state := c.snapshot(r.readOnly())
		r.mu.Unlock()
		return state, err
	}
	c.state = Waiting
	c.waits = uses
	c.started = time.Time{}
	cancel, stood := make(chan struct{}), make(chan struct{})
	c.cancel, c.stood = cancel, stood
	r.running.Add(1)
	state := c.snapshot(r.readOnly())
	r.mu.Unlock()
	r.opts.Publish(Topic(c.id), state)
	go func() {
		defer close(stood)
		r.waiter(c, cancel)
	}()
	return state, nil
}

// waiter asks every Idle whether the harness is still in use, and starts the command once it is not
// (and no other command holds its lock). Cancel and Close close cancel.
func (r *Runner) waiter(c *command, cancel <-chan struct{}) {
	ticker := time.NewTicker(r.opts.Idle)
	defer ticker.Stop()
	for {
		select {
		case <-cancel:
			r.mu.Lock()
			closed := r.closed
			r.mu.Unlock()
			detail := "cancelled before it ran"
			if closed {
				detail = "the app stopped before it ran"
			}
			r.finish(c, nil, Stopped, detail)
			return
		case <-ticker.C:
		}
		uses, err := r.opts.Harnesses.InUse(context.Background(), c.harness)
		if err != nil {
			uses = []string{"forge's data, which cannot be read now"}
		}
		r.mu.Lock()
		if len(uses) == 0 && !(c.lock != "" && r.busy[c.lock]) && !r.closed && c.state == Waiting {
			c.cancel = nil // too late to cancel
			r.begin(c, false)
			r.mu.Unlock()
			_, _ = r.launchFirst(c)
			return
		}
		if len(uses) == 0 {
			uses = []string{"another command on " + c.harness}
		}
		changed := !slices.Equal(uses, c.waits)
		c.waits = uses
		state := c.snapshot(r.readOnly())
		r.mu.Unlock()
		if changed {
			r.opts.Publish(Topic(c.id), state)
		}
	}
}

// Cancel stops a command that waits, before it ran, and answers its end.
func (r *Runner) Cancel(id string) (State, error) {
	r.mu.Lock()
	c, ok := r.commands[id]
	if !ok {
		r.mu.Unlock()
		return State{}, ErrUnknown
	}
	if c.state != Waiting || c.cancel == nil {
		state := c.snapshot(r.readOnly())
		r.mu.Unlock()
		return state, ErrNotWaiting
	}
	close(c.cancel)
	c.cancel = nil
	stood := c.stood
	r.mu.Unlock()
	select {
	case <-stood:
	case <-time.After(5 * time.Second):
	}
	return r.snapshotOf(c), nil
}

func programName(path string) string {
	name := filepath.Base(path)
	return strings.TrimSuffix(strings.TrimSuffix(name, ".exe"), ".cmd")
}

// finish records a command's end: the dry run it stands for, the log, its state and the topics. What an end brings
// with it is there before that end can be seen, for who asks for the command too.
func (r *Runner) finish(c *command, exit *int, state, detail string) {
	r.mu.Lock()
	c.exit = exit
	c.detail = detail
	c.ended = r.opts.Now()
	c.cmd = nil
	c.waits = nil
	if c.locked {
		delete(r.busy, c.lock)
		c.locked = false
	}
	if c.cleanup != nil {
		c.cleanup()
		c.cleanup = nil
	}
	if c.gate != "" && c.dryRun && state == Done {
		r.dryRuns[c.gate] = c.ended
	}
	if c.gate != "" && !c.dryRun && state != Error {
		delete(r.dryRuns, c.gate) // the next delete of this run is shown its own dry run
	}
	snapshot := c.snapshot(r.readOnly())
	r.mu.Unlock()

	snapshot.State = state
	plan := c.plan
	if r.opts.Plans != nil && (strings.HasPrefix(c.kind, "run.") || c.kind == "triage.apply") {
		// The page learns from the end which plan a run.plan or an approved proposal made.
		plan = r.opts.Plans.Ended(c.kind, c.plan, snapshot)
	}
	if r.opts.Log != nil {
		started := c.started
		if started.IsZero() {
			started = c.ended // it never ran: cancelled while it waited
		}
		run := c.run.Key
		if run == "" {
			run = plan // the plan a run.plan made: it becomes a run with this key
		}
		r.opts.Log.Add(Entry{
			At: started.UnixMilli(), ID: c.id, Kind: c.kind, Run: run, Task: c.task, Line: c.line,
			State: state, Exit: exit, Millis: c.ended.Sub(started).Milliseconds(), Extension: c.extension,
			Trigger: c.trigger,
			Tool:    c.tool,
		})
	}
	r.mu.Lock()
	c.plan, c.state = plan, state
	snapshot = c.snapshot(r.readOnly())
	r.mu.Unlock()
	if r.opts.Ended != nil {
		r.opts.Ended()
	}
	if c.act != nil && r.opts.Acted != nil && state != Error {
		// Before the end goes out, too: the page that asked hears of its change before it has its answer, and
		// can tell it from somebody else's.
		end := *c.act
		end.Code = exit
		r.opts.Acted(end)
	}
	r.opts.Publish(Topic(c.id), snapshot)
	if r.opts.Log != nil {
		r.opts.Publish(RecentTopic, r.opts.Log.Recent())
	}
	if c.harness != "" && r.opts.Harnesses != nil {
		r.opts.Harnesses.Ended(c.kind, c.harness, snapshot)
	}
	r.running.Done()
}

func (r *Runner) publish(c *command) {
	r.mu.Lock()
	if c.state != Running {
		r.mu.Unlock()
		return
	}
	state := c.snapshot(r.readOnly())
	r.mu.Unlock()
	r.opts.Publish(Topic(c.id), state)
}

// Close stops the commands that still run, as a timeout would, and waits for them.
func (r *Runner) Close() {
	r.mu.Lock()
	r.closed = true
	var running []*command
	for _, c := range r.commands {
		if c.state == Running && c.cmd != nil {
			c.stopping = true
			running = append(running, c)
		}
		if c.state == Waiting && c.cancel != nil {
			close(c.cancel)
			c.cancel = nil
		}
	}
	r.mu.Unlock()
	var stopping sync.WaitGroup
	for _, c := range running {
		stopping.Add(1)
		go func(c *command) {
			defer stopping.Done()
			r.mu.Lock()
			cmd := c.cmd
			r.mu.Unlock()
			if cmd != nil {
				proc.Stop(cmd, c.done, r.opts.Grace)
			}
		}(c)
	}
	stopping.Wait()
	r.running.Wait()
}

// sweep drops the commands kept past Keep, and their topics. The caller holds mu.
func (r *Runner) sweep() {
	for id, c := range r.commands {
		if r.expired(c) {
			delete(r.commands, id)
			r.opts.Forget(Topic(id))
		}
	}
	for gate, at := range r.dryRuns {
		if r.opts.Now().Sub(at) > r.opts.Keep {
			delete(r.dryRuns, gate)
		}
	}
	// A page that prepares and never confirms cannot pile up commands.
	const most = 256
	if len(r.commands) >= most {
		var prepared []*command
		for _, c := range r.commands {
			if c.state == Prepared {
				prepared = append(prepared, c)
			}
		}
		sort.Slice(prepared, func(i, j int) bool { return prepared[i].prepared.Before(prepared[j].prepared) })
		for _, c := range prepared[:len(prepared)/2] {
			delete(r.commands, c.id)
			r.opts.Forget(Topic(c.id))
		}
	}
}

func (r *Runner) expired(c *command) bool {
	switch c.state {
	case Prepared:
		return r.opts.Now().Sub(c.prepared) > r.opts.Keep
	case Running:
		return false
	}
	return r.opts.Now().Sub(c.ended) > r.opts.Keep
}

func (r *Runner) dryRanLocked(gate string) bool {
	at, ok := r.dryRuns[gate]
	return ok && r.opts.Now().Sub(at) <= r.opts.Keep
}

// snapshot is the command's State. The caller holds mu.
func (c *command) snapshot(readOnly bool) State {
	state := State{
		ID: c.id, Kind: c.kind, Run: c.run.Key, Task: c.task, Line: c.line, Input: c.input, Copy: c.copy,
		State: c.state, Exit: c.exit, Dropped: c.dropped, Detail: c.detail, Prepared: c.prepared.UnixMilli(),
		Timeout: int(c.timeout / time.Second), DryRun: c.dryRun, Destructive: (c.gate != "" && !c.dryRun) || c.danger,
		ReadOnly: readOnly, Output: make([]Segment, 0, len(c.output)),
		Harness: c.harness, Plan: c.plan, Takes: c.takes, Step: c.step, WaitsFor: c.waits, Extension: c.extension,
		Trigger: c.trigger,
		Tool:    c.tool,
	}
	for _, s := range c.steps {
		state.Steps = append(state.Steps, s.line)
	}
	if !c.started.IsZero() {
		state.Started = c.started.UnixMilli()
	}
	if !c.ended.IsZero() {
		state.Ended = c.ended.UnixMilli()
	}
	for _, s := range c.output {
		state.Output = append(state.Output, Segment{Stream: s.stream, Text: strings.ToValidUTF8(string(s.data), "\uFFFD")})
	}
	return state
}

// stream is a command's stdout or stderr: it keeps the newest MaxOutput bytes and tells wait.
type stream struct {
	r    *Runner
	c    *command
	name string
}

func (s *stream) Write(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	s.r.mu.Lock()
	c := s.c
	if n := len(c.output); n > 0 && c.output[n-1].stream == s.name {
		c.output[n-1].data = append(c.output[n-1].data, p...)
	} else {
		c.output = append(c.output, segment{stream: s.name, data: append([]byte{}, p...)})
	}
	c.size += len(p)
	for c.size > MaxOutput {
		over := c.size - MaxOutput
		first := &c.output[0]
		if over >= len(first.data) {
			c.size -= len(first.data)
			c.dropped += int64(len(first.data))
			c.output = c.output[1:]
			continue
		}
		cut := over
		for cut < len(first.data) && !utf8.RuneStart(first.data[cut]) {
			cut++ // never half a character
		}
		first.data = first.data[cut:]
		c.size -= cut
		c.dropped += int64(cut)
	}
	s.r.mu.Unlock()
	select {
	case c.dirty <- struct{}{}:
	default:
	}
	return len(p), nil
}

func newID() string {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err) // crypto/rand does not fail on the systems the app runs on
	}
	return hex.EncodeToString(b[:])
}

func contains(list []string, value string) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}
