package launcher

import (
	"crypto/rand"
	"encoding/base64"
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
	"time"

	"github.com/Giamme/forge/dash/internal/browser"
	"github.com/Giamme/forge/dash/internal/proc"
)

// Exit codes, as `forge ui` uses them.
const (
	ExitOK         = 0
	ExitNotRunning = 1 // status: nothing is running
	ExitUsage      = 2
	ExitNotARun    = 3 // open DIR: DIR is not a forge run
	ExitState      = 4 // the state folder, its lock or the server's start failed
)

// DefaultPort is the app's preferred port (forge-ui's is 8765). A taken port falls back to a free one.
const DefaultPort = 8766

const (
	lockWait  = 10 * time.Second
	startWait = 15 * time.Second
	stopWait  = 5 * time.Second
)

// Options are what `forge dash open`, `status` and `stop` act on.
type Options struct {
	StateDir string
	Self     string // the executable to start as the server (this one)
	Build    string // this binary's build id
	Version  string // the forge version this binary was built from

	Port     int    // preferred port
	ReadOnly bool   // a server that changes nothing
	Forge    string // the forge checkout `forge dash` passed; may be empty
	Python   []string
	Dir      string // open: a run dir to open in the app; may be empty
	Browser  bool   // open: open a browser
	Tab      bool   // open: in a tab of the default browser, not a window of its own
	JSON     bool   // status: print JSON

	// Machine is the computer the browser opens on: browser.This when nil (tests stand in for it).
	Machine *browser.Machine

	Env    []string // the environment for the server; os.Environ() when nil
	Stdout io.Writer
	Stderr io.Writer
}

func (o *Options) say(format string, args ...any) {
	fmt.Fprintf(o.Stderr, "forge dash: "+format+"\n", args...)
}

// Health is the app's /app/health answer.
type Health struct {
	App      string `json:"app"`
	Version  string `json:"version"`
	Build    string `json:"build"`
	PID      int    `json:"pid"`
	ReadOnly bool   `json:"read_only"`
}

var client = &http.Client{Timeout: 2 * time.Second, Transport: &http.Transport{Proxy: nil, DisableKeepAlives: true}}

