package launcher

import (
	"bytes"
	"cmp"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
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
	ExitNotARun    = 3 // open DIR: DIR is no forge run, nor a folder that can be a project
	ExitState      = 4 // the state folder, its lock or the server's start failed
	ExitInUse      = 6 // open, stop: the running app has terminals open, and nobody said to end them
)

// DefaultPort is the app's preferred port (forge-ui's is 8765). A taken port falls back to a free one.
const DefaultPort = 8766

const (
	lockWait  = 10 * time.Second
	startWait = 15 * time.Second
	stopWait  = 5 * time.Second
	// An app that is there may take long to answer: a computer that swaps, or one that just woke up.
	silentWait = 10 * time.Second
	showWait   = 3 * time.Second // show holds up the run that asks for it
)

// Options are what `forge dash open`, `show`, `status` and `stop` act on.
type Options struct {
	StateDir string
	Self     string // the executable to start as the server (this one)
	Build    string // this binary's build id
	Version  string // the forge version this binary was built from

	Port     int    // preferred port
	ReadOnly bool   // a server that changes nothing
	Forge    string // the forge checkout `forge dash` passed; may be empty
	Python   []string
	Dir      string // open: what to open in the app, a run dir or the folder of a project; may be empty
	Browser  bool   // open: open a browser
	Tab      bool   // open: in a tab of the default browser, not a window of its own
	NoExt    bool   // open: a window with nothing in it that an extension adds
	JSON     bool   // status, icon: print JSON
	Force    bool   // open, stop: end the running app even when it has terminals open, or does not answer
	Keep     bool   // open: a running app that has terminals open stays, also where another would take its place
	Inside   bool   // show: this is a terminal of the app itself, which has the run in it already
	Remove   bool   // icon: take it away
	Once     bool   // icon: add it only when the app never had one
	Sandbox  string // the sandbox of an agent that this command runs in (proc.AgentSandbox); mostly empty
	// Patience is how long open, status and stop wait for a running app that does not answer; the
	// default is silentWait.
	Patience time.Duration
	asItIs   bool // show: a running app stays, whatever its build, its mode and its forge

	// Ask puts a yes/no question to the person at the keyboard; nil when nobody is there to answer
	// (the command's input is not a terminal), and then the answer is no.
	Ask func(question string) bool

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
	// Terminals are the titles of the terminals running in the app, and Commands the lines of those it runs for the person,
	// such as an update of an agent: ending the app ends them.
	Terminals []string `json:"terminals"`
	Commands  []string `json:"commands"`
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

// Request sends one request to the running app that state names, with its token: body (nil for none)
// goes as JSON, and a JSON answer is decoded into into (when not nil). It returns the status code.
// `forge dash ext` uses it, so the app that keeps the consent file in memory is the one that changes it.
func Request(state *State, method, path string, body, into any) (int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	return RequestContext(ctx, state, method, path, body, into)
}

// RequestContext is Request bounded by ctx alone, for a call that waits for the user (an AI's tool
// call that changes something waits for the confirm dialog).
func RequestContext(ctx context.Context, state *State, method, path string, body, into any) (int, error) {
	var reader io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return 0, err
		}
		reader = bytes.NewReader(data)
	}
	req, err := http.NewRequestWithContext(ctx, method, "http://127.0.0.1:"+strconv.Itoa(state.Port)+path, reader)
	if err != nil {
		return 0, err
	}
	req.Header.Set("X-Forge-Dash-Token", state.Token)
	if reader != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	response, err := (&http.Client{Transport: client.Transport}).Do(req)
	if err != nil {
		return 0, err
	}
	defer response.Body.Close()
	if into != nil {
		if err := json.NewDecoder(io.LimitReader(response.Body, 32<<20)).Decode(into); err != nil {
			return response.StatusCode, fmt.Errorf("the app's answer does not read: %w", err)
		}
	}
	return response.StatusCode, nil
}

// Confirm is the health answer of the recorded server when it is alive, answers as this app, and is
// the process the record names. A record whose pid now belongs to something else is never signalled.
func Confirm(state *State) *Health {
	health, _ := look(state)
	return health
}

// look is Confirm, and says when there is no answer although the recorded server still runs: it is not
// gone then, and another one beside it would leave it, its terminals and what its extensions do to run on
// where no command finds them.
func look(state *State) (health *Health, silent bool) {
	// From the sandbox of an agent the pid says nothing, for the list of processes is another one; the address may still answer.
	if state == nil || !proc.Alive(state.PID) && proc.AgentSandbox() == "" {
		return nil, false
	}
	health = &Health{}
	response, err := request(http.MethodGet, state, "/app/health")
	if err == nil {
		defer response.Body.Close()
		err = json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(health)
	}
	if err != nil {
		// Refused, or no health: another program has the pid or the port by now. Only silence can be the app.
		var late net.Error
		return nil, errors.As(err, &late) && late.Timeout() && state.isProcess()
	}
	if response.StatusCode != http.StatusOK || health.App != "forge-dash" || health.PID != state.PID {
		return nil, false
	}
	return health, false
}

