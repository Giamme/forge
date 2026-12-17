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
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os/exec"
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
	// ErrDryRunFirst: a delete runs only after its dry run, with the same choices, was shown.
	ErrDryRunFirst = errors.New("run the dry run first: a delete runs only after its dry run, with the same choices, was shown")
)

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
}

// Segment is output from one stream, in order with the others.
type Segment struct {
	Stream string `json:"stream"` // "out" or "err"
	Text   string `json:"text"`
}

// State is a command as the page shows it: the "command:<id>" topic, and every endpoint's answer.
type State struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	Run  string `json:"run,omitempty"`  // the run's key
	Task string `json:"task,omitempty"` // the task it is about, if any
	// Line is the command as it runs, quoted for a POSIX shell: what the dialog shows under "Will run".
	Line string `json:"line"`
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
	done     chan struct{} // closed once the process is gone
	dirty    chan struct{} // output arrived since the last update
}

type segment struct {
	stream string
	data   []byte
}

// New returns a Runner.
func New(opts Options) *Runner {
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
	if opts.Publish == nil {
		opts.Publish = func(string, any) {}
	}
	if opts.Forget == nil {
		opts.Forget = func(string) {}
	}
	return &Runner{opts: opts, commands: map[string]*command{}, busy: map[string]bool{}, dryRuns: map[string]time.Time{}}
}

// ReadOnly says whether every run is refused.
func (r *Runner) ReadOnly() bool { return r.opts.ReadOnly }