func request(method string, state *State, path string) (*http.Response, error) {
	var body io.Reader
	if method == http.MethodPost {
		body = strings.NewReader("{}")
	}
	req, err := http.NewRequest(method, "http://127.0.0.1:"+strconv.Itoa(state.Port)+path, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("X-Forge-Dash-Token", state.Token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	return client.Do(req)
}

// Confirm is the health answer of the recorded server when it is alive, answers as this app, and is
// the process the record names. A record whose pid now belongs to something else is never signalled.
func Confirm(state *State) *Health {
	if state == nil || !proc.Alive(state.PID) {
		return nil
	}
	response, err := request(http.MethodGet, state, "/app/health")
	if err != nil {
		return nil
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil
	}
	var health Health
	if json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(&health) != nil {
		return nil
	}
	if health.App != "forge-dash" || health.PID != state.PID {
		return nil
	}
	return &health
}

// Link is the address that opens the app: the token goes in the query, and the server swaps it for a
// cookie on the first request. key, when set, opens that run.
func Link(state *State, key string) string {
	link := "http://127.0.0.1:" + strconv.Itoa(state.Port) + "/?token=" + state.Token
	if key != "" {
		link += "#/runs/" + key
	}
	return link
}

// Open starts the app, or reuses the running one, prints its link and opens it.
func Open(o Options) int {
	key := ""
	if o.Dir != "" {
		_, runKey, err := RunInfo(o.Dir)
		if err != nil {
			o.say("error: %s: %v", o.Dir, err)
			return ExitNotARun
		}
		real, _ := filepath.EvalSymlinks(o.Dir)
		if abs, err := filepath.Abs(real); err == nil {
			real = abs
		}
		Register(o.Python, o.Forge, real)
		key = runKey
	}
	if err := os.MkdirAll(o.StateDir, 0o700); err != nil {
		o.say("error: cannot use %s: %v", o.StateDir, err)
		return ExitState
	}
	lock, err := AcquireLock(o.StateDir, lockWait)
	if err != nil {
		o.say("error: %v", err)
		return ExitState
	}
	state, code := o.ensure()
	lock.Release()
	if state == nil {
		return code
	}
	link := Link(state, key)
	fmt.Fprintf(o.Stdout, "forge dash: %s\n", link)
	if o.Browser {
		o.show(link)
	}
	return ExitOK
}

// ensure returns the running server, reused or newly started. Called with the lock held.
func (o *Options) ensure() (*State, int) {
	state := ReadState(o.StateDir)
	if health := Confirm(state); health != nil {
		same := state.Build == o.Build && health.Build == o.Build && state.ReadOnly == o.ReadOnly &&
			health.ReadOnly == o.ReadOnly && (o.Forge == "" || state.Forge == o.Forge)
		if same {
			return state, ExitOK
		}
		// Other code (the app was rebuilt or updated), the other mode, or another forge: replace it.
		if !stopServer(state) {
			o.say("error: the running app (pid %d) did not stop; run `forge dash stop` and try again", state.PID)
			return nil, ExitState
		}
	}
	state, err := o.start()
	if err != nil {
		hint := ""
		if _, statErr := os.Stat(filepath.Join(o.StateDir, logFile)); statErr == nil {
			hint = "; see " + filepath.Join(o.StateDir, logFile)
		}
		o.say("error: the app did not start: %v%s", err, hint)
		return nil, ExitState
	}
	if err := WriteState(o.StateDir, state); err != nil {
		_ = stopServer(state) // our own child, but unrecorded: no later command could find it
		o.say("error: cannot record the app in %s: %v", o.StateDir, err)
		return nil, ExitState
	}
	return state, ExitOK
}

var listening = regexp.MustCompile(`(?m)^forge-dash on http://127\.0\.0\.1:(\d+)/`)

// start spawns `<self> serve` detached and waits for it to listen.
func (o *Options) start() (*State, error) {
	token, err := NewToken()
	if err != nil {
		return nil, err
	}
	logPath := filepath.Join(o.StateDir, logFile)
	logFile, err := openRegular(logPath, os.O_WRONLY|os.O_CREATE|os.O_TRUNC)
	if err != nil {
		return nil, err
	}
	defer logFile.Close()
	args := []string{"serve", "--state", o.StateDir, "--port", strconv.Itoa(o.Port)}
	if o.Forge != "" {
		args = append(args, "--forge", o.Forge)
	}
	if o.ReadOnly {
		args = append(args, "--read-only")
	}
	cmd := exec.Command(o.Self, args...)
	cmd.Dir = o.StateDir
	env := o.Env
	if env == nil {
		env = os.Environ()
	}
	cmd.Env = append(absoluteForgeEnv(env), "FORGE_DASH_TOKEN="+token)
	cmd.Stdin = nil
	cmd.Stdout = logFile
	cmd.Stderr = logFile
	proc.Detach(cmd)
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	exited := make(chan error, 1)
	go func() { exited <- cmd.Wait() }()
	deadline := time.After(startWait)
	tick := time.NewTicker(50 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case err := <-exited:
			if err == nil {
				err = errors.New("it exited")
			}
			return nil, err
		case <-deadline:
			_ = cmd.Process.Kill()
			return nil, fmt.Errorf("it did not listen within %s", startWait)
		case <-tick.C:
			data, _ := os.ReadFile(logPath)
			match := listening.FindSubmatch(data)
			if match == nil {
				continue
			}
			port, _ := strconv.Atoi(string(match[1]))
			return &State{
				PID: cmd.Process.Pid, Port: port, Build: o.Build, Version: o.Version, Token: token,
				ReadOnly: o.ReadOnly, Forge: o.Forge, Log: logPath,
				Started: time.Now().UTC().Format(time.RFC3339),
			}, nil
		}
	}
}

// NewToken is 32 random bytes, URL-safe.
func NewToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// absoluteForgeEnv makes FORGE_REGISTRY and FORGE_DATA_HOME absolute: the server runs in the state
// folder, not in the shell's, so a relative value would name another place (forge-ui's launcher does
// the same; a FORGE_DATA_HOME starting with ~ is left for its reader to expand).
func absoluteForgeEnv(env []string) []string {
	out := make([]string, 0, len(env))
	for _, entry := range env {
		name, value, _ := strings.Cut(entry, "=")
		if name == "FORGE_DASH_TOKEN" {
			continue
		}
		if (name == "FORGE_REGISTRY" || name == "FORGE_DATA_HOME") && value != "" && !filepath.IsAbs(value) &&
			!(name == "FORGE_DATA_HOME" && strings.HasPrefix(value, "~")) {
			if abs, err := filepath.Abs(value); err == nil {
				entry = name + "=" + abs
			}
		}
		out = append(out, entry)
	}
	return out
}

// stopServer asks a confirmed server to shut down (it stops what it started), then signals it if it
// is still there. True once it is gone.
func stopServer(state *State) bool {
	if response, err := request(http.MethodPost, state, "/app/shutdown"); err == nil {
		response.Body.Close()
	}
	if proc.WaitGone(state.PID, stopWait) {
		return true
	}
	_ = proc.Terminate(state.PID)
	return proc.WaitGone(state.PID, 2*time.Second)
}

// StatusInfo is what `status --json` prints.
type StatusInfo struct {
	Running  bool   `json:"running"`
	PID      int    `json:"pid,omitempty"`
	Port     int    `json:"port,omitempty"`
	URL      string `json:"url,omitempty"`
	Version  string `json:"version,omitempty"`
	Build    string `json:"build,omitempty"`
	Started  string `json:"started,omitempty"`
	Log      string `json:"log,omitempty"`
	ReadOnly bool   `json:"read_only,omitempty"`
	Forge    string `json:"forge,omitempty"`
}

// Status reports the running app: exit 0 when it runs, 1 when not.
func Status(o Options) int {
	state := ReadState(o.StateDir)
	health := Confirm(state)
	if health == nil {
		if o.JSON {
			fmt.Fprintln(o.Stdout, `{"running": false}`)
		} else {
			fmt.Fprintln(o.Stdout, "forge dash: not running")
		}
		return ExitNotRunning
	}
	info := StatusInfo{Running: true, PID: state.PID, Port: state.Port, URL: "http://127.0.0.1:" + strconv.Itoa(state.Port) + "/",
		Version: health.Version, Build: health.Build, Started: state.Started, Log: state.Log, ReadOnly: health.ReadOnly,
		Forge: state.Forge}
	if o.JSON {
		data, _ := json.Marshal(info)
		fmt.Fprintln(o.Stdout, string(data))
		return ExitOK
	}
	mode := "read-write"
	if info.ReadOnly {
		mode = "read-only"
	}
	fmt.Fprintf(o.Stdout, "forge dash: running at %s (pid %d, started %s, %s); `forge dash open` prints its link\n",
		info.URL, info.PID, info.Started, mode)
	return ExitOK
}

// Stop ends the running app and everything it started. It exits 0 when nothing was running too.
func Stop(o Options) int {
	if info, err := os.Stat(o.StateDir); err != nil || !info.IsDir() {
		fmt.Fprintln(o.Stdout, "forge dash: not running")
		return ExitOK
	}
	lock, err := AcquireLock(o.StateDir, lockWait)
	if err != nil {
		o.say("warning: %v", err)
		return ExitOK
	}
	defer lock.Release()
	state := ReadState(o.StateDir)
	if Confirm(state) != nil {
		if stopServer(state) {
			fmt.Fprintln(o.Stdout, "forge dash: stopped")
		} else {
			o.say("warning: pid %d did not exit", state.PID)
			return ExitOK
		}
	} else {
		fmt.Fprintln(o.Stdout, "forge dash: not running")
		if state != nil && proc.Alive(state.PID) {
			return ExitOK // a live pid the health check could not vouch for: leave it and its record alone
		}
	}
	_ = RemoveState(o.StateDir)
	return ExitOK
}