// notInSandbox says that a command is one for outside of the sandbox.
func (o *Options) notInSandbox(command string) int {
	o.say("error: `forge dash %s` does not work in %s. Run it outside of the sandbox.", command, o.Sandbox)
	return ExitState
}

// isProcess says whether the process with the record's pid runs the program that was started as the
// server. After a restart of the computer the pid may be anything's.
func (s *State) isProcess() bool {
	started := []string{"forge-dash"}
	if s.Program != "" {
		started = []string{programName(s.Program)}
		if real, err := filepath.EvalSymlinks(s.Program); err == nil {
			started = append(started, programName(real)) // which of the two a system tells differs
		}
	}
	program := proc.Program(s.PID)
	return program != "" && slices.Contains(started, programName(program))
}

func programName(path string) string {
	return strings.TrimSuffix(strings.ToLower(filepath.Base(path)), ".exe")
}

// await is look, with patience for an app that is there and does not answer.
func (o *Options) await(state *State) (health *Health, silent bool) {
	patience := o.Patience
	if patience == 0 {
		patience = silentWait
	}
	deadline := time.Now().Add(patience)
	health, silent = look(state)
	if silent && time.Now().Before(deadline) {
		o.say("the running app (pid %d) does not answer yet; waiting for it", state.PID)
	}
	for silent && time.Now().Before(deadline) {
		time.Sleep(100 * time.Millisecond)
		health, silent = look(state)
	}
	return health, silent
}

// endSilent ends an app that does not answer, when --force or the person at the keyboard says so: it
// cannot say which terminals are open in it. command is the one to run again with --force.
func (o *Options) endSilent(state *State, command string) bool {
	if !o.Force {
		if o.Ask == nil {
			o.say("error: the running app (pid %d) does not answer, so it cannot say whether terminals are open in it. "+
				"Try again in a moment, or run `forge dash %s --force` to end it and whatever runs in it.", state.PID, command)
			return false
		}
		if !o.Ask(fmt.Sprintf("forge dash: the running app (pid %d) does not answer, so it cannot say whether terminals are open in it. "+
			"End it and whatever runs in it?", state.PID)) {
			return false
		}
	}
	if !end(state.PID) {
		o.say("error: the running app (pid %d) did not end", state.PID)
		return false
	}
	return true
}

// end signals pid, and kills it when that did not end it: a program that hangs hears no signal. True once
// it is gone.
func end(pid int) bool {
	_ = proc.Terminate(pid)
	if proc.WaitGone(pid, 2*time.Second) {
		return true
	}
	_ = proc.Kill(pid)
	return proc.WaitGone(pid, 2*time.Second)
}

// Link is the address that opens the app: the token goes in the query, and the page never shows it there (enter.go in
// internal/server). page, when set, is the one that opens ("#/runs/KEY"). A window without extensions says so in
// its address (web/src/lib/extensions-off.ts), and opens where one of them can be turned off.
func Link(state *State, page string, noExtensions bool) string {
	link := "http://127.0.0.1:" + strconv.Itoa(state.Port) + "/?token=" + state.Token
	if noExtensions {
		link += "&extensions=off"
	}
	if page == "" && noExtensions {
		page = "#/extensions/manage"
	}
	return link + page
}

// openProject has the app take a folder as a project, and returns that one's page.
func openProject(state *State, folder string) (page string, err error) {
	var project struct {
		ID     string `json:"id"`
		Detail string `json:"detail"` // why not
	}
	switch code, err := Request(state, http.MethodPost, "/app/projects/open", map[string]string{"path": folder}, &project); {
	case err != nil:
		return "", err
	case code != http.StatusOK || project.ID == "":
		return "", errors.New(cmp.Or(project.Detail, fmt.Sprintf("the app answered %d", code)))
	}
	return "#/projects/" + project.ID, nil
}

