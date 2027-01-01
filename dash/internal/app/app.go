// Package app wires the server process together: it finds forge (B1), runs the data server (B2),
// and serves the page, the app's endpoints and the websocket hub (A4) until it is told to stop.
package app

import (
	"bytes"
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
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/Giamme/forge/dash/internal/browser"
	"github.com/Giamme/forge/dash/internal/buildinfo"
	"github.com/Giamme/forge/dash/internal/clipboard"
	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/dataserver"
	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/forgefind"
	"github.com/Giamme/forge/dash/internal/harness"
	"github.com/Giamme/forge/dash/internal/launcher"
	"github.com/Giamme/forge/dash/internal/layouts"
	"github.com/Giamme/forge/dash/internal/live"
	"github.com/Giamme/forge/dash/internal/notify"
	"github.com/Giamme/forge/dash/internal/opened"
	"github.com/Giamme/forge/dash/internal/paths"
	"github.com/Giamme/forge/dash/internal/prefs"
	"github.com/Giamme/forge/dash/internal/proc"
	"github.com/Giamme/forge/dash/internal/server"
	"github.com/Giamme/forge/dash/internal/term"
	"github.com/Giamme/forge/dash/internal/themes"
	"github.com/Giamme/forge/dash/skills"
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
	App     string `json:"app"`
	Version string `json:"version"`
	// OS is this computer's system, as Go names it. The browser may be on another one: beside WSL, or at the end of a tunnel.
	OS string `json:"os"`
	// ReadOnly says the app changes nothing now: it was started read-only (ReadOnlyFlag, which the
	// setting cannot undo), or the read-only setting is on.
	ReadOnly     bool `json:"read_only"`
	ReadOnlyFlag bool `json:"read_only_flag"`
	// Settings is the settings file, and State the folder of what the app remembers: ~ for the home
	// folder. The Settings screen says where each setting is kept.
	Settings   string            `json:"settings"`
	State      string            `json:"state"`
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
	stateDir := stateFolder(cfg)
	var back []harness.Record
	if !cfg.ReadOnly {
		// Before forge is looked for: an update of it that was cut off left none in its place.
		back = harness.TakeBack(stateDir, time.Now())
	}
	found := cfg.Find(forgefind.Env{Hint: cfg.Forge, Path: os.Getenv("PATH"), Home: home, GOOS: runtime.GOOS, AppData: os.Getenv("APPDATA")})
	hub := server.NewHub()
	// One reader of forge's data for every page: the run list and the runs pages have open.
	poller := &live.Poller{Hub: hub, Fast: 2 * time.Second, Slow: 5 * time.Second, Hidden: 15 * time.Second}
	hub.OnVisibility = poller.Wake

	// The notifications: opened once the settings are, and told of the data server's state from the start.
	var notes atomic.Pointer[notify.Center]

	settings, err := openPrefs(cfg.PrefsPath, logger)
	if err != nil {
		return err
	}
	// The read-only setting: every part that changes something reads it at each change, beside the flag.
	locked := lockedBy(settings)

	var mu sync.Mutex
	status := Status{App: "forge-dash", Version: buildinfo.Version(), OS: runtime.GOOS, ReadOnlyFlag: cfg.ReadOnly, Forge: found,
		MinPython: forgefind.MinPython, Settings: tilde(settings.Path(), home), State: tilde(stateDir, home)}
	// snapshot is the status as it is now; the caller holds mu.
	snapshot := func() Status {
		now := status
		now.ReadOnly = cfg.ReadOnly || locked()
		return now
	}
	current := func() Status {
		mu.Lock()
		defer mu.Unlock()
		return snapshot()
	}
	publish := func(data dataserver.Status) {
		mu.Lock()
		status.DataServer = data
		status.Forge = asItStands(status.Forge)
		snapshot := snapshot()
		mu.Unlock()
		hub.Publish("status", snapshot)
		if center := notes.Load(); center != nil {
			center.DataServer(data.State, data.Error)
		}
		if data.State == dataserver.Up {
			poller.Back() // read at once what waited while it was down
		}
	}
	// lookAtForge tells the pages when an update has changed forge, sooner than the data server notices it.
	lookAtForge := func() {
		mu.Lock()
		was := status.Forge
		status.Forge = asItStands(was)
		changed, snapshot := status.Forge.Version != was.Version, snapshot()
		mu.Unlock()
		if changed {
			hub.Publish("status", snapshot)
		}
	}

	// The folders the user opened as projects, beside the settings: the data server lists them.
	folders := filepath.Join(filepath.Dir(settings.Path()), "projects.json")
	supervisor := dataSupervisor(cfg, found, folders, &status, publish)
	fetch := live.HTTPFetch(supervisor.Target, supervisor.Token())
	poller.Fetch = fetch
	status.DataServer = supervisor.Status()
	hub.Publish("status", current())
	hub.Hello = func() any {
		return map[string]any{"app": "forge-dash", "version": buildinfo.Version(), "build": buildinfo.BuildID()}
	}

	// The user's own layouts, beside the settings.
	saved, note := layouts.Open(filepath.Join(filepath.Dir(settings.Path()), "layouts.json"))
	if note != "" {
		logger.Print(note)
	}

	// The extensions: the folder and the consent file beside the settings, their own data in the state
	// folder. Nothing is on without consent.
	extData := ""
	if stateDir != "" {
		extData = filepath.Join(stateDir, "extensions")
	}
	// The models extensions bring are large: they stay with the user's data, not among the settings.
	models := ""
	if dir, err := paths.DataDir(); err == nil {
		models = filepath.Join(dir, "models")
	}
	var listens atomic.Int64 // the app's own port, known further down
	var names atomic.Value   // and the word for the names of extensions' pages (internal/server/names.go)
	names.Store("")
	installed, note := extensions.Open(extensions.Options{
		Dir: extensions.Dir(settings.Path()), Consent: extensions.ConsentPath(settings.Path()), Data: extData,
		BuiltIn: extensions.BuiltInFS(),
		Drafts:  extensions.DraftsDir(settings.Path()), Skill: skills.Extension(),
		Publish: func(list extensions.List) { hub.Publish(extensions.Topic, list) },
		Names:   func() string { return names.Load().(string) },
		Models:  models,
		ModelsChanged: func(states []extensions.ModelState) {
			hub.Publish(server.ModelsTopic, map[string]any{"models": states})
		},
		OwnPorts: func() []int { return []int{int(listens.Load()), supervisor.Status().Port} },
		LocalChanged: func(states []extensions.LocalState) {
			hub.Publish(server.LocalTopic, map[string]any{"programs": states})
		},
		FilesChanged: func(change extensions.FilesChange) {
			hub.PublishStream(extensions.FilesTopic, map[string]any{}, change)
		},
		Listeners: hub.Subscribed, Hidden: hub.AllHidden,
		Notify: func(e extensions.Extension, n extensions.Notice) (bool, error) {
			center := notes.Load()
			if center == nil {
				return false, errors.New("the notifications are not open yet")
			}
			var opens *notify.Opens
			if n.Panel != "" {
				opens = &notify.Opens{Panel: n.Panel, Context: n.Context, Project: n.Project}
			}
			return center.ExtensionNote(e.ID, e.Name, n.Key, n.Title, n.Meta, opens), nil
		},
		Events: func(after int64, limit int) (any, error) {
			center := notes.Load()
			if center == nil {
				return nil, errors.New("the run events are not open yet")
			}
			return center.Events(after, limit), nil
		},
	})
	hub.OnSubscribe = func(topic string) {
		poller.Wake()
		installed.Heard(topic)
	}
	if note != "" {
		logger.Print(note)
	}
	if !cfg.ReadOnly && !locked() {
		go installed.Tidy()
	}

	// The extensions' triggers: a run event fires them with no page open (X31). The runner and the log
	// are made below; a batch that comes before waits in the queue.
	var commands *command.Runner
	var commandLog *command.Log
	fired := newTriggers(triggers{
		m: installed, logger: logger, readOnly: func() bool { return cfg.ReadOnly || locked() },
		commands: func() *command.Runner { return commands }, log: func() *command.Log { return commandLog },
		notes:  notes.Load,
		recent: func() { hub.Publish(command.RecentTopic, commandLog.Recent()) },
	})

	// What the app knows about forge's eleven agent harnesses: how each is installed, updated and linked.
	catalogue, err := harness.LoadCatalogue()
	if err != nil {
		return err
	}

	// The terminals live in this process, and end with it.
	var terminals *term.Manager
	terminals = term.NewManager(term.Options{
		ReadOnly: cfg.ReadOnly, Locked: locked, Home: home, Version: buildinfo.Version(), Harness: catalogue.HarnessOf,
		Shell: func() string { return settings.String(ShellSetting) },
		OnChange: func(list []term.Info) {
			hub.Publish("terminals", server.TerminalsOf(terminals, list))
		},
		OnNews: func(news term.News) {
			if center := notes.Load(); center != nil {
				center.TerminalNote(terminalNews(news))
			}
		},
		OnSeen: func(id string) {
			if center := notes.Load(); center != nil {
				center.TerminalSeen(id)
			}
		},
	})
	hub.Publish("terminals", server.Terminals(terminals))

	// What needs the user or ended, told once: kept in the state folder, so a restart tells nothing twice.
	center := openNotes(stateDir, hub, settings, fetch, logger, fired.events)
	notes.Store(center)
	for _, record := range back {
		name := record.Harness
		if name == harness.ForgeID {
			name = "Forge"
		}
		center.CutOff(record.Harness, name, record.To)
	}
	center.DataServer(supervisor.Status().State, "")
	poller.OnList = center.Runs

	// New run: the plans the app started, which forge plans in the background.
	planned := planManager(found, stateDir, hub, fetch, center, logger)

	// Start a run's planning chat: forge keeps the chats, and writes each answer in the background.
	talks := chatManager(found, hub, center)

	// The agent harnesses on this machine and forge itself, and their updates. Installing, updating and linking one are
	// commands like forge's: an automatic update (only when the user chose it) waits for its sessions.
	working := func() []string { return atWork(planned.Planning(), talks.Waiting()) }
	told := func(report harness.Report) {
		center.Updates(readyUpdates(report, settings.String), settledUpdates(report, settings.String))
		lookAtForge()
	}
	changing := func(id string) bool { return commands.Changing(id) }
	harnesses := harnessManager(cfg, found, catalogue, stateDir, back, hub, settings, terminals, fetch, told, working, changing, func(id string) error {
		body, _ := json.Marshal(map[string]string{"kind": "harness.update", "harness": id})
		state, err := commands.Prepare(ctx, body)
		if err != nil {
			return err
		}
		_, err = commands.StartWhenIdle(state.ID)
		return err
	})

	// Every change the app makes is a command the user saw first.
	commandLog, commands = commandRunner(cfg, found, home, stateDir, hub, fetch, harnesses, planned, talks, locked, extensionActs{installed}, poller.Again)
	hub.Publish(command.RecentTopic, commandLog.Recent())

	listener, err := server.Listen(cfg.Port)
	if err != nil {
		return fmt.Errorf("cannot listen on %s: %w", server.Host, err)
	}
	port := listener.Addr().(*net.TCPAddr).Port
	listens.Store(int64(port))
	named, word := server.ListenNames(port)
	names.Store(word)
	srv := server.New(server.Options{
		Token:       cfg.Token,
		Port:        port,
		ReadOnly:    cfg.ReadOnly,
		Locked:      locked,
		Static:      web.Files(),
		Dev:         cfg.Dev,
		LogRequests: cfg.LogRequests,
		Logger:      logger,
		Health: func() any {
			running := []string{}
			for _, info := range terminals.List() {
				if info.Running {
					running = append(running, info.Title)
				}
			}
			return map[string]any{"app": "forge-dash", "version": buildinfo.Version(), "build": buildinfo.BuildID(),
				"pid": os.Getpid(), "read_only": cfg.ReadOnly, "terminals": running, "commands": commands.AtWork()}
		},
		Status:    func() any { return current() },
		Data:      supervisor.Target,
		DataToken: supervisor.Token(),
		Shutdown:  stop,
		Hub:       hub,
		Prefs:     settings,
		OnPref: func(key string) {
			if key == ReadOnlySetting {
				// Every page shows the mode it is in now: the status, the terminals, the harnesses.
				hub.Publish("status", current())
				hub.Publish("terminals", server.Terminals(terminals))
				harnesses.SettingsChanged()
			}
			if strings.HasPrefix(key, "harnesses.") || strings.HasPrefix(key, harness.SkipSetting) {
				harnesses.SettingsChanged()
			}
			if strings.HasPrefix(key, notify.SettingPrefix) {
				center.Publish() // the switches the list carries
			}
		},
		Terminals:  terminals,
		Commands:   commands,
		CommandLog: commandLog,
		Harnesses:  harnesses,
		Setup:      setupReader(found),
		Icon:       iconFinder(stateDir),
		Models:     modelsReader(found),
		Config:     configReader(found, forgeLibrary{fetch: fetch}),
		Screens:    screensReader(found, forgeLibrary{fetch: fetch}),
		Looks:      looksFolder(stateDir),
		Plans:      planned,
		Chats:      talks,
		Program:    program(),
		ProgramEnv: programEnv(),
		Layouts:    saved,
		Projects: projectFolders{started: supervisor.Started, why: func() string { return supervisor.Status().Error },
			library: forgeLibrary{fetch: fetch}, kept: opened.New(folders), home: home,
			changed: func() { hub.Publish("projects", map[string]int64{"at": time.Now().UnixMilli()}) }},
		Notes:      center,
		OpenURL:    browser.This(runtime.GOOS).OpenURL,
		Downloads:  paths.DownloadsDir,
		Clipboard:  copyToClipboard,
		ThemesDir:  themes.Dir(settings.Path()),
		Extensions: installed,
		Skills:     skillsReader(found, installed),
		Names:      word,
	})
	httpServer := &http.Server{
		Handler:           srv,
		ReadHeaderTimeout: 10 * time.Second,
		ErrorLog:          log.New(io.Discard, "", 0), // client hang-ups are not news; requests are logged by the server when asked
	}

	var running sync.WaitGroup
	running.Add(9)
	go func() {
		defer running.Done()
		if skills, ok := SkillsOf(found); ok {
			skillKeeper{m: installed, skills: skills, runner: commands, logger: logger, every: 200 * time.Millisecond,
				readOnly: func() bool { return cfg.ReadOnly || locked() },
				tell:     func(id, name, key, title, meta string) { center.ExtensionNote(id, name, key, title, meta, nil) },
			}.follow(ctx)
		}
	}()
	go func() {
		defer running.Done()
		installed.Watch(ctx, 2*time.Second) // the folders, for a dropped or edited extension
	}()
	go func() {
		defer running.Done()
		fired.run(ctx) // the run events' triggers
	}()
	go func() {
		defer running.Done()
		center.Run(ctx) // looks at each run list the poller reads
	}()
	go func() {
		defer running.Done()
		planned.Follow(ctx) // until each planning ended
	}()
	go func() {
		defer running.Done()
		talks.Follow(ctx) // until each answer came
	}()
	go func() {
		defer running.Done()
		supervisor.Run(ctx)
	}()
	go func() {
		defer running.Done()
		harnesses.Run(ctx) // looks at the machine at once, then checks for updates as the settings say
	}()
	go func() {
		defer running.Done()
		poller.Run(ctx)
	}()
	served := make(chan error, 1)
	go func() { served <- httpServer.Serve(listener) }()
	if named != nil {
		go func() {
			if err := httpServer.Serve(named); !errors.Is(err, http.ErrServerClosed) {
				logger.Printf("the pages of extensions lost their names: %v", err)
			}
		}()
	}

	address := "http://" + server.Host + ":" + strconv.Itoa(port) + "/"
	// The launcher waits for this line; it never carries the token.
	fmt.Fprintf(cfg.Stdout, "forge-dash on %s (forge %s, %s)\n", address, describeForge(found), modeName(cfg.ReadOnly, locked()))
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
	installed.Close()    // and what the extensions' calls run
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

// iconFinder answers where the app's icon is among the computer's programs.
func iconFinder(stateDir string) func(context.Context) (any, error) {
	return func(ctx context.Context) (any, error) {
		self, err := os.Executable()
		if err != nil {
			return nil, err
		}
		return launcher.FindIcon(ctx, launcher.Options{StateDir: stateDir, Self: self})
	}
}

// stateFolder is where the app keeps what it remembers: the flag's folder, else the user's.
func stateFolder(cfg Config) string {
	if cfg.StateDir != "" {
		return cfg.StateDir
	}
	dir, _ := paths.StateDir()
	return dir
}

// looksFolder is where "Try it now" puts the pictures of a project's pages, in the state folder; "" without one.
func looksFolder(stateDir string) string {
	if stateDir == "" {
		return ""
	}
	return filepath.Join(stateDir, "looks")
}

// commandRunner is the runner of the app's commands, and its log in the state folder.
func commandRunner(cfg Config, found forgefind.Result, home, stateDir string, hub *server.Hub,
	fetch func(context.Context, string) ([]byte, error), harnesses command.Harnesses, planned command.Plans, talks command.Chats,
	locked func() bool, acts command.Extensions, ended func()) (*command.Log, *command.Runner) {
	logPath := ""
	if stateDir != "" {
		logPath = filepath.Join(stateDir, "commands.jsonl")
	}
	commandLog := command.OpenLog(logPath)
	opts := command.Options{
		Env: command.ProgramEnv(append(dataserver.ForgeEnv(os.Environ()), told(program(), os.Getenv)...), runtime.GOOS), Dir: home,
		ReadOnly: cfg.ReadOnly, Locked: locked, Locate: locateRun(fetch),
		Publish: hub.Publish, Forget: hub.Forget, Log: commandLog, Harnesses: harnesses, Plans: planned, Chats: talks,
		Library: forgeLibrary{fetch: fetch}, HoldsHome: projectFolders{home: home}.holdsHome, Looks: looksFolder(stateDir), Extensions: acts,
		Acted: func(end command.ActEnd) { hub.PublishStream(server.ActsTopic, map[string]any{}, end) },
		Ended: ended,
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

// extensionActs hands the command runner the extensions' actions that change something, made ready by
// the broker, which checks them as it checks a frame's call.
type extensionActs struct{ m *extensions.Manager }

func (x extensionActs) PrepareAct(key, project string, params json.RawMessage) (command.ExtensionAct, error) {
	if project != "" {
		root, ok := paths.Project(project)
		if info, err := os.Stat(root); !ok || err != nil || !info.IsDir() {
			return command.ExtensionAct{}, &command.Invalid{Detail: "the project is its root folder's absolute path"}
		}
		project = root
	}
	act, cerr := x.m.PrepareAct(key, project, params)
	if cerr != nil {
		if cerr.Kind == extensions.KindUnavailable {
			return command.ExtensionAct{}, &command.Unavailable{Detail: cerr.Message}
		}
		return command.ExtensionAct{}, &command.Invalid{Detail: cerr.Message}
	}
	if !act.Changes {
		return command.ExtensionAct{}, &command.Invalid{Detail: act.Name + " changes nothing: the extension runs it without asking"}
	}
	return command.ExtensionAct{Extension: act.Extension, Argv: act.Argv, Shown: act.Shown, Dir: act.Dir, Env: act.Env,
		Stdin: act.Stdin, Timeout: act.Timeout, Destructive: act.Destructive}, nil
}

// AllowControl checks a run control an extension asked for, as the broker checked its call.
func (x extensionActs) AllowControl(key, kind string) (string, error) {
	id, cerr := x.m.AllowControl(key, kind)
	if cerr != nil {
		if cerr.Kind == extensions.KindUnavailable {
			return "", &command.Unavailable{Detail: cerr.Message}
		}
		return "", &command.Invalid{Detail: cerr.Message}
	}
	return id, nil
}

// Skills are those an extension brings, for the commands that install them.
func (x extensionActs) Skills(key, project string) (command.BroughtSkills, error) {
	brought, err := x.m.Skills(key, project)
	if errors.Is(err, extensions.ErrNotFound) {
		return command.BroughtSkills{}, &command.Invalid{Detail: err.Error()}
	}
	return command.BroughtSkills{ID: brought.Extension.ID, On: brought.Extension.On(), Folders: brought.Folders, Repo: brought.Repo}, err
}

// openNotes opens the notifications, in the state folder (in memory alone without one), and sends the
// list a first time so that a page has it at once.
func openNotes(stateDir string, hub *server.Hub, settings *prefs.Store, fetch func(context.Context, string) ([]byte, error),
	logger *log.Logger, events func(change any)) *notify.Center {
	path := ""
	if stateDir != "" {
		path = filepath.Join(stateDir, "notifications.json")
	}
	center, note := notify.Open(notify.Options{
		Path: path, Fetch: fetch, Setting: settings.Bool, DownAfter: 15 * time.Second,
		Publish: func(retained, change any) { hub.PublishStream(notify.Topic, retained, change) },
		PublishEvents: func(retained, change any) {
			hub.PublishStream(notify.EventsTopic, retained, change)
			events(change)
		},
	})
	if note != "" {
		logger.Print(note)
	}
	center.Publish()
	return center
}

// readyUpdates are the harness updates a report says are ready, but for a version the user skipped.
func readyUpdates(report harness.Report, setting func(string) string) []notify.Update {
	var ready []notify.Update
	for _, f := range report.Harnesses {
		newest, ok := report.Newest[f.ID]
		if !ok || newest.State != harness.UpdateReady || setting(harness.SkipSetting+f.ID) == newest.Version {
			continue
		}
		ready = append(ready, notify.Update{Harness: f.ID, Version: newest.Version, Installed: f.Version, Channel: f.Channel.Name})
	}
	if newest := report.Newest[harness.ForgeID]; newest.State == harness.UpdateReady && setting(harness.SkipSetting+harness.ForgeID) != newest.Version {
		update := notify.Update{Harness: harness.ForgeID, Name: "Forge", Version: newest.Version, Installed: report.Self.Version}
		if newest.Version == report.Self.Version { // forge is up to date, and this app is not
			update.Name, update.Installed = "The app of forge", report.Self.App
		}
		ready = append(ready, update)
	}
	return ready
}

// settledUpdates are the harnesses, and Forge itself, that nothing is left to do about: the newest one is here, in whatever way it
// came, or the user skipped it.
func settledUpdates(report harness.Report, setting func(string) string) []string {
	var settled []string
	for id, newest := range report.Newest {
		if newest.State == harness.Current || (newest.State == harness.UpdateReady && setting(harness.SkipSetting+id) == newest.Version) {
			settled = append(settled, id)
		}
	}
	return settled
}

// harnessManager is the app's view of the agent harnesses and of forge itself: discovery, which agrees with forge doctor;
// update checks through each one's own channel; the plans of the commands that change them. told
// gets each report too.
func harnessManager(cfg Config, found forgefind.Result, catalogue *harness.Catalogue, stateDir string, back []harness.Record,
	hub *server.Hub, settings *prefs.Store, terminals *term.Manager, fetch func(context.Context, string) ([]byte, error),
	told func(harness.Report), working func() []string, changing func(string) bool, autoUpdate func(string) error) *harness.Manager {
	var doctor func(context.Context) (string, error)
	if reader, ok := newForgeReader(found); ok {
		doctor = func(ctx context.Context) (string, error) { return reader.read(ctx, ReadTimeout, "doctor") }
	}
	downloads, _ := paths.DataDir()
	return harness.NewManager(harness.Options{
		Catalogue: catalogue,
		System:    harness.HostSystem(found.Root, doctor),
		Checker:   harness.NewChecker("forge-dash/" + buildinfo.Version()),
		StateDir:  stateDir,
		Back:      back,
		Publish: func(topic string, value any) {
			hub.Publish(topic, value)
			if report, ok := value.(harness.Report); ok {
				told(report)
			}
		},
		Setting:      settings.String,
		Sessions:     func() []harness.Use { return harnessSessions(terminals.List()) },
		Fetch:        fetch,
		Forge:        found.State == forgefind.Found,
		App:          harness.App{Version: buildinfo.Version(), Program: program(), Downloads: downloads},
		ForgeUnasked: func() bool { return updateCheckOff(os.Getenv, paths.SetupFile) },
		Working:      working,
		Changing:     changing,
		ReadOnly:     cfg.ReadOnly,
		Locked:       lockedBy(settings),
		AutoUpdate:   autoUpdate,
	})
}

// setupReader reads forge's setup for the first launch, or says why it cannot.
func setupReader(found forgefind.Result) func(context.Context) (any, error) {
	reader, ok := newForgeReader(found)
	if !ok {
		why := "forge was not found"
		if found.State == forgefind.TooOld {
			why = fmt.Sprintf("forge %s is older than %s, the oldest this app supports", found.Version, found.MinVersion)
		}
		return func(context.Context) (any, error) { return nil, errors.New(why) }
	}
	return reader.setup
}

// ScanTimeout bounds `forge models --scan`, which asks every harness here for its model list
// (opencode's --refresh fetches models.dev first).
const ScanTimeout = 4 * time.Minute

// modelsReader runs `forge models --json`, after a scan of the harnesses when how is "scan" or
// "refresh".
func modelsReader(found forgefind.Result) func(context.Context, string) (json.RawMessage, error) {
	reader, ok := newForgeReader(found)
	if !ok {
		return func(context.Context, string) (json.RawMessage, error) { return nil, errors.New("forge was not found") }
	}
	return func(ctx context.Context, how string) (json.RawMessage, error) {
		args, timeout := []string{"models", "--json"}, ReadTimeout
		switch how {
		case "scan":
			args, timeout = append(args, "--scan"), ScanTimeout
		case "refresh":
			args, timeout = append(args, "--refresh"), ScanTimeout
		}
		return reader.answer(ctx, timeout, args...)
	}
}

// harnessSessions are the terminal sessions running a harness now: an update of it waits for them.
func harnessSessions(list []term.Info) []harness.Use {
	uses := []harness.Use{}
	for _, info := range list {
		if info.Harness == "" || !info.Running {
			continue
		}
		uses = append(uses, harness.Use{Harness: info.Harness, Kind: "session", Title: info.Title, Detail: info.Dir,
			Since: info.Started.UnixMilli(), Session: info.ID})
	}
	return uses
}

// ReadTimeout bounds a forge command that only reads (forge doctor, forge setup show). These take a second or two,
// but `forge setup show` starts some fifteen programs, and forge's agents and their tests keep a computer busy: on
// Windows with every processor at work it took 25 to 40 seconds.
const ReadTimeout = 2 * time.Minute

// forgeReader runs forge commands that only read and change nothing, so they need no confirm: forge
// doctor's harness table, forge setup show. Every change is a command of the runner instead.
type forgeReader struct {
	program []string
	env     []string
}

func newForgeReader(found forgefind.Result) (forgeReader, bool) {
	if found.State != forgefind.Found {
		return forgeReader{}, false
	}
	program, _ := command.Program(found.Root, runtime.GOOS, exec.LookPath, os.Getenv)
	return forgeReader{program: program, env: command.ProgramEnv(dataserver.ForgeEnv(os.Environ()), runtime.GOOS)}, true
}

// read runs `forge ARGS...` and answers what it printed on its standard output, and how it exited.
func (f forgeReader) read(ctx context.Context, timeout time.Duration, args ...string) (string, error) {
	out, _, err := f.output(ctx, timeout, args...)
	return out, err
}

// output runs `forge ARGS...` and answers what it printed on its standard output and its standard
// error (the newest 4 KB of that), and how it exited. Which command it was is for the caller to say in an error.
func (f forgeReader) output(ctx context.Context, timeout time.Duration, args ...string) (string, string, error) {
	return f.outputIn(ctx, timeout, "", args...)
}

// outputIn is output with stdin as the command's standard input.
func (f forgeReader) outputIn(ctx context.Context, timeout time.Duration, stdin string, args ...string) (string, string, error) {
	cmd := exec.Command(f.program[0], append(slices.Clone(f.program[1:]), args...)...)
	cmd.Env = f.env
	if stdin != "" {
		cmd.Stdin = strings.NewReader(stdin)
	}
	var out bytes.Buffer
	errs := &tailBuffer{max: 4 << 10}
	cmd.Stdout = &out
	cmd.Stderr = errs
	// A program that keeps the output open after the command is over does not hold the app up. On Windows Git Bash runs
	// forge, and leaves one behind now and then when it is ended while it starts.
	cmd.WaitDelay = 2 * time.Second
	proc.Group(cmd)
	proc.MSYSQuoting(cmd)
	if err := proc.Start(cmd); err != nil {
		return "", "", err
	}
	done := make(chan struct{})
	var err error
	go func() {
		if err = proc.Wait(cmd); errors.Is(err, exec.ErrWaitDelay) {
			err = nil // it ended well, and all it said is there
		}
		close(done)
	}()
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case <-done:
		return out.String(), errs.String(), err
	case <-ctx.Done():
	case <-timer.C:
	}
	proc.Stop(cmd, done, 2*time.Second)
	<-done
	return out.String(), errs.String(), fmt.Errorf("no answer within %s", timeout)
}

// readJSON is answer for a command that only reads.
func (f forgeReader) readJSON(ctx context.Context, args ...string) (json.RawMessage, error) {
	return f.answer(ctx, ReadTimeout, args...)
}

// answer runs a forge command that prints JSON, and answers it. With none, the error ends with what forge said last
// on its standard error.
func (f forgeReader) answer(ctx context.Context, timeout time.Duration, args ...string) (json.RawMessage, error) {
	out, errs, err := f.output(ctx, timeout, args...)
	if !json.Valid([]byte(out)) {
		if err == nil {
			err = errors.New("its answer is not JSON")
		}
		if said := lastLine(errs); said != "" {
			err = fmt.Errorf("%w: %s", err, said)
		}
		return nil, fmt.Errorf("forge %s: %w", strings.Join(args, " "), err)
	}
	return json.RawMessage(out), nil
}

// setup is what the first launch shows of forge's setup: its answers (forge setup show --json), the
// model profiles a run can use, each with its routing (forge config profile list and show --json), and
// the models this machine can run (forge models --json; null, with why, from a forge without it).
func (f forgeReader) setup(ctx context.Context) (any, error) {
	var models json.RawMessage
	var modelsErr error
	scanned := make(chan struct{})
	go func() {
		defer close(scanned)
		models, modelsErr = f.readJSON(ctx, "models", "--json")
	}()
	show, err := f.readJSON(ctx, "setup", "show", "--json")
	if err != nil {
		return nil, err
	}
	list, err := f.readJSON(ctx, "config", "profile", "list", "--json")
	if err != nil {
		return nil, err
	}
	var profiles struct {
		Default  json.RawMessage              `json:"default"`
		Profiles []map[string]json.RawMessage `json:"profiles"`
		Errors   []string                     `json:"errors,omitempty"` // what forge left out, and why
	}
	if err := json.Unmarshal(list, &profiles); err != nil {
		return nil, fmt.Errorf("forge config profile list: %w", err)
	}
	var wg sync.WaitGroup
	for _, profile := range profiles.Profiles {
		var name string
		if json.Unmarshal(profile["name"], &name) != nil || name == "" {
			continue
		}
		wg.Add(1)
		go func(profile map[string]json.RawMessage) {
			defer wg.Done()
			shown, err := f.readJSON(ctx, "config", "profile", "show", name, "--json")
			var body struct {
				Body json.RawMessage `json:"body"`
			}
			if err == nil && json.Unmarshal(shown, &body) == nil && body.Body != nil {
				profile["body"] = body.Body
			}
		}(profile)
	}
	wg.Wait()
	<-scanned
	out := map[string]any{"setup": show, "profiles": profiles, "models": models}
	if modelsErr != nil {
		out["models"] = nil
		out["models_error"] = modelsErr.Error()
	}
	return out, nil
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
func dataSupervisor(cfg Config, found forgefind.Result, folders string, status *Status, publish func(dataserver.Status)) *dataserver.Supervisor {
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
		Folders:  folders,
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

func modeName(flag, setting bool) string {
	switch {
	case flag:
		return "read-only"
	case setting:
		return "read-only by the setting"
	}
	return "read-write"
}

// ReadOnlySetting makes the app read-only while it is on: the launch flag, but one the user can turn
// off again. ShellSetting is the shell a terminal runs (term.Options.Shell).
const (
	ReadOnlySetting = "app.read-only"
	ShellSetting    = "terminal.shell"
)

// lockedBy is the read-only setting, read at each change the app makes.
func lockedBy(settings *prefs.Store) func() bool {
	return func() bool {
		on, _ := settings.Bool(ReadOnlySetting)
		return on
	}
}

// tilde writes path with ~ for the home folder, as the Settings screen shows it.
func tilde(path, home string) string {
	if home == "" || path == "" {
		return path
	}
	if path == home {
		return "~"
	}
	if rest, ok := strings.CutPrefix(path, home+string(filepath.Separator)); ok {
		return "~" + string(filepath.Separator) + rest
	}
	return path
}

// copyToClipboard puts text on the system clipboard with the system's own tool.
func copyToClipboard(text string) error {
	argv, err := clipboard.Command(runtime.GOOS, os.Getenv, exec.LookPath)
	if err != nil {
		return err
	}
	return clipboard.Run(argv, text)
}
