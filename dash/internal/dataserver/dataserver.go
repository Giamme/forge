// Package dataserver runs forge-ui's server as the app's data server: the app asks it for run data
// instead of reading run folders itself (decided 2026-12-16), so forge stays the one source of truth.
//
// The supervisor starts `forge_ui` on a private port with no browser, checks /api/health, restarts it
// with a backoff when it dies or stops answering, restarts it at once when forge-ui's code on disk
// changes under it (forge was updated), and stops it with the app.
package dataserver

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/proc"
)

// States of the data server, as the page shows them.
const (
	Starting = "starting"  // being started, or restarted after forge was updated
	Up       = "up"        // answering /api/health
	Down     = "down"      // exited or stopped answering; a restart is scheduled
	Stopped  = "stopped"   // the app is shutting down
	NoPython = "no-python" // nothing to run it with
	NoForge  = "no-forge"  // no usable forge was found
)

// Config is how to run the data server.
type Config struct {
	Python   []string // the interpreter, e.g. ["/usr/bin/python3"]
	Root     string   // the forge checkout or package
	Registry string   // forge's run registry, so the app lists the runs `forge ui open` lists
	Env      []string // the environment to start from; FORGE_* names are filtered (see ForgeEnv)
	// Token goes to forge-ui in FORGE_UI_TOKEN, never on its command line, which every user of the
	// machine can read. forge-ui then answers nothing but /api/health without it (TokenHeader), reads
	// included. New makes one when it is empty.
	Token string
	// Folders is the file with the folders that the user opened as projects (internal/opened), which forge-ui lists with
	// those its runs worked in. It is in the environment, where a forge too old to know of it takes no notice.
	Folders string

	// IdleExit makes the server exit by itself after that many seconds without a request. The health
	// check asks every HealthEvery, so this only fires when the app died without stopping it.
	IdleExit    int
	HealthEvery time.Duration
	HealthWait  time.Duration // how long one health check may take
	BuildEvery  time.Duration // how often to compare forge-ui's code on disk with the running build
	StartWait   time.Duration // how long a start may take before it counts as failed
	MinBackoff  time.Duration // the first wait before a restart; it doubles up to MaxBackoff
	MaxBackoff  time.Duration
	// FailLimit is how many health checks may fail in a row before the server is restarted. A server that ended is
	// seen at once, so this is for one that hangs, and must not take a busy computer for that: it is silent for
	// HealthWait times FailLimit first.
	FailLimit int
}

func (c *Config) defaults() {
	if c.IdleExit == 0 {
		c.IdleExit = 120
	}
	if c.HealthEvery == 0 {
		c.HealthEvery = 2 * time.Second
	}
	if c.HealthWait == 0 {
		c.HealthWait = 5 * time.Second
	}
	if c.BuildEvery == 0 {
		c.BuildEvery = 10 * time.Second
	}
	if c.StartWait == 0 {
		c.StartWait = 20 * time.Second
	}
	if c.MinBackoff == 0 {
		c.MinBackoff = time.Second
	}
	if c.MaxBackoff == 0 {
		c.MaxBackoff = 30 * time.Second
	}
	if c.FailLimit == 0 {
		c.FailLimit = 4
	}
}

// Status is the data server's state, sent to the page on every change.
type Status struct {
	State    string `json:"state"`
	Port     int    `json:"port,omitempty"`
	PID      int    `json:"pid,omitempty"`
	Version  string `json:"version,omitempty"`
	Build    string `json:"build,omitempty"`
	Restarts int    `json:"restarts"`
	Error    string `json:"error,omitempty"`
	// RetryIn is the delay before the next start, in seconds, while Down.
	RetryIn int    `json:"retry_in,omitempty"`
	Since   string `json:"since"`
}

// Health is forge-ui's /api/health answer.
type Health struct {
	App      string `json:"app"`
	Version  string `json:"version"`
	Build    string `json:"build"`
	PID      int    `json:"pid"`
	Controls bool   `json:"controls"`
}

// Supervisor owns one data server process at a time.
type Supervisor struct {
	cfg      Config
	onChange func(Status)

	mu     sync.Mutex
	status Status
}