// Open starts the app, or reuses the running one, prints its link and opens it.
func Open(o Options) int {
	page, folder := "", ""
	if o.Dir != "" {
		_, key, err := RunInfo(o.Dir)
		if err != nil && !errors.Is(err, errNoRun) {
			o.say("error: %s: %v", o.Dir, err)
			return ExitNotARun
		}
		real, _ := filepath.EvalSymlinks(o.Dir)
		if abs, err := filepath.Abs(real); err == nil {
			real = abs
		}
		if err == nil {
			Register(o.Python, o.Forge, real)
			page = "#/runs/" + key
		} else if info, statErr := os.Stat(real); statErr == nil && info.IsDir() {
			folder = real
		} else {
			o.say("error: %s is neither a folder nor a run", o.Dir)
			return ExitNotARun
		}
	}
	state, code := o.running()
	if state == nil {
		return code
	}
	if folder != "" {
		var err error
		if page, err = openProject(state, folder); err != nil {
			o.say("error: %v", err)
			return ExitNotARun
		}
	}
	link := Link(state, page, o.NoExt)
	fmt.Fprintf(o.Stdout, "forge dash: %s\n", link)
	if o.Browser {
		o.show(link)
	}
	return ExitOK
}

// Show shows a run in the app, for a run that starts with --ui. Nobody is there to be asked what may end, so a running app is
// left as it is: it lists the run whatever its build, its mode or its forge. The link opens the app for whoever has it, and what
// a run prints is kept in an agent's session, so it is told only where no window could be opened.
func Show(o Options) int {
	_, key, err := RunInfo(o.Dir)
	if err != nil {
		o.say("error: %s: %v", o.Dir, err)
		return ExitNotARun
	}
	real, _ := filepath.EvalSymlinks(o.Dir)
	if abs, err := filepath.Abs(real); err == nil {
		real = abs
	}
	Register(o.Python, o.Forge, real)
	if o.Inside || o.Sandbox != "" {
		// Its window has the terminal with the run's agent on it: another page does not take that one's place by itself. And from an
		// agent's sandbox no window opens.
		if health, _ := look(ReadState(o.StateDir)); health != nil {
			fmt.Fprintln(o.Stdout, "forge dash: the run is in the app, under Runs")
			return ExitOK
		}
	}
	if o.Sandbox != "" {
		fmt.Fprintf(o.Stdout, "forge dash: the app cannot be reached from %s; `forge dash open` outside of it has the run, under Runs\n", o.Sandbox)
		return ExitOK
	}
	o.asItIs = true
	if o.Patience == 0 {
		o.Patience = showWait
	}
	state, code := o.running()
	if state == nil {
		return code
	}
	link := Link(state, "#/runs/"+key, false)
	if o.Browser && o.show(link) {
		fmt.Fprintln(o.Stdout, "forge dash: the run is open in the app")
	} else {
		fmt.Fprintf(o.Stdout, "forge dash: %s\n", link)
	}
	return ExitOK
}

// running is ensure with the state folder made and the lock held.
func (o *Options) running() (*State, int) {
	if o.Sandbox != "" {
		// An app that starts in there ends with the command, and its record takes the place of the one of an app that is open outside.
		state := ReadState(o.StateDir)
		if health, _ := look(state); health == nil {
			return nil, o.notInSandbox("open")
		}
		o.Browser = false // nor does a window open from in there
		return state, ExitOK
	}
	if err := os.MkdirAll(o.StateDir, 0o700); err != nil {
		o.say("error: cannot use %s: %v", o.StateDir, err)
		return nil, ExitState
	}
	lock, err := AcquireLock(o.StateDir, lockWait)
	if err != nil {
		o.say("error: %v", err)
		return nil, ExitState
	}
	defer lock.Release()
	return o.ensure()
}

