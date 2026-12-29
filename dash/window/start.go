package main

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

// starter is what the window knows of how the app is started: enough to bring it back when it has stopped (startAgain), and to
// open it by its icon (programs.go). The launcher says the program and its version in the window's environment (windowEnv in
// dash/internal/launcher/browser.go).
type starter struct {
	Program string            `json:"program"`          // forge-dash
	Window  string            `json:"window,omitempty"` // this program as it was installed: a Mac's bundle has a copy of it
	Env     map[string]string `json:"env,omitempty"`    // the settings of keptEnv that were set
	Version string            `json:"-"`                // Forge's
	// The window has the environment that the system gives a program that is opened by its icon, in which `claude` and `codex`
	// are not on the PATH.
	bare bool
}

const (
	programVariable = "FORGE_DASH_PROGRAM"
	versionVariable = "FORGE_DASH_VERSION"
)

// startFile keeps the starter of the last `forge dash open` for the time when the person opens the window by its icon.
const startFile = "start.json"

// keptEnv are the settings that say where the app has its things, and how it finds programs and writes letters. None of them
// is a secret.
var keptEnv = []string{"PATH", "LANG", "LC_ALL", "LC_CTYPE",
	"FORGE_DASH_FORGE", "FORGE_DASH_PORT", "FORGE_DASH_READONLY", "FORGE_DASH_WINDOW", "FORGE_REGISTRY", "FORGE_DATA_HOME",
	"XDG_STATE_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME"}

// starterOf is the starter as the launcher's environment has it. Its Program is empty for a window that something else started.
func starterOf(getenv func(string) string) starter {
	s := starter{Program: getenv(programVariable), Version: getenv(versionVariable), Env: map[string]string{}}
	for _, name := range keptEnv {
		if value := getenv(name); value != "" {
			s.Env[name] = value
		}
	}
	return s
}

// readStarter is the starter that path keeps.
func readStarter(path string) (starter, error) {
	s := starter{bare: true}
	data, err := os.ReadFile(path)
	if err != nil {
		return s, err
	}
	if err := json.Unmarshal(data, &s); err != nil {
		return s, err
	}
	if s.Program == "" {
		return s, errors.New(startFile + " names no program")
	}
	return s, nil
}

// How long the app may take to come up, and its window after it. The person's shell reads its settings first, and one that hangs
// is left for the way without it.
var (
	shellWait  = 20 * time.Second
	startWait  = 45 * time.Second
	windowWait = 45 * time.Second
)

// environ is the environment to start the app in.
func (s starter) environ() ([]string, error) {
	if s.Program == "" {
		return nil, errors.New("nobody said where forge-dash is")
	}
	if _, err := os.Stat(s.Program); err != nil {
		return nil, errors.New("it is no longer at " + s.Program)
	}
	// The word that a Linux desktop gave this program is for its window alone (openInOther). A program that the person starts in a
	// terminal of the app would take it for its own, and its window would come up behind the others.
	env := slices.DeleteFunc(os.Environ(), func(set string) bool {
		name, _, _ := strings.Cut(set, "=")
		return name == activationVariable || name == startupVariable
	})
	for name, value := range s.Env {
		env = append(env, name+"="+value)
	}
	return env, nil
}

// open starts the app, or finds the one that runs, as `forge dash open` does, and answers its link.
func (s starter) open(stderr io.Writer) (*url.URL, error) {
	env, err := s.environ()
	if err != nil {
		return nil, err
	}
	if argv := s.throughShell(os.Getenv("SHELL")); argv != nil && !s.runs(env) {
		link, err := runOpen(argv, env, shellWait)
		if err == nil {
			return link, nil
		}
		fmt.Fprintf(stderr, "forge-dash-window: starting the app without the shell's settings: %v\n", err)
	}
	return runOpen([]string{s.Program, "open", "--no-browser", "--keep"}, env, startWait)
}

// runs says whether the app is at work. What the person's shell says is wanted by an app that starts, and only by that: the
// shell alone can take seconds.
func (s starter) runs(env []string) bool {
	cmd := exec.Command(s.Program, "status")
	cmd.Env = env
	hideConsole(cmd)
	return cmd.Run() == nil
}

// openWindow opens the app in a window as `forge dash open` does, which brings one forward that is open already.
func (s starter) openWindow(stderr io.Writer) error {
	env, err := s.environ()
	if err != nil {
		return err
	}
	if s.throughShell(os.Getenv("SHELL")) != nil {
		// The app has what the person's shell says. Its window needs none of that.
		if _, err := s.open(stderr); err != nil {
			return err
		}
	}
	_, err = runOpen([]string{s.Program, "open", "--keep"}, env, startWait+windowWait)
	return err
}

