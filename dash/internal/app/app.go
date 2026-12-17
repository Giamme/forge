// Package app wires the server process together: it finds forge (B1), runs the data server (B2),
// and serves the page, the app's endpoints and the websocket hub (A4) until it is told to stop.
package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/buildinfo"
	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/dataserver"
	"github.com/Giamme/forge/dash/internal/forgefind"
	"github.com/Giamme/forge/dash/internal/live"
	"github.com/Giamme/forge/dash/internal/paths"
	"github.com/Giamme/forge/dash/internal/prefs"
	"github.com/Giamme/forge/dash/internal/server"
	"github.com/Giamme/forge/dash/internal/term"
	"github.com/Giamme/forge/dash/web"
)

// Config is the server process's configuration, from `forge-dash serve`'s flags.
type Config struct {
	StateDir    string
	PrefsPath   string // the settings file; empty is <config home>/forge/dash/prefs.json
	Port        int
	Forge       string // the forge checkout the launcher passed; may be empty
	ReadOnly    bool
	Dev         *url.URL
	Token       string
	PrintLink   bool // print the link with its token (a server started by hand)
	LogRequests bool
	Stdout      io.Writer
	Stderr      io.Writer

	// Find and FindPython are forgefind's, replaceable in tests.
	Find       func(forgefind.Env) forgefind.Result
	FindPython func(goos string) (forgefind.Python, error)
}

// Status is what /app/status answers and the "status" topic carries.
type Status struct {
	App        string            `json:"app"`
	Version    string            `json:"version"`
	ReadOnly   bool              `json:"read_only"`
	Forge      forgefind.Result  `json:"forge"`
	Python     *forgefind.Python `json:"python"`
	MinPython  string            `json:"min_python"`
	DataServer dataserver.Status `json:"data_server"`
}

