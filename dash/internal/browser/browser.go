// Package browser starts the browsers the app shows in: a Chromium-family browser for the app's own
// window (`forge dash open`), the user's default browser for a tab, and the default browser again for
// a link to another site clicked in that window.
package browser

import (
	"context"
	"errors"
	"fmt"
	"html/template"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/proc"
)

// ChromeVariable names the browser for the app's window: one Find does not know (Vivaldi, a Flatpak's
// command), or one of several.
const ChromeVariable = "FORGE_DASH_CHROME"

// Chromium is a browser of Chromium's family (Chrome, Edge, Brave, Chromium), which can show a page in
// a window of its own: --app, with no tabs and no address bar.
type Chromium struct {
	Name string // as people know it: "Google Chrome"
	Path string // the program; on macOS the .app, which `open` starts
	// Snap is the snap's name when the browser is one (Ubuntu's Chromium). A snap reads no hidden
	// folder of the home folder, such as ~/.local, so its files go in ~/snap/<name>/common.
	Snap string
}

// Machine is what the finders read of this computer and how they start programs; tests stand in for
// it.
type Machine struct {
	OS       string // runtime.GOOS
	Home     string
	Getenv   func(string) string
	Exists   func(string) bool
	LookPath func(string) (string, error)
	Resolve  func(string) (string, error) // filepath.EvalSymlinks
	Query    func(name string, args ...string) (string, error)
	// Start starts a program that shows a window, and leaves it running. tells says that the program's code can be believed:
	// one that ends at once with another than 0 has shown nothing.
	Start func(argv []string, tells bool) error
}

// This is the machine the app runs on.
func This(goos string) Machine {
	home, _ := os.UserHomeDir()
	return Machine{
		OS:     goos,
		Home:   home,
		Getenv: os.Getenv,
		Exists: func(path string) bool {
			_, err := os.Stat(path)
			return err == nil
		},
		LookPath: exec.LookPath,
		Resolve:  filepath.EvalSymlinks,
		Query: func(name string, args ...string) (string, error) {
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			cmd := exec.CommandContext(ctx, name, args...)
			cmd.WaitDelay = time.Second // a program that it started may keep the output open, and never end
			out, err := cmd.Output()
			return string(out), err
		},
		Start: start,
	}
}

// start starts argv detached, waits a little for a program that only hands its work on (a browser
// that is already running, `open`, xdg-open), and leaves one that keeps running: it must not hold
// `forge dash open`.
func start(argv []string, tells bool) error {
	cmd := exec.Command(argv[0], argv[1:]...)
	proc.DetachWindowed(cmd)
	if err := cmd.Start(); err != nil {
		return err
	}
	ended := make(chan error, 1)
	go func() { ended <- cmd.Wait() }()
	select {
	case err := <-ended:
		if tells && err != nil {
			return fmt.Errorf("%s: %w", filepath.Base(argv[0]), err)
		}
	case <-time.After(2 * time.Second):
	}
	return nil
}

var macBrowsers = []struct{ name, bundle string }{
	{"Google Chrome", "Google Chrome"},
	{"Microsoft Edge", "Microsoft Edge"},
	{"Brave", "Brave Browser"},
	{"Chromium", "Chromium"},
}

var windowsBrowsers = []struct {
	name  string
	path  []string
	roots []string // the variables of the folders it installs in
}{
	{"Google Chrome", []string{"Google", "Chrome", "Application", "chrome.exe"}, []string{"ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"}},
	{"Microsoft Edge", []string{"Microsoft", "Edge", "Application", "msedge.exe"}, []string{"ProgramFiles(x86)", "ProgramFiles"}},
	{"Brave", []string{"BraveSoftware", "Brave-Browser", "Application", "brave.exe"}, []string{"ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"}},
	{"Chromium", []string{"Chromium", "Application", "chrome.exe"}, []string{"LOCALAPPDATA"}},
}

var linuxBrowsers = []struct {
	name     string
	commands []string
}{
	{"Google Chrome", []string{"google-chrome-stable", "google-chrome"}},
	{"Microsoft Edge", []string{"microsoft-edge-stable", "microsoft-edge"}},
	{"Brave", []string{"brave-browser", "brave"}},
	{"Chromium", []string{"chromium", "chromium-browser"}},
}

// ErrNoChrome is FindChromium's answer when ChromeVariable names no program.
var ErrNoChrome = errors.New(ChromeVariable + " names no program")