// ensure returns the running server, reused or newly started. Called with the lock held.
func (o *Options) ensure() (*State, int) {
	state := ReadState(o.StateDir)
	health, silent := o.await(state)
	if silent && !o.endSilent(state, "open") {
		return nil, ExitInUse
	}
	if health != nil && o.asItIs {
		return state, ExitOK
	}
	if health != nil {
		same := state.Build == o.Build && health.Build == o.Build && state.ReadOnly == o.ReadOnly &&
			health.ReadOnly == o.ReadOnly && (o.Forge == "" || state.Forge == o.Forge)
		if same {
			return state, ExitOK
		}
		// Other code (the app was rebuilt or updated), the other mode, or another forge: replace it,
		// once whoever runs this agrees to end the terminals it holds.
		why := "it is another build (the app was updated or rebuilt)"
		switch {
		case state.ReadOnly != o.ReadOnly || health.ReadOnly != o.ReadOnly:
			why = "it runs in the other mode"
			if o.ReadOnly {
				why = "it is not read-only"
			}
		case o.Forge != "" && state.Forge != o.Forge:
			why = "it reads another forge checkout (" + state.Forge + ")"
		}
		if o.Keep && len(health.Terminals)+len(health.Commands) > 0 {
			return state, ExitOK
		}
		if !o.mayEnd(health, "replacing it, as "+why+",") {
			return nil, ExitInUse
		}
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

// mayEnd says whether the running app may be stopped: yes when nothing runs in it, with --force, or
// when the person at the keyboard says so; else it says why not and how to go on. doing names what
// would end them ("stopping it", "replacing it, as ...,").
func (o *Options) mayEnd(health *Health, doing string) bool {
	terminals, commands := len(health.Terminals), len(health.Commands)
	if terminals+commands == 0 || o.Force {
		return true
	}
	var holds []string
	if terminals > 0 {
		holds = append(holds, "has "+counted(terminals, "terminal")+" ("+few(health.Terminals)+") open")
	}
	if commands > 0 {
		holds = append(holds, "runs "+counted(commands, "command")+" ("+few(health.Commands)+")")
	}
	what, them := strings.Join(holds, " and "), "them"
	if terminals+commands == 1 {
		them = "it"
	}
	if o.Ask != nil {
		ends := them
		if terminals > 0 {
			ends += " and whatever runs in " + them
		}
		return o.Ask(fmt.Sprintf("forge dash: the running app %s: %s ends %s. Go on?", what, doing, ends))
	}
	first := "Wait for " + them + " to end"
	switch {
	case commands == 0:
		first = "Close " + them + " in the app"
	case terminals > 0:
		first = "Close what is open in the app and wait for the rest"
	}
	o.say("error: the running app %s, and %s ends %s. %s, or run again with --force to end %s.", what, doing, them, first, them)
	return false
}

func counted(n int, thing string) string {
	if n == 1 {
		return "1 " + thing
	}
	return fmt.Sprintf("%d %ss", n, thing)
}

// few names the first four, and how many more there are.
func few(names []string) string {
	if len(names) > 4 {
		names = append(slices.Clone(names[:4]), fmt.Sprintf("%d more", len(names)-4))
	}
	return strings.Join(names, ", ")
}

// clearAside takes away the app's programs that made room for newer ones while they ran, as they do on Windows when the app is
// updated (_put, scripts/forge-dash-install.py). One that still runs stays until the app starts the next time.
func clearAside(folder string) {
	entries, _ := os.ReadDir(folder)
	for _, entry := range entries {
		if name := entry.Name(); strings.HasPrefix(name, "forge-dash") && strings.Contains(name, ".exe.old-") {
			_ = os.Remove(filepath.Join(folder, name))
		}
	}
}

// start spawns `<self> serve` detached and waits for it to listen.
func (o *Options) start() (*State, error) {
	clearAside(filepath.Dir(o.Self))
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
				PID: cmd.Process.Pid, Program: o.Self, Port: port, Build: o.Build, Version: o.Version, Token: token,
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
	return proc.WaitGone(state.PID, stopWait) || end(state.PID)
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
	// Silent: it runs, and does not answer.
	Silent bool `json:"silent,omitempty"`
	// Sandbox is the sandbox of an agent from which the app cannot be reached: it may run all the same.
	Sandbox string `json:"sandbox,omitempty"`
}

// Status reports the running app: exit 0 when it runs, 1 when not.
func Status(o Options) int {
	state := ReadState(o.StateDir)
	health, silent := look(state)
	if o.Sandbox != "" && state != nil && health == nil {
		if o.JSON {
			data, _ := json.Marshal(StatusInfo{Sandbox: o.Sandbox})
			fmt.Fprintln(o.Stdout, string(data))
		} else {
			fmt.Fprintf(o.Stdout, "forge dash: the app cannot be reached from %s; `forge dash status` outside of it tells whether it runs\n", o.Sandbox)
		}
		return ExitNotRunning
	}
	if silent {
		if o.JSON {
			data, _ := json.Marshal(StatusInfo{Running: true, Silent: true, PID: state.PID, Port: state.Port, Started: state.Started, Log: state.Log})
			fmt.Fprintln(o.Stdout, string(data))
		} else {
			fmt.Fprintf(o.Stdout, "forge dash: running (pid %d, started %s) and not answering; `forge dash stop --force` ends it\n", state.PID, state.Started)
		}
		return ExitOK
	}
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
	if info, err := os.Stat(o.StateDir); err != nil || !info.IsDir() || o.Sandbox != "" && ReadState(o.StateDir) == nil {
		fmt.Fprintln(o.Stdout, "forge dash: not running")
		return ExitOK
	}
	if o.Sandbox != "" {
		return o.notInSandbox("stop") // its program is on another list, and its record is all that tells of it
	}
	lock, err := AcquireLock(o.StateDir, lockWait)
	if err != nil {
		o.say("warning: %v", err)
		return ExitOK
	}
	defer lock.Release()
	state := ReadState(o.StateDir)
	health, silent := o.await(state)
	if silent {
		if !o.endSilent(state, "stop") {
			return ExitInUse
		}
		fmt.Fprintln(o.Stdout, "forge dash: stopped")
	} else if health != nil {
		if !o.mayEnd(health, "stopping it") {
			return ExitInUse
		}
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
