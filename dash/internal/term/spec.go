package term

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"unicode"

	commands "github.com/Giamme/forge/dash/internal/command"
)

// RequestError is an OpenRequest the manager cannot run: the page asked for something wrong.
type RequestError struct{ Reason string }

func (e *RequestError) Error() string { return e.Reason }

func badRequest(format string, args ...any) error {
	return &RequestError{Reason: fmt.Sprintf(format, args...)}
}

// spec is an OpenRequest checked and filled in.
type spec struct {
	id         string
	argv       []string
	path       string // argv[0] found on PATH
	dir        string
	env        []string
	cols, rows int
	title      string
	opener     string
	harness    string
}

const (
	maxArgs     = 64
	maxArgBytes = 4096
	maxEnv      = 64
	maxEnvValue = 32 << 10
	maxTitle    = 80
)

var envName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

func prepare(req OpenRequest, base []string, home, version, shell string) (spec, error) {
	argv := req.Command
	if len(argv) == 0 && shell != "" {
		argv = shellCommand(shell)
	}
	if len(argv) == 0 {
		argv = defaultShell(base)
	}
	if len(argv) > maxArgs {
		return spec{}, badRequest("the command has more than %d words", maxArgs)
	}
	for _, arg := range argv {
		if len(arg) > maxArgBytes || strings.ContainsRune(arg, 0) {
			return spec{}, badRequest("a word of the command is too long or holds a NUL")
		}
	}
	if argv[0] == "" {
		return spec{}, badRequest("the command names no program")
	}
	path, err := exec.LookPath(argv[0])
	if err != nil {
		return spec{}, badRequest("%s was not found", argv[0])
	}

	dir := req.Dir
	if dir == "" {
		dir = home
	}
	if dir == "" {
		dir, _ = os.UserHomeDir()
	}
	if dir == "" || !filepath.IsAbs(dir) {
		return spec{}, badRequest("the folder must be an absolute path")
	}
	if info, err := os.Stat(dir); err != nil || !info.IsDir() {
		return spec{}, badRequest("%s is not a folder", dir)
	}

	if len(req.Env) > maxEnv {
		return spec{}, badRequest("more than %d environment variables", maxEnv)
	}
	for name, value := range req.Env {
		if !envName.MatchString(name) || len(value) > maxEnvValue || strings.ContainsRune(value, 0) {
			return spec{}, badRequest("the environment variable %q is not valid", name)
		}
	}

	title := cleanTitle(req.Title)
	if title == "" {
		title = programName(argv[0])
	}
	cols, rows := clampSize(req.Cols, req.Rows)
	id := newID()
	return spec{
		id: id, argv: argv, path: path, dir: dir,
		env:  setEnv(sessionEnv(base, req.Env, runtime.GOOS, version), IDVariable, id, runtime.GOOS == "windows"),
		cols: cols, rows: rows, title: title, opener: req.Opener,
	}, nil
}

// clampSize keeps a terminal's size within what a page can show; zero is the classic 80 by 24.
func clampSize(cols, rows int) (int, int) {
	if cols <= 0 {
		cols = 80
	}
	if rows <= 0 {
		rows = 24
	}
	return min(max(cols, 2), 1000), min(max(rows, 1), 500)
}

func cleanTitle(title string) string {
	title = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, strings.TrimSpace(title))
	if runes := []rune(title); len(runes) > maxTitle {
		title = string(runes[:maxTitle])
	}
	return title
}