// FindChromium finds a browser for the app's window: the one ChromeVariable names, else Chrome, Edge,
// Brave or Chromium where each installs, in that order; on Linux one that is not a snap first. It is
// nil when there is none.
func (m Machine) FindChromium() (*Chromium, error) {
	if named := strings.TrimSpace(m.Getenv(ChromeVariable)); named != "" {
		// a path (on macOS an .app too), or a command on PATH
		path := named
		if !strings.ContainsAny(named, `/\`) {
			found, err := m.LookPath(named)
			if err != nil {
				return nil, ErrNoChrome
			}
			path = found
		} else if !m.Exists(named) {
			return nil, ErrNoChrome
		}
		name := strings.TrimSuffix(filepath.Base(path), ".app")
		return &Chromium{Name: name, Path: path, Snap: m.snapOf(path)}, nil
	}
	switch m.OS {
	case "darwin":
		for _, b := range macBrowsers {
			for _, dir := range []string{"/Applications", filepath.Join(m.Home, "Applications")} {
				app := filepath.Join(dir, b.bundle+".app")
				if m.Exists(filepath.Join(app, "Contents", "MacOS", b.bundle)) {
					return &Chromium{Name: b.name, Path: app}, nil
				}
			}
		}
	case "windows":
		for _, b := range windowsBrowsers {
			for _, root := range b.roots {
				base := m.Getenv(root)
				if base == "" {
					continue
				}
				program := filepath.Join(append([]string{base}, b.path...)...)
				if m.Exists(program) {
					return &Chromium{Name: b.name, Path: program}, nil
				}
			}
		}
	default:
		var snap *Chromium
		for _, b := range linuxBrowsers {
			for _, command := range b.commands {
				path, err := m.LookPath(command)
				if err != nil {
					continue
				}
				found := &Chromium{Name: b.name, Path: path, Snap: m.snapOf(path)}
				if found.Snap == "" {
					return found, nil
				}
				if snap == nil {
					snap = found
				}
			}
		}
		return snap, nil
	}
	return nil, nil
}

// snapOf is the snap's name when path starts one: a command in /snap/bin (named <snap> or
// <snap>.<app>), which links to /usr/bin/snap, or Ubuntu's chromium-browser, a script that starts the
// chromium snap.
func (m Machine) snapOf(path string) string {
	if m.OS == "darwin" || m.OS == "windows" {
		return ""
	}
	resolved, err := m.Resolve(path)
	if strings.HasPrefix(path, "/snap/bin/") || (err == nil && (resolved == "/usr/bin/snap" || strings.HasPrefix(resolved, "/snap/"))) {
		name, _, _ := strings.Cut(filepath.Base(path), ".")
		if name == "chromium-browser" {
			name = "chromium"
		}
		return name
	}
	if filepath.Base(path) == "chromium-browser" && m.Exists("/snap/bin/chromium") {
		return "chromium"
	}
	return ""
}

// snapDir is where the app's files for a snap browser go: ~/snap/<name>/common/forge-dash, which the
// snap can read.
func (m Machine) snapDir(snap string) string {
	return filepath.Join(m.Home, "snap", snap, "common", "forge-dash")
}

// openPage goes on to the app by itself. It has the ground of the app's page (the desk of the Forge theme), so that a
// dark window does not start white, and shows its link only when the browser has not gone on.
var openPage = template.Must(template.New("open").Parse(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="dark light"><meta http-equiv="refresh" content="0;url={{.}}">
<title>Forge</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#090c0b;color:#b6bcb8;font:14px/1.6 Inter,system-ui,sans-serif}
@media(prefers-color-scheme:light){body{background:#ebeeeb;color:#414844}}
a{color:inherit;animation:late 1.5s}
@keyframes late{from,to{visibility:hidden}}
</style></head>
<body><p><a href="{{.}}">Open Forge</a></p></body></html>
`))

// writePage writes the page that sends a browser on to link into dir, readable by this user only, and
// returns its path. The link carries the launch's token, and a command line can be read by
// every user of the machine, so a browser is given this file instead (as Jupyter does).
func (m Machine) writePage(dir, link string) (string, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	page := filepath.Join(dir, "open.html")
	file, err := os.OpenFile(page, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return "", err
	}
	err = openPage.Execute(file, link)
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return "", err
	}
	return page, nil
}