// Run serves until ctx is done or the page's /app/shutdown, then stops everything it started.
func Run(ctx context.Context, cfg Config) error {
	if cfg.Find == nil {
		cfg.Find = forgefind.Find
	}
	if cfg.FindPython == nil {
		cfg.FindPython = forgefind.FindPython
	}
	logger := log.New(cfg.Stderr, "forge-dash: ", log.LstdFlags)
	ctx, stop := context.WithCancel(ctx)
	defer stop()

	home, _ := os.UserHomeDir()
	found := cfg.Find(forgefind.Env{Hint: cfg.Forge, Path: os.Getenv("PATH"), Home: home, GOOS: runtime.GOOS, AppData: os.Getenv("APPDATA")})
	hub := server.NewHub()
	// One reader of forge's data for every page: the run list and the runs pages have open.
	poller := &live.Poller{Hub: hub, Fast: 2 * time.Second, Slow: 5 * time.Second, Hidden: 15 * time.Second}
	hub.OnSubscribe = func(string) { poller.Wake() }
	hub.OnVisibility = poller.Wake

	var mu sync.Mutex
	status := Status{App: "forge-dash", Version: buildinfo.Version(), ReadOnly: cfg.ReadOnly, Forge: found, MinPython: forgefind.MinPython}
	current := func() Status {
		mu.Lock()
		defer mu.Unlock()
		return status
	}
	publish := func(data dataserver.Status) {
		mu.Lock()
		status.DataServer = data
		snapshot := status
		mu.Unlock()
		hub.Publish("status", snapshot)
		if data.State == dataserver.Up {
			poller.Wake() // read at once what waited while it was down
		}
	}

	supervisor := dataSupervisor(cfg, found, &status, publish)
	fetch := live.HTTPFetch(supervisor.Target)
	poller.Fetch = fetch
	status.DataServer = supervisor.Status()
	hub.Publish("status", status)
	hub.Hello = func() any {
		return map[string]any{"app": "forge-dash", "version": buildinfo.Version(), "build": buildinfo.BuildID()}
	}

	settings, err := openPrefs(cfg.PrefsPath, logger)
	if err != nil {
		return err
	}

	// The terminals live in this process, and end with it.
	var terminals *term.Manager
	terminals = term.NewManager(term.Options{
		ReadOnly: cfg.ReadOnly, Home: home, Version: buildinfo.Version(),
		OnChange: func(list []term.Info) {
			hub.Publish("terminals", server.TerminalList{Sessions: list, Max: terminals.Max(), ReadOnly: terminals.ReadOnly()})
		},
	})
	hub.Publish("terminals", server.Terminals(terminals))

	// Every change the app makes is a forge command the user saw first.
	commandLog, commands := commandRunner(cfg, found, home, hub, fetch)
	hub.Publish(command.RecentTopic, commandLog.Recent())

	listener, err := server.Listen(cfg.Port)
	if err != nil {
		return fmt.Errorf("cannot listen on %s: %w", server.Host, err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	srv := server.New(server.Options{
		Token:       cfg.Token,
		Port:        port,
		ReadOnly:    cfg.ReadOnly,
		Static:      web.Files(),
		Dev:         cfg.Dev,
		LogRequests: cfg.LogRequests,
		Logger:      logger,
		Health: func() any {
			return map[string]any{"app": "forge-dash", "version": buildinfo.Version(), "build": buildinfo.BuildID(),
				"pid": os.Getpid(), "read_only": cfg.ReadOnly}
		},
		Status:     func() any { return current() },
		Data:       supervisor.Target,
		Shutdown:   stop,
		Hub:        hub,
		Prefs:      settings,
		Terminals:  terminals,
		Commands:   commands,
		CommandLog: commandLog,
	})
	httpServer := &http.Server{
		Handler:           srv,
		ReadHeaderTimeout: 10 * time.Second,
		ErrorLog:          log.New(io.Discard, "", 0), // client hang-ups are not news; requests are logged by the server when asked
	}

	var running sync.WaitGroup
	running.Add(2)
	go func() {
		defer running.Done()
		supervisor.Run(ctx)
	}()
	go func() {
		defer running.Done()
		poller.Run(ctx)
	}()
	served := make(chan error, 1)
	go func() { served <- httpServer.Serve(listener) }()

	address := "http://" + server.Host + ":" + strconv.Itoa(port) + "/"
	// The launcher waits for this line; it never carries the token.
	fmt.Fprintf(cfg.Stdout, "forge-dash on %s (forge %s, %s)\n", address, describeForge(found), modeName(cfg.ReadOnly))
	if cfg.PrintLink {
		fmt.Fprintf(cfg.Stdout, "open %s?token=%s\n", address, cfg.Token)
	}

	select {
	case <-ctx.Done():
	case err = <-served:
		stop()
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	terminals.CloseAll() // every process the terminals started, before the pages are told the app stops
	commands.Close()     // and the commands still running
	hub.Close()
	_ = httpServer.Shutdown(shutdown)
	running.Wait() // the data server is stopped
	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

// openPrefs opens the settings file, at path or in the config folder.
func openPrefs(path string, logger *log.Logger) (*prefs.Store, error) {
	if path == "" {
		dir, err := paths.ConfigDir()
		if err != nil {
			return nil, fmt.Errorf("cannot find the settings folder: %w", err)
		}
		path = filepath.Join(dir, "prefs.json")
	}
	store, note := prefs.Open(path)
	if note != "" {
		logger.Print(note)
	}
	return store, nil
}

// commandRunner is the runner of the app's forge commands, and its log in the state folder.
func commandRunner(cfg Config, found forgefind.Result, home string, hub *server.Hub,
	fetch func(context.Context, string) ([]byte, error)) (*command.Log, *command.Runner) {
	stateDir := cfg.StateDir
	if stateDir == "" {
		stateDir, _ = paths.StateDir()
	}
	logPath := ""
	if stateDir != "" {
		logPath = filepath.Join(stateDir, "commands.jsonl")
	}
	commandLog := command.OpenLog(logPath)
	opts := command.Options{
		Env: dataserver.ForgeEnv(os.Environ()), Dir: home, ReadOnly: cfg.ReadOnly, Locate: locateRun(fetch),
		Publish: hub.Publish, Forget: hub.Forget, Log: commandLog,
	}
	switch found.State {
	case forgefind.Found:
		opts.Program, opts.Shown = command.Program(found.Root, runtime.GOOS, exec.LookPath, os.Getenv)
	case forgefind.TooOld:
		opts.Unavailable = fmt.Sprintf("forge %s is older than %s, the oldest this app supports", found.Version, found.MinVersion)
	default:
		opts.Unavailable = "forge was not found"
	}
	return commandLog, command.New(opts)
}

// locateRun finds a run's folder in forge's run list, as forge-ui reads it.
func locateRun(fetch func(context.Context, string) ([]byte, error)) func(context.Context, string) (command.Run, error) {
	return func(ctx context.Context, key string) (command.Run, error) {
		body, err := fetch(ctx, "/api/runs")
		if errors.Is(err, live.ErrDown) {
			return command.Run{}, command.ErrNoData
		}
		if err != nil {
			return command.Run{}, fmt.Errorf("cannot read forge's run list: %w", err)
		}
		var list struct {
			Runs []struct {
				Key  string `json:"key"`
				Path string `json:"path"`
				Kind string `json:"kind"`
			} `json:"runs"`
		}
		if err := json.Unmarshal(body, &list); err != nil {
			return command.Run{}, fmt.Errorf("cannot read forge's run list: %w", err)
		}
		for _, run := range list.Runs {
			if run.Key != key {
				continue
			}
			if !filepath.IsAbs(run.Path) {
				return command.Run{}, fmt.Errorf("forge lists run %s without its folder", key)
			}
			return command.Run{Key: run.Key, Dir: run.Path, Kind: run.Kind}, nil
		}
		return command.Run{}, command.ErrNoRun
	}
}

// dataSupervisor is the data server for the forge found, or a supervisor that says why there is none.
func dataSupervisor(cfg Config, found forgefind.Result, status *Status, publish func(dataserver.Status)) *dataserver.Supervisor {
	switch found.State {
	case forgefind.Missing:
		return dataserver.Fail(dataserver.NoForge, "forge was not found", publish)
	case forgefind.TooOld:
		return dataserver.Fail(dataserver.NoForge, fmt.Sprintf("forge %s is older than %s, the oldest this app supports", found.Version, found.MinVersion), publish)
	}
	python, err := cfg.FindPython(runtime.GOOS)
	if err != nil {
		return dataserver.Fail(dataserver.NoPython, err.Error(), publish)
	}
	status.Python = &python
	registry, err := paths.RegistryDir()
	if err != nil {
		return dataserver.Fail(dataserver.NoForge, "cannot find forge's run registry: "+err.Error(), publish)
	}
	return dataserver.New(dataserver.Config{
		Python:   python.Command,
		Root:     found.Root,
		Registry: registry,
		ReadOnly: cfg.ReadOnly,
		Env:      os.Environ(),
	}, publish)
}

func describeForge(found forgefind.Result) string {
	switch found.State {
	case forgefind.Found:
		return found.Version + " at " + found.Root
	case forgefind.TooOld:
		return found.Version + " (too old) at " + found.Root
	}
	return "not found"
}

func modeName(readOnly bool) string {
	if readOnly {
		return "read-only"
	}
	return "read-write"
}