// TokenHeader carries the data server's token on every request the app sends it.
const TokenHeader = "X-Forge-UI-Token"

// New returns a supervisor; Run starts it. onChange, when not nil, is called with every new status.
func New(cfg Config, onChange func(Status)) *Supervisor {
	cfg.defaults()
	if cfg.Token == "" {
		buf := make([]byte, 32)
		_, _ = rand.Read(buf) // never fails (Go 1.24)
		cfg.Token = base64.RawURLEncoding.EncodeToString(buf)
	}
	s := &Supervisor{cfg: cfg, onChange: onChange}
	s.status = Status{State: Starting, Since: now()}
	return s
}

// Fail puts the supervisor in a state that Run will never leave, for an app that cannot run a data
// server at all (no forge, no Python).
func Fail(state, reason string, onChange func(Status)) *Supervisor {
	s := &Supervisor{onChange: onChange, status: Status{State: state, Error: reason, Since: now()}}
	return s
}

// Status is the current status.
func (s *Supervisor) Status() Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.status
}

// Started waits for a data server that is being started, for as long as ctx lets it. Whoever starts the app with something to
// do in it, such as a folder to open, asks before forge's data is there.
func (s *Supervisor) Started(ctx context.Context) {
	for s.Status().State == Starting {
		select {
		case <-ctx.Done():
			return
		case <-time.After(20 * time.Millisecond):
		}
	}
}

// Token is what every request to the data server carries in TokenHeader; empty when there is none.
func (s *Supervisor) Token() string {
	return s.cfg.Token
}

// Target is the port the data server answers on, when it is up.
func (s *Supervisor) Target() (int, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.status.Port, s.status.State == Up
}

func (s *Supervisor) set(change func(*Status)) {
	s.mu.Lock()
	before := s.status
	change(&s.status)
	if s.status.State != before.State {
		s.status.Since = now()
	}
	after := s.status
	s.mu.Unlock()
	if s.onChange != nil && after != before {
		s.onChange(after)
	}
}

func now() string { return time.Now().UTC().Format(time.RFC3339) }

// Run keeps a data server running until ctx is done, then stops it and returns.
func (s *Supervisor) Run(ctx context.Context) {
	if s.cfg.Root == "" {
		<-ctx.Done() // a supervisor made by Fail: nothing to run
		return
	}
	backoff := s.cfg.MinBackoff
	for {
		if ctx.Err() != nil {
			s.set(func(st *Status) { *st = Status{State: Stopped, Restarts: st.Restarts} })
			return
		}
		started := time.Now()
		child, err := s.start(ctx)
		var reason string
		updated := false
		if err == nil {
			reason, updated = s.watch(ctx, child)
			child.stop()
		} else {
			reason = err.Error()
		}
		if ctx.Err() != nil {
			s.set(func(st *Status) { *st = Status{State: Stopped, Restarts: st.Restarts} })
			return
		}
		if updated {
			// forge-ui's code changed under it: start the new code at once.
			s.set(func(st *Status) {
				*st = Status{State: Starting, Restarts: st.Restarts + 1, Error: reason}
			})
			backoff = s.cfg.MinBackoff
			continue
		}
		if time.Since(started) > time.Minute {
			backoff = s.cfg.MinBackoff // it ran for a while: this is a new failure, not a crash loop
		}
		wait := backoff
		s.set(func(st *Status) {
			*st = Status{State: Down, Restarts: st.Restarts + 1, Error: reason, RetryIn: int((wait + time.Second - 1) / time.Second)}
		})
		select {
		case <-ctx.Done():
		case <-time.After(wait):
		}
		backoff *= 2
		if backoff > s.cfg.MaxBackoff {
			backoff = s.cfg.MaxBackoff
		}
		if ctx.Err() == nil {
			s.set(func(st *Status) { *st = Status{State: Starting, Restarts: st.Restarts} })
		}
	}
}

// child is one running data server process.
type child struct {
	cmd    *exec.Cmd
	port   int
	done   chan struct{} // closed once the process has exited
	stderr *tail
	err    error // the process's exit, once done is closed
}

func (c *child) stop() {
	proc.Stop(c.cmd, c.done, 3*time.Second)
}