// throughShell is the way through the person's own shell, which has what their settings say: the keys of a service, the folders
// of a version manager. It is nil where the window has all that already.
func (s starter) throughShell(shell string) []string {
	if !s.bare || !filepath.IsAbs(shell) || strings.ContainsAny(s.Program, `'\`) {
		return nil
	}
	// zsh, bash and fish read these the same way.
	return []string{shell, "-l", "-i", "-c", "'" + s.Program + "' open --no-browser --keep"}
}

// openFolder has the app open a folder, and answers its page: a project's, or that of the run whose folder it is. It goes by
// no shell, which would read the folder's name.
func (s starter) openFolder(folder string) (*url.URL, error) {
	env, err := s.environ()
	if err != nil {
		return nil, err
	}
	return runOpen([]string{s.Program, "open", "--no-browser", "--keep", folder}, env, startWait)
}

// linkIn finds the app's link in what `forge dash open` prints, among what a shell may say as it starts.
var linkIn = regexp.MustCompile(`http://127\.0\.0\.1:\d+/\?token=[\w-]+(?:#[\w/-]+)?`)

// runOpen runs argv and answers the link that it prints. The link opens the app, so it goes into no log, and neither does
// anything else that was printed beside it. Its errors are read after "It did not start: ".
func runOpen(argv, env []string, wait time.Duration) (*url.URL, error) {
	ctx, cancel := context.WithTimeout(context.Background(), wait)
	defer cancel()
	cmd := exec.CommandContext(ctx, argv[0], argv[1:]...)
	cmd.Env = env
	cmd.WaitDelay = time.Second // what a shell started beside it may hold the output open
	hideConsole(cmd)
	said := &strings.Builder{}
	cmd.Stderr = said
	out, err := cmd.Output()
	if link := linkIn.Find(out); link != nil {
		return parseLink(string(link))
	}
	if ctx.Err() != nil {
		return nil, fmt.Errorf("it gave no answer for %s", wait)
	}
	if why := lastLine(said.String()); why != "" {
		return nil, errors.New(why)
	}
	if err == nil {
		return nil, errors.New("it gave no address")
	}
	return nil, fmt.Errorf("it ended with %w", err)
}

// lastLine is the last line that a program said, without what `forge dash` begins each with.
func lastLine(said string) string {
	lines := strings.Split(strings.TrimSpace(said), "\n")
	line := strings.TrimPrefix(strings.TrimSpace(lines[len(lines)-1]), "forge dash: ")
	return strings.TrimPrefix(line, "error: ")
}

// startAgain has the app started and brings its page into this window: for whoever opened the window by its icon, and when an app
// that has stopped is wanted back. While it is being started already, that is enough.
func (d *desktop) startAgain() {
	if d.starting.TryLock() {
		defer d.starting.Unlock()
		d.startNow()
	}
}

// openFolders opens the folders that were let go of on Forge's icon, or opened with Forge in another way. They wait for an app
// that is being started.
func (d *desktop) openFolders(folders []string) {
	d.mu.Lock()
	d.folders = append(d.folders, folders...)
	d.mu.Unlock()
	d.starting.Lock()
	defer d.starting.Unlock()
	d.startNow()
	d.wantRecent()
}

// startNow brings the app's page, where a folder waits that folder's. The page that is there hears why when the app does not
// start, and the folder goes on waiting. An app that runs has its page here already, or back in it by itself: a new link would
// only load the page anew.
func (d *desktop) startNow() {
	if d.starter.Program == "" {
		return
	}
	before := d.current()
	if answers(before) {
		if at := d.openWaiting(); at != nil {
			d.goTo(at)
		}
		return
	}
	d.sayNotStarted("")
	if d.handOver(nil) {
		return
	}
	link, err := d.starter.open(d.stderr)
	if err == nil {
		link = cmp.Or(d.openWaiting(), link)
	}
	if err != nil || d.goos != "linux" {
		<-d.up // its page hears what went wrong, and only on Linux is the window on the screen before it has one
	}
	switch {
	case err != nil:
		fmt.Fprintf(d.stderr, "forge-dash-window: %v\n", err)
		d.sayNotStarted(err.Error())
	case d.current() == before: // else a second open has brought it
		d.goTo(link) // which leaves the page of an app that was only slow to answer
	}
}

// openWaiting has the app open the folders that wait, and answers the page of the last one. It is nil when there was none, or
// none that the app takes, of which the person hears.
func (d *desktop) openWaiting() (at *url.URL) {
	for _, folder := range d.takeFolders() {
		link, err := d.starter.openFolder(folder)
		if err != nil {
			fmt.Fprintf(d.stderr, "forge-dash-window: a folder was not opened: %v\n", err)
			d.warn("The folder was not opened", upperFirst(err.Error())+".")
			continue
		}
		at = link
	}
	return at
}

// takeFolders are the folders that wait, and then wait no more.
func (d *desktop) takeFolders() []string {
	d.mu.Lock()
	defer d.mu.Unlock()
	folders := d.folders
	d.folders = nil
	return folders
}

// answers says whether the app runs and takes link's sign-in.
func answers(link *url.URL) bool {
	if link == nil {
		return false
	}
	req, err := http.NewRequest(http.MethodGet, origin(link)+"/app/health", nil)
	if err != nil {
		return false
	}
	req.Header.Set("X-Forge-Dash-Token", link.Query().Get("token"))
	res, err := (&http.Client{Timeout: 2 * time.Second}).Do(req)
	if err != nil {
		return false
	}
	_ = res.Body.Close()
	return res.StatusCode == http.StatusOK
}

// sayNotStarted tells the page why, or takes back what it was told.
func (d *desktop) sayNotStarted(why string) {
	d.mu.Lock()
	was := d.notStarted
	d.notStarted = why
	d.mu.Unlock()
	if was != why {
		d.since.Store(time.Now().UnixMilli()) // the window's own page begins anew with that word
		d.track()
	}
}

// versionOf asks forge-dash for its version: "forge-dash 0.24 (commit 0dc45de3)".
func versionOf(program string) string {
	cmd := exec.Command(program, "--version")
	hideConsole(cmd)
	out, _ := cmd.Output()
	if words := strings.Fields(string(out)); len(words) > 1 && words[0] == "forge-dash" {
		return words[1]
	}
	return ""
}