// programName is a program's name without its folder and, on Windows, its extension.
func programName(name string) string {
	base := filepath.Base(strings.ReplaceAll(name, `\`, "/"))
	if ext := filepath.Ext(base); strings.EqualFold(ext, ".exe") || strings.EqualFold(ext, ".cmd") || strings.EqualFold(ext, ".bat") {
		base = strings.TrimSuffix(base, ext)
	}
	return base
}

// defaultShell is the user's shell: $SHELL on Unix (a login shell on macOS, as its Terminal starts
// one), PowerShell on Windows.
func defaultShell(env []string) []string {
	if runtime.GOOS == "windows" {
		for _, name := range []string{"pwsh.exe", "powershell.exe"} {
			if _, err := exec.LookPath(name); err == nil {
				return []string{name, "-NoLogo"}
			}
		}
		if comspec := lookupEnv(env, "ComSpec", true); comspec != "" {
			return []string{comspec}
		}
		return []string{"cmd.exe"}
	}
	shell := lookupEnv(env, "SHELL", false)
	if shell == "" || !filepath.IsAbs(shell) || !executable(shell) {
		shell = "/bin/sh"
	}
	if runtime.GOOS == "darwin" {
		return []string{shell, "-l"}
	}
	return []string{shell}
}

// Shell is a shell a session can run, for the shell setting.
type Shell struct {
	Path    string   `json:"path"` // what the setting holds
	Name    string   `json:"name"`
	Command []string `json:"command"` // how a session starts it
	// Default marks the user's own shell: the one a session runs while the setting names none.
	Default bool `json:"default,omitempty"`
}

// knownShells are looked for on PATH, beside /etc/shells on Unix.
var knownShells = map[string][]string{
	"windows": {"pwsh.exe", "powershell.exe", "cmd.exe", "bash.exe", "nu.exe"},
	"unix":    {"bash", "zsh", "fish", "nu", "pwsh", "sh"},
}

// Shells lists the shells found on this machine, the user's own first. env is the environment
// sessions start from.
func Shells(env []string) []Shell {
	own := defaultShell(env)
	shells := []Shell{{Path: own[0], Name: programName(own[0]), Command: own, Default: true}}
	seen := map[string]bool{sameFile(own[0]): true}
	add := func(path string) {
		if path == "" || seen[sameFile(path)] {
			return
		}
		argv := shellCommand(path)
		if argv == nil {
			return
		}
		seen[sameFile(path)] = true
		shells = append(shells, Shell{Path: path, Name: shellName(path), Command: argv})
	}
	names := knownShells["unix"]
	if runtime.GOOS == "windows" {
		names = knownShells["windows"]
		if comspec := lookupEnv(env, "ComSpec", true); comspec != "" {
			add(comspec)
		}
		// Git for Windows puts no bash on PATH: the one that is there by itself starts WSL. Its bin\bash.exe starts usr\bin\bash.exe,
		// which is on the PATH of a program that Git Bash started.
		if bash := commands.GitBash(func(name string) string { return lookupEnv(env, name, true) }); bash != "" {
			add(bash)
			seen[sameFile(filepath.Join(filepath.Dir(filepath.Dir(bash)), "usr", "bin", "bash.exe"))] = true
		}
	} else {
		for _, path := range etcShells("/etc/shells") {
			add(path)
		}
	}
	for _, name := range names {
		if path, err := exec.LookPath(name); err == nil {
			if abs, err := filepath.Abs(path); err == nil {
				add(abs)
			}
		}
	}
	return shells
}

// shellName is what a person knows the shell at path by. On Windows two different programs are called bash.exe.
func shellName(path string) string {
	name := programName(path)
	if !strings.EqualFold(name, "bash") {
		return name
	}
	if commands.StartsWSL(path) {
		return "WSL"
	}
	if info, err := os.Stat(filepath.Join(filepath.Dir(filepath.Dir(path)), "git-bash.exe")); err == nil && !info.IsDir() {
		return "Git Bash"
	}
	return name
}

// shellCommand is how a session starts the shell at path, or nil when there is none there. On macOS
// it is a login shell, as Terminal starts one, and so is Git Bash; PowerShell starts without its banner.
func shellCommand(path string) []string {
	if !filepath.IsAbs(path) {
		return nil
	}
	if runtime.GOOS == "windows" {
		info, err := os.Stat(path)
		if err != nil || info.IsDir() {
			return nil
		}
		switch strings.ToLower(programName(path)) {
		case "pwsh", "powershell":
			return []string{path, "-NoLogo"}
		case "bash":
			if !commands.StartsWSL(path) {
				return []string{path, "--login", "-i"}
			}
		}
		return []string{path}
	}
	if !executable(path) {
		return nil
	}
	if runtime.GOOS == "darwin" {
		return []string{path, "-l"}
	}
	return []string{path}
}

// interactive are the shells /etc/shells may list that a person types in: it can list other
// programs too (tmux, screen, git-shell, rbash), which are not offered.
var interactive = map[string]bool{
	"bash": true, "zsh": true, "fish": true, "nu": true, "pwsh": true, "sh": true, "dash": true,
	"ksh": true, "mksh": true, "oksh": true, "tcsh": true, "csh": true, "elvish": true, "xonsh": true,
	"yash": true, "osh": true, "ysh": true,
}

// etcShells reads the shells a Unix system lists as valid login shells, skipping comments, anything
// that is not an absolute path, and programs that are not interactive shells.
func etcShells(file string) []string {
	data, err := os.ReadFile(file)
	if err != nil {
		return nil
	}
	var paths []string
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") || !filepath.IsAbs(line) || !interactive[filepath.Base(line)] {
			continue
		}
		paths = append(paths, line)
	}
	return paths
}

// sameFile names a file by where its links lead, so a shell found twice (/bin/bash and
// /usr/bin/bash on a merged /usr) is listed once.
func sameFile(path string) string {
	if real, err := filepath.EvalSymlinks(path); err == nil {
		return real
	}
	return path
}

func executable(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir() && info.Mode()&0o111 != 0
}

// inherited are variables the app's own environment may have from the terminal it was started in:
// a program in the app's terminal must not think it runs in that one (inside tmux, say), or that
// its size is that one's.
var inherited = []string{
	"TERM", "COLORTERM", "TERM_PROGRAM", "TERM_PROGRAM_VERSION", "COLUMNS", "LINES",
	"TMUX", "TMUX_PANE", "STY", "WINDOW", "TERM_SESSION_ID", "ITERM_SESSION_ID", "ITERM_PROFILE",
	"KITTY_WINDOW_ID", "KITTY_PID", "KITTY_LISTEN_ON", "WEZTERM_PANE", "WEZTERM_UNIX_SOCKET",
	"ALACRITTY_WINDOW_ID", "ALACRITTY_SOCKET", "ALACRITTY_LOG", "WT_SESSION", "WT_PROFILE_ID",
	"VTE_VERSION", "TERMINAL_EMULATOR", "KONSOLE_VERSION", "KONSOLE_DBUS_SESSION",
	"VSCODE_INJECTION", "VSCODE_SHELL_INTEGRATION", "FORGE_DASH_TOKEN",
}

// IDVariable says to the programs in a session which one they are in: a run that starts there writes it down
// (scripts/forge_origin.py), so that its page leads back to this terminal.
const IDVariable = "FORGE_DASH_TERMINAL"

// sessionEnv is the environment a session starts with: the app's, without what belongs to another
// terminal, with this terminal's own variables, then the request's.
func sessionEnv(base []string, extra map[string]string, goos, version string) []string {
	fold := goos == "windows" // Windows names are not case-sensitive
	out := make([]string, 0, len(base)+len(extra)+4)
	for _, entry := range base {
		name, _, _ := strings.Cut(entry, "=")
		if name == "" || !hasName(inherited, name, fold) {
			out = append(out, entry)
		}
	}
	own := [][2]string{{"COLORTERM", "truecolor"}, {"TERM_PROGRAM", "forge-dash"}}
	if goos != "windows" {
		own = append(own, [2]string{"TERM", "xterm-256color"})
	}
	if version != "" {
		own = append(own, [2]string{"TERM_PROGRAM_VERSION", version})
	}
	for _, pair := range own {
		out = setEnv(out, pair[0], pair[1], fold)
	}
	names := make([]string, 0, len(extra))
	for name := range extra {
		names = append(names, name)
	}
	slices.Sort(names)
	for _, name := range names {
		out = setEnv(out, name, extra[name], fold)
	}
	return out
}

func setEnv(env []string, name, value string, fold bool) []string {
	for i, entry := range env {
		if key, _, _ := strings.Cut(entry, "="); sameName(key, name, fold) {
			env[i] = name + "=" + value
			return env
		}
	}
	return append(env, name+"="+value)
}

func lookupEnv(env []string, name string, fold bool) string {
	value := ""
	for _, entry := range env {
		if key, v, ok := strings.Cut(entry, "="); ok && sameName(key, name, fold) {
			value = v // the last one wins, as in os/exec
		}
	}
	return value
}

func sameName(a, b string, fold bool) bool {
	if fold {
		return strings.EqualFold(a, b)
	}
	return a == b
}

func hasName(list []string, name string, fold bool) bool {
	for _, item := range list {
		if sameName(item, name, fold) {
			return true
		}
	}
	return false
}

// ErrNotStarted wraps a failure to start the program on its terminal.
var ErrNotStarted = errors.New("the terminal did not start")

func notStarted(err error) error {
	return fmt.Errorf("%w: %v", ErrNotStarted, err)
}