func (c *child) exitReason() string {
	reason := "the data server exited"
	if c.err != nil {
		reason += " (" + c.err.Error() + ")"
	}
	if last := c.stderr.last(); last != "" {
		reason += ": " + last
	}
	return reason
}

var listening = regexp.MustCompile(`^forge-ui on http://127\.0\.0\.1:(\d+)/`)

// bootstrap runs forge-ui's documented entry point (`python3 -m forge_ui`, ui/forge_ui/__main__.py)
// in isolated mode: no PYTHON* variables, no user site-packages, nothing from the current folder. The
// first argument is the folder that holds forge_ui.
const bootstrap = "import sys; sys.path.insert(0, sys.argv.pop(1)); from forge_ui.__main__ import main; sys.exit(main(sys.argv[1:]))"

// Command is the argv that starts the data server. It is always --read-only: the app's changes go
// through forge commands, never through the data server's write routes, so none answers, whoever asks.
func (c Config) Command() []string {
	argv := append([]string{}, c.Python...)
	return append(argv, "-X", "utf8", "-I", "-c", bootstrap, filepath.Join(c.Root, "ui"),
		"--port", "0", "--quiet", "--registry-dir", c.Registry, "--idle-exit", strconv.Itoa(c.IdleExit),
		"--read-only")
}

func (s *Supervisor) start(ctx context.Context) (*child, error) {
	argv := s.cfg.Command()
	// It stands where the app does (cmd.Dir is empty), and not in forge's folder: on Windows nothing could take the place of a
	// folder that a program stands in, and so forge could not be updated while the app runs.
	cmd := exec.Command(argv[0], argv[1:]...)
	cmd.Env = append(ForgeEnv(s.cfg.Env), "FORGE_UI_TOKEN="+s.cfg.Token, "FORGE_UI_FOLDERS="+s.cfg.Folders)
	cmd.Stdin = nil
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	errPipe, err := cmd.StderrPipe()
	if err != nil {
		return nil, err
	}
	proc.Group(cmd)
	if err := proc.Start(cmd); err != nil {
		return nil, fmt.Errorf("cannot start the data server: %w", err)
	}
	c := &child{cmd: cmd, done: make(chan struct{}), stderr: newTail(20)}
	ports := make(chan int, 1)
	var readers sync.WaitGroup
	readers.Add(2)
	go func() {
		defer readers.Done()
		scanner := bufio.NewScanner(stdout)
		for scanner.Scan() {
			if match := listening.FindStringSubmatch(scanner.Text()); match != nil {
				port, _ := strconv.Atoi(match[1])
				select {
				case ports <- port:
				default:
				}
			}
		}
	}()
	go func() {
		defer readers.Done()
		c.stderr.read(errPipe)
	}()
	go func() {
		readers.Wait() // Wait closes the pipes: read everything first
		c.err = proc.Wait(cmd)
		close(c.done)
	}()
	select {
	case c.port = <-ports:
	case <-c.done:
		return nil, errors.New(c.exitReason())
	case <-ctx.Done():
		c.stop()
		return nil, ctx.Err()
	case <-time.After(s.cfg.StartWait):
		c.stop()
		return nil, fmt.Errorf("the data server did not start within %s", s.cfg.StartWait)
	}
	health, err := s.health(c.port)
	if err != nil {
		c.stop()
		return nil, fmt.Errorf("the data server does not answer: %w", err)
	}
	s.set(func(st *Status) {
		*st = Status{State: Up, Port: c.port, PID: cmd.Process.Pid, Version: health.Version, Build: health.Build, Restarts: st.Restarts}
	})
	return c, nil
}

// endsWithin is how long a data server that no longer answers gets to end by itself.
const endsWithin = 2 * time.Second