// fileURL is path as an address, whatever is in the names of its folders. Chrome takes only ASCII after --app=, and opened
// an empty window for the page of somebody whose folder is C:\Users\Zoë.
func fileURL(goos, path string) string {
	if goos == "windows" {
		path = "/" + strings.ReplaceAll(path, `\`, "/")
	}
	return (&url.URL{Scheme: "file", Path: path}).String()
}

// WindowSize is the window's size the first time it opens; the browser keeps the size it is given
// after that.
const WindowSize = "1440,900"

// Window opens link in a window of its own of c, a browser profile of the app's own: <stateDir>/window
// (for a snap, in the snap's folder). The profile keeps the window's size and place, and has none of
// the user's sign-ins or extensions; links to other sites open in the user's own browser (OpenURL).
func (m Machine) Window(c *Chromium, stateDir, link string) error {
	dir := stateDir
	if c.Snap != "" {
		dir = m.snapDir(c.Snap)
	}
	page, err := m.writePage(dir, link)
	if err != nil {
		return err
	}
	// On Windows one that hands the page to a window that is open may end with a code of its own.
	return m.Start(m.windowCommand(c, fileURL(m.OS, page), filepath.Join(dir, "window")), m.OS != "windows")
}

func (m Machine) windowCommand(c *Chromium, target, profile string) []string {
	args := []string{
		"--app=" + target,
		"--user-data-dir=" + profile,
		// a profile of its own starts with none of a new browser's questions
		"--no-first-run",
		"--no-default-browser-check",
	}
	if !m.Exists(profile) {
		args = append(args, "--window-size="+WindowSize)
	}
	if m.OS != "darwin" && m.OS != "windows" {
		// The profile holds nothing but the app's page: no keyring for it, and so no prompt to unlock one.
		args = append(args, "--password-store=basic")
	}
	if m.OS == "darwin" && strings.HasSuffix(c.Path, ".app") {
		// a new instance: the app's profile is not the browser's usual one
		return append([]string{"open", "-n", "-a", c.Path, "--args"}, args...)
	}
	return append([]string{c.Path}, args...)
}

// Tab opens link in a tab of the user's default browser, through the page writePage writes.
func (m Machine) Tab(stateDir, link string) error {
	dir := stateDir
	if snap := m.tabSnap(); snap != "" {
		dir = m.snapDir(snap)
	}
	page, err := m.writePage(dir, link)
	if err != nil {
		return err
	}
	target := fileURL(m.OS, page)
	if m.OS == "windows" { // which takes the letters as they are, and their numbers for those of its own old alphabet
		target = "file:///" + strings.ReplaceAll(page, `\`, "/")
	}
	return m.open(target)
}

// tabSnap is the snap's name when the browser a page opens in is a snap, as Ubuntu's Firefox is: the
// command $BROWSER names, else the default for web pages (xdg-mime), whose file is <snap>_<app>.desktop.
func (m Machine) tabSnap() string {
	if m.OS == "darwin" || m.OS == "windows" {
		return ""
	}
	if browser := firstBrowser(m.Getenv("BROWSER")); browser != "" {
		fields := strings.Fields(browser)
		if path, err := m.LookPath(fields[0]); err == nil {
			return m.snapOf(path)
		}
		return ""
	}
	if m.Query == nil {
		return ""
	}
	out, err := m.Query("xdg-mime", "query", "default", "text/html")
	if err != nil {
		return ""
	}
	desktop := strings.TrimSuffix(strings.TrimSpace(out), ".desktop")
	if name, _, ok := strings.Cut(desktop, "_"); ok && name != "" && !strings.ContainsAny(name, `/\`) && m.Exists("/snap/"+name) {
		return name
	}
	return ""
}

// open opens target, a file or a web address, the way the system opens one.
func (m Machine) open(target string) error {
	switch m.OS {
	case "darwin":
		return m.Start([]string{"open", target}, true)
	case "windows":
		return m.Start([]string{"rundll32", "url.dll,FileProtocolHandler", target}, false)
	}
	if browser := firstBrowser(m.Getenv("BROWSER")); browser != "" {
		if strings.Contains(browser, "%s") {
			fields := strings.Fields(browser)
			for i := range fields {
				fields[i] = strings.ReplaceAll(fields[i], "%s", target)
			}
			return m.Start(fields, false)
		}
		return m.Start([]string{browser, target}, false) // on WSL that may be explorer.exe, which always ends with 1
	}
	return m.Start([]string{"xdg-open", target}, true)
}

// firstBrowser is the first command of $BROWSER, a list separated like PATH (Python's webbrowser reads
// it the same way).
func firstBrowser(value string) string {
	for _, entry := range filepath.SplitList(value) {
		if entry = strings.TrimSpace(entry); entry != "" {
			return entry
		}
	}
	return ""
}

// ErrAddress is OpenURL's answer to an address it does not open.
var ErrAddress = errors.New("only an http or https address of another site opens")

// MaxAddress is the longest address OpenURL opens.
const MaxAddress = 4096

// Outside is raw as an address OpenURL opens: http or https, with a host and no user name or
// password in it.
func Outside(raw string) (*url.URL, error) {
	if raw == "" || len(raw) > MaxAddress || strings.ContainsAny(raw, " \t\r\n") {
		return nil, ErrAddress
	}
	address, err := url.Parse(raw)
	if err != nil || (address.Scheme != "http" && address.Scheme != "https") || address.Host == "" || address.User != nil {
		return nil, ErrAddress
	}
	return address, nil
}

// OpenURL opens an address of another site in the user's default browser: a link clicked in the app's
// window, whose browser profile is the app's own.
func (m Machine) OpenURL(raw string) error {
	address, err := Outside(raw)
	if err != nil {
		return err
	}
	return m.open(address.String())
}
