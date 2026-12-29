// Package forgefind locates the forge the app talks to, reads its version, and finds a Python for
// forge-ui's data server.
package forgefind

import (
	"bufio"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// MinVersion is the oldest forge the app supports. The app reads forge-ui's JSON API as forge 0.24
// serves it; raise this when the app starts to rely on something newer.
const MinVersion = "0.24"

// States of a search.
const (
	Found   = "found"
	Missing = "missing"
	TooOld  = "too-old"
)

// Where a forge was found.
const (
	FromLauncher = "launcher" // the checkout that ran `forge dash open`
	FromPath     = "path"     // a `forge` on PATH
	FromFolder   = "folder"   // one of the usual install folders
)

// Result is what Find reports, as the page and the status bar show it.
type Result struct {
	State      string   `json:"state"`
	Root       string   `json:"root,omitempty"`
	Version    string   `json:"version,omitempty"`
	MinVersion string   `json:"min_version"`
	Source     string   `json:"source,omitempty"`
	Searched   []string `json:"searched,omitempty"`
}

// Env is everything Find reads from the machine, so tests can give it fake folders.
type Env struct {
	Hint string // the forge checkout `forge dash open` passed (FORGE_DASH_FORGE); may be empty
	Path string // the PATH to search
	Home string // the home directory
	GOOS string // runtime.GOOS
	// AppData is %APPDATA% on Windows, where npm keeps its global packages.
	AppData string
}

// Find looks for forge: the checkout that started the app, then PATH, then the usual install folders.
// The first forge found is the one used; it is refused when older than MinVersion.
func Find(env Env) Result {
	searched := []string{}
	try := func(root, source string) (Result, bool) {
		if root == "" {
			return Result{}, false
		}
		searched = append(searched, root)
		if !IsRoot(root) {
			return Result{}, false
		}
		version, err := ReadVersion(root)
		if err != nil {
			return Result{}, false
		}
		result := Result{State: Found, Root: root, Version: version, MinVersion: MinVersion, Source: source}
		if CompareVersions(version, MinVersion) < 0 {
			result.State = TooOld
		}
		return result, true
	}
	if result, ok := try(clean(env.Hint), FromLauncher); ok {
		return result
	}
	for _, root := range onPath(env) {
		if result, ok := try(root, FromPath); ok {
			return result
		}
	}
	for _, root := range folders(env) {
		if result, ok := try(root, FromFolder); ok {
			return result
		}
	}
	return Result{State: Missing, MinVersion: MinVersion, Searched: searched}
}

func clean(path string) string {
	if path == "" {
		return ""
	}
	if abs, err := filepath.Abs(path); err == nil {
		path = abs
	}
	return filepath.Clean(path)
}

// IsRoot says whether dir holds a forge: its `forge` entry script, its VERSION file and forge-ui's
// package, which the app runs as its data server. Foundry's `forge` has none of these.
func IsRoot(dir string) bool {
	for _, name := range []string{"forge", "VERSION", filepath.Join("ui", "forge_ui", "__init__.py")} {
		info, err := os.Stat(filepath.Join(dir, name))
		if err != nil || !info.Mode().IsRegular() {
			return false
		}
	}
	return true
}

// ReadVersion is the first line of root/VERSION.
func ReadVersion(root string) (string, error) {
	file, err := os.Open(filepath.Join(root, "VERSION"))
	if err != nil {
		return "", err
	}
	defer file.Close()
	line, err := bufio.NewReader(file).ReadString('\n')
	if err != nil && line == "" {
		return "", err
	}
	line = strings.TrimSpace(line)
	if line == "" {
		return "", os.ErrNotExist
	}
	return line, nil
}

// CompareVersions compares dotted version numbers part by part as integers ("0.24" < "0.24.1" <
// "0.25"). A part that is not a number counts as 0, so a malformed version reads as old.
func CompareVersions(a, b string) int {
	pa, pb := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < len(pa) || i < len(pb); i++ {
		var x, y int
		if i < len(pa) {
			x, _ = strconv.Atoi(strings.TrimSpace(pa[i]))
		}
		if i < len(pb) {
			y, _ = strconv.Atoi(strings.TrimSpace(pb[i]))
		}
		if x != y {
			if x < y {
				return -1
			}
			return 1
		}
	}
	return 0
}

// onPath turns each `forge` on PATH into the root it belongs to. A checkout's `forge` script sits in
// the root; npm links `<prefix>/bin/forge` to `<root>/bin/forge.js`, and on Windows puts a `forge.cmd`
// shim beside `node_modules/@giamme/forge`.
func onPath(env Env) []string {
	names := []string{"forge"}
	if env.GOOS == "windows" {
		names = []string{"forge.cmd", "forge"}
	}
	var roots []string
	for _, dir := range filepath.SplitList(env.Path) {
		if dir == "" || !filepath.IsAbs(dir) {
			continue // a relative PATH entry would make the answer depend on the current folder
		}
		for _, name := range names {
			candidate := filepath.Join(dir, name)
			info, err := os.Stat(candidate)
			if err != nil || info.IsDir() {
				continue
			}
			if env.GOOS == "windows" {
				roots = append(roots, filepath.Join(dir, "node_modules", "@giamme", "forge"))
			}
			real, err := filepath.EvalSymlinks(candidate)
			if err != nil {
				continue
			}
			switch filepath.Base(real) {
			case "forge", "forge.cmd":
				roots = append(roots, filepath.Dir(real))
			case "forge.js":
				if bin := filepath.Dir(real); filepath.Base(bin) == "bin" {
					roots = append(roots, filepath.Dir(bin))
				}
			}
		}
	}
	return unique(roots)
}

// OnPath is the root of the forge that a terminal with this PATH runs. It is empty where there is none.
func OnPath(path, goos string) string {
	if roots := onPath(Env{Path: path, GOOS: goos}); len(roots) > 0 {
		return roots[0]
	}
	return ""
}

// folders are where forge is usually installed: the git checkout the install guide suggests, and npm's
// global package folders (Homebrew, the system prefix, a user prefix, every nvm Node, Windows' npm).
func folders(env Env) []string {
	pkg := filepath.Join("node_modules", "@giamme", "forge")
	var out []string
	if env.Home != "" {
		out = append(out,
			filepath.Join(env.Home, ".claude", "skills", "forge"),
			filepath.Join(env.Home, ".npm-global", "lib", pkg),
			filepath.Join(env.Home, ".local", "lib", pkg))
		for _, node := range NvmNodes(env.Home) {
			if dir := filepath.Join(node, "lib", pkg); isDir(dir) {
				out = append(out, dir)
			}
		}
	}
	if env.GOOS == "windows" {
		if env.AppData != "" {
			out = append(out, filepath.Join(env.AppData, "npm", pkg))
		}
	} else {
		out = append(out, filepath.Join("/opt/homebrew/lib", pkg), filepath.Join("/usr/local/lib", pkg), filepath.Join("/usr/lib", pkg))
	}
	return unique(out)
}

// NvmNodes are the folders of the Nodes that nvm keeps in a home folder, the newest first. The folder is read, not looked
// through by a pattern: the way to it may hold a sign that means something in one, as "[" does.
func NvmNodes(home string) []string {
	kept := filepath.Join(home, ".nvm", "versions", "node")
	entries, _ := os.ReadDir(kept) // none for a person without nvm
	sort.SliceStable(entries, func(i, j int) bool {
		return CompareVersions(strings.TrimPrefix(entries[i].Name(), "v"), strings.TrimPrefix(entries[j].Name(), "v")) > 0
	})
	nodes := make([]string, len(entries))
	for i, entry := range entries {
		nodes[i] = filepath.Join(kept, entry.Name())
	}
	return nodes
}

// Starts says whether program, a `forge` that PATH finds, starts the forge at root: it is root's own script, npm's link to
// its forge.js, or the small script that npm on Windows, and pnpm everywhere, put there in place of a link.
func Starts(program, root string) bool {
	entry := filepath.Join(root, "bin", "forge.js")
	if sameFile(program, filepath.Join(root, "forge")) || sameFile(program, entry) {
		return true
	}
	if info, err := os.Stat(program); err != nil || !info.Mode().IsRegular() || info.Size() > shimSize {
		return false
	}
	text, err := os.ReadFile(program)
	if err != nil {
		return false
	}
	if named := beside.FindSubmatch(text); named != nil {
		return sameFile(filepath.Join(filepath.Dir(program), filepath.FromSlash(strings.ReplaceAll(string(named[1]), `\`, "/"))), entry)
	}
	named := target.FindSubmatch(text)
	return named != nil && sameFile(string(named[1]), entry)
}

// How such a script names the program it starts: npm's, and pnpm's up to 11, from the script's own folder, pnpm's since 12 in
// a line for programs that read it. They are shorter than shimSize.
var (
	beside = regexp.MustCompile(`"(?:%~?dp0%?|\$basedir)[\\/]([^"\r\n]*[\\/]bin[\\/]forge\.js)"`)
	target = regexp.MustCompile(`(?m)^# cmd-shim-target=([^\r\n]*[\\/]bin[\\/]forge\.js)\r?$`)
)

const shimSize = 16 << 10

func sameFile(a, b string) bool {
	first, err := os.Stat(a)
	if err != nil {
		return false
	}
	second, err := os.Stat(b)
	return err == nil && os.SameFile(first, second)
}

func isDir(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

func unique(paths []string) []string {
	seen := map[string]bool{}
	out := paths[:0]
	for _, path := range paths {
		if !seen[path] {
			seen[path] = true
			out = append(out, path)
		}
	}
	return out
}