// watch returns why the child must go: it exited, stopped answering, or (updated) runs old code.
func (s *Supervisor) watch(ctx context.Context, c *child) (reason string, updated bool) {
	healthTick := time.NewTicker(s.cfg.HealthEvery)
	defer healthTick.Stop()
	buildTick := time.NewTicker(s.cfg.BuildEvery)
	defer buildTick.Stop()
	failed := 0
	for {
		select {
		case <-ctx.Done():
			return "", false
		case <-c.done:
			return c.exitReason(), false
		case <-healthTick.C:
			// No pid comparison: the process holds its port while it lives (its exit is c.done), and on
			// Windows a venv's python.exe starts the real interpreter as a child with another pid.
			_, err := s.health(c.port)
			if err != nil {
				failed++
				if failed < s.cfg.FailLimit {
					continue
				}
				// One that is ending stops answering before its end is seen. How it ended, and what it said last, tell
				// more than that it is silent.
				select {
				case <-c.done:
					return c.exitReason(), false
				case <-ctx.Done():
					return "", false
				case <-time.After(endsWithin):
					return "the data server stopped answering: " + err.Error(), false
				}
			}
			failed = 0
		case <-buildTick.C:
			disk, err := BuildID(s.cfg.Root)
			running := s.Status().Build
			if err == nil && running != "" && disk != running {
				return "forge was updated: restarting the data server on the new code", true
			}
		}
	}
}

var direct = &http.Transport{Proxy: nil, DisableKeepAlives: true}

func (s *Supervisor) health(port int) (Health, error) {
	var health Health
	client := &http.Client{Timeout: s.cfg.HealthWait, Transport: direct}
	response, err := client.Get("http://127.0.0.1:" + strconv.Itoa(port) + "/api/health")
	if err != nil {
		return health, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return health, fmt.Errorf("/api/health answered %d", response.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(&health); err != nil {
		return health, err
	}
	if health.App != "forge-ui" {
		return health, fmt.Errorf("the server on port %d is not forge-ui", port)
	}
	return health, nil
}

// BuildID is forge-ui's build id of the code on disk under root, computed as forge_ui.build_id()
// computes it: sha256 over ui/forge_ui/*.py sorted by name, each file's name then its bytes.
func BuildID(root string) (string, error) {
	dir := filepath.Join(root, "ui", "forge_ui")
	entries, err := os.ReadDir(dir) // sorted by name; no pattern, for which a sign in root's own name could mean something
	if err != nil {
		return "", err
	}
	digest, files := sha256.New(), 0
	for _, entry := range entries {
		if !strings.HasSuffix(entry.Name(), ".py") {
			continue
		}
		data, err := os.ReadFile(filepath.Join(dir, entry.Name()))
		if err != nil {
			return "", err
		}
		digest.Write([]byte(entry.Name()))
		digest.Write(data)
		files++
	}
	if files == 0 {
		return "", fmt.Errorf("no forge-ui code in %s", dir)
	}
	return hex.EncodeToString(digest.Sum(nil)), nil
}

// CLIEnvNames are the forge settings forge-ui's CLI calls need (ui/forge_ui/control.py CLI_ENV_NAMES).
// They pass through; every other FORGE_* variable is dropped, as `forge ui open` drops them, so the
// data server behaves the same whatever shell started the app.
var CLIEnvNames = []string{"FORGE_REGISTRY", "FORGE_DATA_HOME", "FORGE_DATASET"}

// ForgeEnv is env without the FORGE_* variables forge's commands must not see: the environment of the
// data server and of every forge command the app runs.
func ForgeEnv(env []string) []string {
	out := make([]string, 0, len(env))
	for _, entry := range env {
		name, _, _ := strings.Cut(entry, "=")
		if strings.HasPrefix(strings.ToUpper(name), "FORGE_") && !contains(CLIEnvNames, name) {
			continue
		}
		out = append(out, entry)
	}
	return out
}

func contains(list []string, value string) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}

// tail keeps the last lines of a stream, for saying why a process exited.
type tail struct {
	mu    sync.Mutex
	lines []string
	max   int
}

func newTail(max int) *tail { return &tail{max: max} }

func (t *tail) read(r io.Reader) {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 64<<10), 1<<20)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		t.mu.Lock()
		t.lines = append(t.lines, line)
		if len(t.lines) > t.max {
			t.lines = t.lines[len(t.lines)-t.max:]
		}
		t.mu.Unlock()
	}
}

func (t *tail) last() string {
	t.mu.Lock()
	defer t.mu.Unlock()
	if len(t.lines) == 0 {
		return ""
	}
	return t.lines[len(t.lines)-1]
}