// Prepare checks a request, builds its command and keeps it for Start. Nothing runs. The answer is the
// command as the dialog shows it; its topic carries the same.
func (r *Runner) Prepare(ctx context.Context, body []byte) (State, error) {
	if r.opts.Unavailable != "" {
		return State{}, &Unavailable{Detail: r.opts.Unavailable}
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
	if r.opts.Timeouts > 0 {
		timeout = r.opts.Timeouts
	}
	argv := append(append([]string{}, r.opts.Program...), built.args...)
	shown := append([]string{r.opts.Shown}, built.args...)
	c := &command{
		kind: req.Kind, run: run, task: req.Task, argv: argv, timeout: timeout,
		line: Line(shown), input: built.input, lock: run.Dir, state: Prepared, dryRun: built.dryRun,
	}
	if built.input != "" {
		c.stdin = []byte(built.input)
		c.copy = "printf '%s' " + Quote(built.input) + " | " + c.line
	} else {
		c.copy = c.line
	}
	if built.gate != "" {
		c.gate = run.Dir + "\x00" + built.gate
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return State{}, errors.New("the app is stopping")
	}
	r.sweep()
	// A read-only app runs nothing, so it shows a delete beside its dry run, both to copy.
	if c.gate != "" && !c.dryRun && !r.opts.ReadOnly && !r.dryRanLocked(c.gate) {
		return State{}, ErrDryRunFirst
	}
	c.id = newID()
	c.prepared = r.opts.Now()
	r.commands[c.id] = c
	state := c.snapshot(r.opts.ReadOnly)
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
	return c.snapshot(r.opts.ReadOnly), true
}

// Start runs a prepared command, once. It returns as soon as the process started; its topic follows it.
func (r *Runner) Start(id string) (State, error) {
	r.mu.Lock()
	c, ok := r.commands[id]
	if !ok || r.expired(c) {
		r.mu.Unlock()
		return State{}, ErrUnknown
	}
	switch {
	case r.opts.ReadOnly:
		r.mu.Unlock()
		return c.snapshot(true), ErrReadOnly
	case c.state != Prepared:
		r.mu.Unlock()
		return c.snapshot(false), ErrStarted
	case r.closed:
		r.mu.Unlock()
		return c.snapshot(false), errors.New("the app is stopping")
	case c.lock != "" && r.busy[c.lock]:
		r.mu.Unlock()
		return c.snapshot(false), ErrBusy
	case c.gate != "" && !c.dryRun && !r.dryRanLocked(c.gate):
		r.mu.Unlock()
		return c.snapshot(false), ErrDryRunFirst
	}
	if c.lock != "" {
		r.busy[c.lock] = true
	}
	c.state = Running
	c.started = r.opts.Now()
	c.done = make(chan struct{})
	c.dirty = make(chan struct{}, 1)
	r.running.Add(1)
	r.mu.Unlock()

	cmd := exec.Command(c.argv[0], c.argv[1:]...)
	cmd.Dir = r.opts.Dir
	cmd.Env = r.opts.Env
	if c.stdin != nil {
		cmd.Stdin = bytes.NewReader(c.stdin)
	}
	cmd.Stdout = &stream{r: r, c: c, name: "out"}
	cmd.Stderr = &stream{r: r, c: c, name: "err"}
	// A child that keeps the output open after forge exited does not hold the command up.
	cmd.WaitDelay = 2 * time.Second
	proc.Group(cmd)
	if err := cmd.Start(); err != nil {
		r.finish(c, nil, Error, "cannot run forge: "+err.Error())
		state, _ := r.Get(id)
		return state, nil
	}
	r.mu.Lock()
	c.cmd = cmd
	state := c.snapshot(false)
	stopping := r.closed // Close began while it started, and did not see it
	c.stopping = stopping
	r.mu.Unlock()
	r.opts.Publish(Topic(c.id), state)
	go r.wait(c, cmd)
	if stopping {
		go proc.Stop(cmd, c.done, r.opts.Grace)
	}
	return state, nil
}

// wait follows a started command to its end: it sends its output as it comes, at most once per
// Throttle, and stops it when its time runs out.
func (r *Runner) wait(c *command, cmd *exec.Cmd) {
	waited := make(chan error, 1)
	go func() {
		waited <- cmd.Wait()
		close(c.done)
	}()
	timer := time.NewTimer(c.timeout)
	defer timer.Stop()
	timedOut := false
	var last time.Time
	for {
		select {
		case <-c.dirty:
			if wait := r.opts.Throttle - time.Since(last); wait > 0 {
				select {
				case <-time.After(wait):
				case <-c.done:
				}
			}
			last = time.Now()
			r.publish(c)
			continue
		case <-timer.C:
			timedOut = true
			proc.Stop(cmd, c.done, r.opts.Grace)
		case <-c.done:
		}
		break
	}
	<-c.done
	<-waited
	r.mu.Lock()
	stopped := c.stopping
	r.mu.Unlock()
	switch {
	case timedOut:
		r.finish(c, nil, Timeout, fmt.Sprintf("it ran longer than %s and was stopped; it may have partly completed: "+
			"reload to see what changed", c.timeout.Round(time.Second)))
	case stopped:
		r.finish(c, nil, Stopped, "the app stopped while it ran; it may have partly completed")
	default:
		code := -1
		if cmd.ProcessState != nil {
			code = cmd.ProcessState.ExitCode()
		}
		state := Done
		if code != 0 {
			state = Failed
		}
		r.finish(c, &code, state, "")
	}
}

// finish records a command's end: its state, the dry run it stands for, the log and the topics.
func (r *Runner) finish(c *command, exit *int, state, detail string) {
	r.mu.Lock()
	c.exit = exit
	c.detail = detail
	c.ended = r.opts.Now()
	c.cmd = nil
	c.state = state
	if c.lock != "" {
		delete(r.busy, c.lock)
	}
	if c.gate != "" && c.dryRun && c.state == Done {
		r.dryRuns[c.gate] = c.ended
	}
	if c.gate != "" && !c.dryRun && c.state != Error {
		delete(r.dryRuns, c.gate) // the next delete of this run is shown its own dry run
	}
	snapshot := c.snapshot(r.opts.ReadOnly)
	r.mu.Unlock()

	r.opts.Publish(Topic(c.id), snapshot)
	if r.opts.Log != nil {
		r.opts.Log.Add(Entry{
			At: c.started.UnixMilli(), ID: c.id, Kind: c.kind, Run: c.run.Key, Task: c.task, Line: c.line,
			State: c.state, Exit: exit, Millis: c.ended.Sub(c.started).Milliseconds(),
		})
		r.opts.Publish(RecentTopic, r.opts.Log.Recent())
	}
	r.running.Done()
}

func (r *Runner) publish(c *command) {
	r.mu.Lock()
	if c.state != Running {
		r.mu.Unlock()
		return
	}
	state := c.snapshot(r.opts.ReadOnly)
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
		Timeout: int(c.timeout / time.Second), DryRun: c.dryRun, Destructive: c.gate != "" && !c.dryRun,
		ReadOnly: readOnly, Output: make([]Segment, 0, len(c.output)),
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
