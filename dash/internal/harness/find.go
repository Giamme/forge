package harness

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/forgefind"
)

// The states of a harness on this machine.
const (
	Ready   = "ready"    // forge finds it: on PATH, or where forge looks on Windows (forge doctor's "found")
	OffPath = "off-path" // installed in a known folder, but not on PATH: forge does not find it
	Missing = "missing"
)

// System is what discovery reads from the machine. Tests give it fake folders and fake programs.
type System struct {
	GOOS   string
	Home   string
	Path   string              // the PATH forge's commands get
	Getenv func(string) string // LOCALAPPDATA, APPDATA, USERPROFILE, PATHEXT
	// ForgeRoot is the forge the app talks to: the skill a harness's link must lead to. Empty: forge
	// was not found, and no link can be told right.
	ForgeRoot string
	Registry  string // the model registry (FORGE_REGISTRY, else <forge>/registry.tsv)
	// Shared are the folders every user's installers use, besides those under the home folder:
	// Homebrew's and /usr/local/bin. HostSystem names them; tests leave them out.
	Shared []string
	// Doctor runs `forge doctor` and answers what it printed. Nil, or an error: the app's own lookup,
	// which follows forge-dispatch.sh's resolve_binary, stands in for it.
	Doctor func(ctx context.Context) (string, error)
	// Version runs `<binary> --version` and answers what it printed. Nil: it runs, with VersionTimeout.
	Version func(ctx context.Context, path string) (string, error)
	// MayChange says whether this person may put something else into a folder. Nil: the system is asked.
	MayChange func(dir string) bool
	// NPMFolder is where npm puts a harness, when only an administrator may change that folder, else "". Nil: npm is asked.
	NPMFolder func(ctx context.Context) string
	Now       func() time.Time
}

// VersionTimeout bounds a harness's version flag: one that hangs is shown as not starting.
const VersionTimeout = 8 * time.Second

// Found is a harness as discovery found it.
type Found struct {
	ID     string `json:"id"`
	Binary string `json:"binary"`
	State  string `json:"state"`
	Path   string `json:"path,omitempty"` // where it was found
	Real   string `json:"real,omitempty"` // the file behind it, links resolved
	// Version is what its version flag printed, as a version. Broken says why there is none: it did not
	// start, or printed no version.
	Version string `json:"version,omitempty"`
	Broken  string `json:"broken,omitempty"`
	// Doctor is forge doctor's word on it, when forge doctor answered: its path, or why it is missing.
	Doctor  string     `json:"doctor,omitempty"`
	Channel Install    `json:"channel"`
	Skill   SkillState `json:"skill"`
	Models  []Model    `json:"models"` // forge's registry rows that run on it
}

// Install is how a harness was installed, read from where it lives.
type Install struct {
	ID      string `json:"id"`   // installer, npm, brew, winget or other
	Name    string `json:"name"` // as the page shows it: "npm under nvm", "Homebrew cask codex"
	Package string `json:"package,omitempty"`
	MovedTo string `json:"moved_to,omitempty"` // the npm package that replaced it
	Prefix  string `json:"prefix,omitempty"`   // npm's global prefix, or Homebrew's
	Brew    *Brew  `json:"brew,omitempty"`
	Detail  string `json:"detail,omitempty"` // for other: what the path says, such as "bun"
}

// The states of forge's skill in a harness.
const (
	Linked      = "linked"       // its skills folder links to this forge
	Copied      = "copied"       // a copy of forge, as Windows needs for some harnesses
	Plugin      = "plugin"       // antigravity: forge was added as a plugin (a copy)
	Stale       = "stale"        // a copy of another version of forge
	ReadsClaude = "reads-claude" // it reads ~/.claude/skills, where forge is linked
	NotLinked   = "not-linked"   // forge install would link it
	NoFolder    = "no-folder"    // its skills folder is not there yet: forge install makes it and links forge
	OtherForge  = "other-forge"  // its link leads to another forge
	InTheWay    = "in-the-way"   // a folder named forge that forge did not put there
)

// renewed is what to say of a copy of forge, which stays as it is when forge is updated.
const renewed = "forge install renews it after an update"

// SkillState is whether forge is linked into a harness.
type SkillState struct {
	State string `json:"state,omitempty"`
	// Text is what there is to say after the state's own words (SKILL_WORDS in web/src/lib/harnesses.ts), empty when they say it all.
	Text string `json:"text,omitempty"`
	Path string `json:"path,omitempty"`
}

// Model is a registry row: an alias and the model it runs on the harness.
type Model struct {
	Alias string `json:"alias"`
	Model string `json:"model"`
}

// Scan is one look at the machine.
type Scan struct {
	At int64 `json:"at"` // epoch milliseconds
	// Looked are the folders searched besides PATH that exist here, as the page names them.
	Looked []string `json:"looked"`
	// Doctor is empty when forge doctor answered, else why its answer is missing.
	Doctor    string  `json:"doctor,omitempty"`
	Harnesses []Found `json:"harnesses"`
	// NPM is the folder that npm puts a harness into, when only an administrator may change it.
	NPM string `json:"npm,omitempty"`
}

// Discover looks for forge's eleven harnesses. It reads files, runs each harness's version flag and forge doctor, and may ask npm where
// it installs; it calls no model and sends nothing anywhere.
func Discover(ctx context.Context, sys System, cat *Catalogue) Scan {
	if sys.Getenv == nil {
		sys.Getenv = func(string) string { return "" }
	}
	if sys.Now == nil {
		sys.Now = time.Now
	}
	if sys.Version == nil {
		sys.Version = runVersion
	}
	if sys.NPMFolder == nil {
		sys.NPMFolder = sys.askNPM
	}
	scan := Scan{At: sys.Now().UnixMilli(), Looked: []string{}}
	known := knownFolders(sys)
	for _, dir := range known {
		scan.Looked = append(scan.Looked, tilde(dir.shown, sys.Home))
	}
	var doctor map[string]doctorLine
	if sys.Doctor == nil {
		scan.Doctor = "forge was not found, so the app looked for itself"
	} else if out, err := sys.Doctor(ctx); err != nil && out == "" {
		scan.Doctor = "forge doctor did not answer: " + err.Error()
	} else {
		doctor = parseDoctor(out) // it exits 1 when a harness is missing, which is no failure here
		if len(doctor) == 0 {
			scan.Doctor = "forge doctor's answer had no harness table"
		}
	}
	models := readRegistry(sys.Registry)

	scan.Harnesses = make([]Found, len(cat.Harnesses))
	var wg sync.WaitGroup
	wg.Go(func() { scan.NPM = sys.NPMFolder(ctx) })
	for i := range cat.Harnesses {
		entry := &cat.Harnesses[i]
		found := Found{ID: entry.ID, Binary: entry.Binary, State: Missing, Models: models[entry.ID]}
		if found.Models == nil {
			found.Models = []Model{}
		}
		own := resolveBinary(sys, entry.ID, entry.Binary)
		line, asked := doctor[entry.ID]
		switch {
		case asked && line.found:
			// forge's own answer; on Windows it is a path in Git Bash's form, so the app's stands in.
			found.State, found.Path = Ready, line.detail
			if (sys.GOOS == "windows" || !filepath.IsAbs(line.detail)) && own != "" {
				found.Path = own
			}
		case asked && own != "":
			found.State, found.Path = OffPath, own // the app sees it where forge does not: forge's word wins
		case !asked && own != "":
			found.State, found.Path = Ready, own
		}
		if asked {
			found.Doctor = line.detail
		}
		if found.State == Missing {
			if path := lookInAll(known, entry.Binary, sys); path != "" {
				found.State, found.Path = OffPath, path
			}
		}
		if found.State != Missing {
			found.Real = realPath(found.Path)
			found.Channel = channelOf(entry, found, sys)
			found.Skill = skillOf(entry, sys)
		}
		scan.Harnesses[i] = found
		if found.State == Missing {
			continue
		}
		wg.Add(1)
		go func(f *Found) {
			defer wg.Done()
			out, err := sys.Version(ctx, f.Path)
			f.Version = parseVersion(out)
			switch {
			case f.Version != "":
			case errors.Is(err, errSlow):
				f.Broken = fmt.Sprintf("its version flag gave no answer within %s", VersionTimeout)
			case strings.TrimSpace(out) != "":
				f.Broken = "its version flag printed no version: " + firstLine(out)
			case err != nil:
				f.Broken = "it did not start: " + firstLine(err.Error())
			default:
				f.Broken = "its version flag printed nothing"
			}
		}(&scan.Harnesses[i])
	}
	wg.Wait()
	return scan
}

type doctorLine struct {
	found  bool
	detail string
}

var doctorRow = regexp.MustCompile(`^(\S+)\s+(found|MISSING)\s+(.*?)\s*$`)

// parseDoctor reads forge doctor's harness table (forge-dispatch.sh doctor): HARNESS STATUS DETAIL.
func parseDoctor(out string) map[string]doctorLine {
	lines := map[string]doctorLine{}
	for _, line := range strings.Split(out, "\n") {
		match := doctorRow.FindStringSubmatch(strings.TrimRight(line, "\r"))
		if match == nil || !slices.Contains(IDs, match[1]) {
			continue
		}
		if _, seen := lines[match[1]]; !seen {
			lines[match[1]] = doctorLine{found: match[2] == "found", detail: match[3]}
		}
	}
	return lines
}

// resolveBinary finds a harness as forge-dispatch.sh's resolve_binary does: PATH first, then, on
// Windows only, the .cmd shim on PATH and the per-user install folders forge knows.
func resolveBinary(sys System, id, binary string) string {
	if path := lookPath(binary, sys); path != "" {
		return path
	}
	if sys.GOOS != "windows" {
		return ""
	}
	if path := lookPath(binary+".cmd", sys); path != "" {
		return path
	}
	local, appData, profile := sys.Getenv("LOCALAPPDATA"), sys.Getenv("APPDATA"), sys.Getenv("USERPROFILE")
	var candidates []string
	switch id {
	case "antigravity":
		candidates = []string{join(local, "agy", "bin", "agy.exe")}
	case "opencode":
		if path := lookPath("opencode-cli", sys); path != "" {
			return path
		}
		candidates = []string{join(local, "Programs", "@opencode-aidesktop", "resources", "opencode-cli.exe"),
			join(appData, "npm", "opencode.cmd"), join(appData, "npm", "opencode")}
	case "claude":
		candidates = []string{join(profile, ".local", "bin", "claude.exe"), join(sys.Home, ".local", "bin", "claude.exe")}
	case "vibe":
		candidates = []string{join(profile, ".local", "bin", "vibe.exe"), join(sys.Home, ".local", "bin", "vibe.exe")}
	case "openclaude", "codex", "pi", "kimi", "copilot", "qwen":
		candidates = []string{join(appData, "npm", binary+".cmd"), join(appData, "npm", binary)}
	}
	for _, path := range candidates {
		if path != "" && isFile(path) {
			return path
		}
	}
	return ""
}

// join is filepath.Join of a folder from the environment, or "" when the variable was not set.
func join(base string, parts ...string) string {
	if base == "" {
		return ""
	}
	return filepath.Join(append([]string{base}, parts...)...)
}

// lookPath is `command -v name` on sys.Path: the first executable file of that name, with Windows's
// extensions there. Like bash's, it names the first file of that name it cannot run when there is no
// other, so the app says what forge doctor says: found (and, here, that it does not start).
func lookPath(name string, sys System) string {
	fallback := ""
	for _, dir := range filepath.SplitList(sys.Path) {
		if dir == "" || !filepath.IsAbs(dir) {
			continue // a relative PATH entry depends on where forge runs
		}
		if path := lookIn(dir, name, sys); path != "" {
			return path
		}
		if fallback == "" && sys.GOOS != "windows" && isFile(filepath.Join(dir, name)) {
			fallback = filepath.Join(dir, name)
		}
	}
	return fallback
}

// lookIn is name in dir when it is a program there.
func lookIn(dir, name string, sys System) string {
	if sys.GOOS == "windows" {
		if filepath.Ext(name) != "" && isFile(filepath.Join(dir, name)) {
			return filepath.Join(dir, name)
		}
		exts := strings.Split(strings.ToLower(sys.Getenv("PATHEXT")), ";")
		if sys.Getenv("PATHEXT") == "" {
			exts = []string{".com", ".exe", ".bat", ".cmd"}
		}
		for _, ext := range exts {
			if ext != "" && isFile(filepath.Join(dir, name+ext)) {
				return filepath.Join(dir, name+ext)
			}
		}
		return ""
	}
	path := filepath.Join(dir, name)
	info, err := os.Stat(path)
	if err != nil || info.IsDir() || info.Mode()&0o111 == 0 {
		return ""
	}
	return path
}

func isFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

type folder struct {
	path  string
	shown string
}

// lookInAll is lookIn for the first of the folders that has the program.
func lookInAll(folders []folder, name string, sys System) string {
	for _, dir := range folders {
		if path := lookIn(dir.path, name, sys); path != "" {
			return path
		}
	}
	return ""
}

// knownFolders are where harnesses are installed besides PATH, that exist here: each installer's own
// folder, npm's and Homebrew's usual ones, and every node version nvm keeps.
func knownFolders(sys System) []folder {
	var dirs []folder
	add := func(path, shown string) {
		if path == "" {
			return
		}
		if info, err := os.Stat(path); err == nil && info.IsDir() {
			dirs = append(dirs, folder{path, shown})
		}
	}
	home := sys.Home
	if sys.GOOS == "windows" {
		local, appData := sys.Getenv("LOCALAPPDATA"), sys.Getenv("APPDATA")
		add(join(home, ".local", "bin"), join(home, ".local", "bin"))
		add(join(appData, "npm"), join(appData, "npm"))
		add(join(local, "agy", "bin"), join(local, "agy", "bin"))
		add(join(local, "Microsoft", "WinGet", "Links"), join(local, "Microsoft", "WinGet", "Links"))
		add(join(home, ".grok", "bin"), join(home, ".grok", "bin"))
		add(join(home, ".pi", "agent", "bin"), join(home, ".pi", "agent", "bin"))
		add(join(home, ".kimi-code", "bin"), join(home, ".kimi-code", "bin"))
		add(join(local, "qwen-code", "bin"), join(local, "qwen-code", "bin"))
		return dirs
	}
	if home != "" {
		for _, sub := range [][]string{{".local", "bin"}, {".opencode", "bin"}, {".grok", "bin"}, {".pi", "agent", "bin"}, {".kimi-code", "bin"}, {".npm-global", "bin"}, {"bin"}} {
			add(filepath.Join(append([]string{home}, sub...)...), filepath.Join(append([]string{home}, sub...)...))
		}
		for _, node := range forgefind.NvmNodes(home) { // the newest node first, as a guess
			add(filepath.Join(node, "bin"), filepath.Join(node, "bin"))
		}
	}
	for _, dir := range sys.Shared {
		add(dir, dir)
	}
	return dirs
}

// sharedFolders are the folders besides the home folder where installers put programs, by system.
func sharedFolders(goos string) []string {
	switch goos {
	case "darwin":
		return []string{"/opt/homebrew/bin", "/usr/local/bin"}
	case "linux":
		return []string{"/usr/local/bin", "/home/linuxbrew/.linuxbrew/bin"}
	}
	return nil
}

func realPath(path string) string {
	if real, err := filepath.EvalSymlinks(path); err == nil {
		return real
	}
	return path
}

// slashes is a path with / between its parts, in lower case on Windows, to match pieces against.
func slashes(path, goos string) string {
	path = filepath.ToSlash(path)
	if goos == "windows" {
		path = strings.ToLower(strings.ReplaceAll(path, `\`, "/"))
	}
	return path
}

var shimModule = regexp.MustCompile(`node_modules[\\/]((?:@[^\\/"'\s]+[\\/])?[^\\/"'\s]+)`)

// channelOf reads how a harness was installed from where its binary lives.
func channelOf(entry *Entry, found Found, sys System) Install {
	real := slashes(found.Real, sys.GOOS)
	link := slashes(found.Path, sys.GOOS)
	switch {
	case strings.Contains(real, "/.bun/"):
		return Install{ID: "other", Name: "bun", Detail: "bun"}
	case strings.Contains(real, "/pnpm/"):
		return Install{ID: "other", Name: "pnpm", Detail: "pnpm"}
	case strings.Contains(real, "/.volta/"):
		return Install{ID: "other", Name: "Volta", Detail: "volta"}
	}
	if i := strings.Index(real, "/node_modules/"); i >= 0 {
		return npmInstall(entry, found.Real, real[i+len("/node_modules/"):], prefixOf(found.Real, i, sys.GOOS), sys)
	}
	if sys.GOOS == "windows" && strings.HasSuffix(slashes(filepath.Dir(found.Path), sys.GOOS), "/npm") {
		// npm's Windows shims are small scripts that name the package's folder.
		if pkg := shimPackage(found.Path); pkg != "" {
			return npmInstall(entry, found.Real, pkg, filepath.Dir(found.Path), sys)
		}
	}
	for _, marker := range []string{"/Cellar/", "/Caskroom/"} {
		marker = filepath.FromSlash(marker)
		i := strings.Index(found.Real, marker)
		if i < 0 || sys.GOOS == "windows" {
			continue
		}
		rest := strings.SplitN(found.Real[i+len(marker):], string(filepath.Separator), 3)
		kind, name := "cask", rest[0]
		if strings.Contains(marker, "Cellar") {
			kind = "formula"
			if len(rest) > 1 {
				if tap := brewTap(filepath.Join(found.Real[:i+len(marker)], rest[0], rest[1])); tap != "" {
					name = tap + "/" + name
				}
			}
		}
		return Install{ID: "brew", Name: "Homebrew " + kind + " " + name, Prefix: found.Real[:i], Brew: &Brew{Kind: kind, Name: name}}
	}
	for _, ch := range entry.ChannelsFor(sys.GOOS) {
		for _, marker := range ch.Detect {
			marker = slashes(marker, sys.GOOS)
			if strings.Contains(real, marker) || strings.Contains(link, marker) {
				return Install{ID: ch.ID, Name: ch.Name}
			}
		}
	}
	return Install{ID: "other", Name: "another way"}
}

// brewTap is the tap a formula came from, read from the receipt Homebrew keeps in its folder (keg):
// "" for Homebrew's own formulae, or when there is no receipt.
func brewTap(keg string) string {
	data, err := os.ReadFile(filepath.Join(keg, "INSTALL_RECEIPT.json"))
	if err != nil {
		return ""
	}
	var receipt struct {
		Source struct {
			Tap string `json:"tap"`
		} `json:"source"`
	}
	if json.Unmarshal(data, &receipt) != nil || receipt.Source.Tap == "homebrew/core" || strings.Count(receipt.Source.Tap, "/") != 1 {
		return ""
	}
	return strings.ToLower(receipt.Source.Tap)
}

// prefixOf is npm's global prefix for a package under node_modules at index i of the slashed path:
// the folder above lib/node_modules on Unix, the one holding node_modules on Windows.
func prefixOf(real string, i int, goos string) string {
	prefix := real[:i]
	if goos != "windows" {
		prefix = strings.TrimSuffix(prefix, string(filepath.Separator)+"lib")
	}
	return prefix
}

func npmInstall(entry *Entry, real, rest string, prefix string, sys System) Install {
	parts := strings.Split(rest, "/")
	name := parts[0]
	if strings.HasPrefix(name, "@") && len(parts) > 1 {
		name += "/" + parts[1]
	}
	install := Install{ID: "npm", Name: "npm", Package: name, Prefix: prefix}
	if strings.Contains(slashes(real, sys.GOOS), "/.nvm/versions/node/") {
		install.Name = "npm under nvm"
	}
	if ch, ok := entry.Channel("npm", sys.GOOS); ok {
		for _, pkg := range ch.Packages {
			if pkg.Name == name {
				install.MovedTo = pkg.MovedTo
			}
		}
	}
	return install
}

// shimPackage is the package an npm shim on Windows starts, from its first lines.
func shimPackage(path string) string {
	file, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer file.Close()
	head := make([]byte, 8<<10)
	n, _ := file.Read(head)
	if match := shimModule.FindSubmatch(head[:n]); match != nil {
		return strings.ReplaceAll(string(match[1]), `\`, "/")
	}
	return ""
}

// skillOf is whether forge is linked into a harness, by the rules forge install follows
// (scripts/forge-install.sh): a link in its skills folder, the claude folder it reads, or a plugin.
func skillOf(entry *Entry, sys System) SkillState {
	switch entry.Skill.How {
	case "reads-claude":
		claude := linkState(filepath.Join(sys.Home, ".claude", "skills"), sys)
		if claude.State == Linked || claude.State == Copied {
			return SkillState{State: ReadsClaude, Path: claude.Path}
		}
		return SkillState{State: NotLinked, Text: "it reads the claude folder", Path: claude.Path}
	case "plugin":
		return pluginState(sys)
	}
	return linkState(filepath.Join(sys.Home, filepath.FromSlash(entry.Skill.Folder)), sys)
}

func linkState(parent string, sys System) SkillState {
	dest := filepath.Join(parent, "forge")
	shown := tilde(dest, sys.Home)
	info, err := os.Lstat(dest)
	if err != nil {
		if _, err := os.Stat(parent); err != nil {
			return SkillState{State: NoFolder, Text: "Link forge makes " + tilde(parent, sys.Home), Path: shown}
		}
		return SkillState{State: NotLinked, Path: shown}
	}
	if sys.ForgeRoot != "" && sameFile(dest, sys.ForgeRoot) {
		if info.Mode()&os.ModeSymlink == 0 && info.IsDir() && isFile(filepath.Join(dest, ".forge-installed")) {
			return SkillState{State: Copied, Text: renewed, Path: shown}
		}
		return SkillState{State: Linked, Path: shown}
	}
	if info.IsDir() && info.Mode()&os.ModeSymlink == 0 {
		if isFile(filepath.Join(dest, ".forge-installed")) {
			return SkillState{State: Copied, Text: renewed, Path: shown}
		}
		if sys.ForgeRoot == "" {
			return SkillState{State: Linked, Path: shown}
		}
		return SkillState{State: InTheWay, Text: "move " + shown + " aside, then Scan", Path: shown}
	}
	target, err := filepath.EvalSymlinks(dest)
	if err != nil {
		return SkillState{State: NotLinked, Text: "its link leads nowhere", Path: shown}
	}
	if sys.ForgeRoot == "" {
		return SkillState{State: Linked, Path: shown}
	}
	return SkillState{State: OtherForge, Text: tilde(target, sys.Home), Path: shown}
}

// pluginState is forge in antigravity: `agy plugin install` copies it into ~/.gemini/config/plugins
// (on Windows, forge install copies it into ~/.gemini/config/skills).
func pluginState(sys System) SkillState {
	plugin := filepath.Join(sys.Home, ".gemini", "config", "plugins", "forge")
	if sys.GOOS == "windows" {
		if copied := filepath.Join(sys.Home, ".gemini", "config", "skills", "forge"); isFile(filepath.Join(copied, ".forge-installed")) {
			return SkillState{State: Copied, Text: renewed, Path: tilde(copied, sys.Home)}
		}
	}
	data, err := os.ReadFile(filepath.Join(plugin, "plugin.json"))
	if err != nil {
		return SkillState{State: NotLinked, Path: tilde(plugin, sys.Home)}
	}
	var manifest struct {
		Version string `json:"version"`
	}
	_ = json.Unmarshal(data, &manifest)
	current := forgeVersion(sys.ForgeRoot)
	if current != "" && manifest.Version != "" && manifest.Version != current {
		return SkillState{State: Stale, Text: "forge " + manifest.Version, Path: tilde(plugin, sys.Home)}
	}
	return SkillState{State: Plugin, Text: renewed, Path: tilde(plugin, sys.Home)}
}

func forgeVersion(root string) string {
	if root == "" {
		return ""
	}
	data, err := os.ReadFile(filepath.Join(root, "VERSION"))
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}

func sameFile(a, b string) bool {
	first, err := os.Stat(a)
	if err != nil {
		return false
	}
	second, err := os.Stat(b)
	return err == nil && os.SameFile(first, second)
}

// tilde writes a path below the home folder as ~/... .
func tilde(path, home string) string {
	if home == "" {
		return path
	}
	if short, ok := underHome(path, home); ok {
		return short
	}
	// A home reached through a link (on macOS, /var is /private/var): a path read through links, such
	// as a link's target, is under the home's own path.
	if real, err := filepath.EvalSymlinks(home); err == nil && real != home {
		if short, ok := underHome(path, real); ok {
			return short
		}
	}
	return path
}

func underHome(path, home string) (string, bool) {
	if path == home {
		return "~", true
	}
	if rel, err := filepath.Rel(home, path); err == nil && !strings.HasPrefix(rel, "..") && !filepath.IsAbs(rel) {
		return "~" + string(filepath.Separator) + rel, true
	}
	return "", false
}

// readRegistry is forge's model registry, by harness: each alias once, in the file's order.
func readRegistry(path string) map[string][]Model {
	out := map[string][]Model{}
	if path == "" {
		return out
	}
	file, err := os.Open(path)
	if err != nil {
		return out
	}
	defer file.Close()
	seen := map[string]bool{}
	lines := bufio.NewScanner(file)
	for lines.Scan() {
		line := lines.Text()
		if strings.HasPrefix(strings.TrimSpace(line), "#") {
			continue
		}
		cells := strings.Split(line, "\t")
		if len(cells) < 3 || cells[0] == "" || !slices.Contains(IDs, cells[1]) || seen[cells[1]+"\t"+cells[0]] {
			continue
		}
		seen[cells[1]+"\t"+cells[0]] = true
		out[cells[1]] = append(out[cells[1]], Model{Alias: strings.TrimSpace(cells[0]), Model: strings.TrimSpace(cells[2])})
	}
	return out
}

var versionWord = regexp.MustCompile(`\bv?(\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.]+)?)\b`)

// parseVersion is the first version in what a version flag printed: "2.1.349 (Claude Code)",
// "codex-cli 0.178.0", "grok 1.0.77".
func parseVersion(out string) string {
	if match := versionWord.FindStringSubmatch(out); match != nil {
		return match[1]
	}
	return ""
}

func firstLine(text string) string {
	text = strings.TrimSpace(text)
	if i := strings.IndexByte(text, '\n'); i >= 0 {
		text = text[:i]
	}
	if len(text) > 200 {
		text = text[:200] + "…"
	}
	return text
}

// runVersion runs `<path> --version`.
func runVersion(ctx context.Context, path string) (string, error) {
	return runShort(ctx, nil, path, "--version")
}

// askNPM asks npm where it puts what it installs for the whole machine, and answers that folder when only an administrator may change
// it. The person's settings of npm can name another one than the folder that npm lies in itself. Where that one is the person's own,
// as with nvm or Homebrew, npm is not asked.
func (sys System) askNPM(ctx context.Context) string {
	npm, here := planner{sys: sys}.manager("npm")
	if !here || sys.mayChange(filepath.Dir(realPath(npm.path))) {
		return ""
	}
	// Without that option npm would now and then look on the network for a newer npm.
	out, _ := runShort(ctx, npm.env, npm.path, "root", "-g", "--no-update-notifier")
	for line := range strings.Lines(out) { // npm's own remarks can stand around it
		if folder := strings.TrimSpace(line); filepath.IsAbs(folder) && !sys.mayChange(folder) {
			return folder
		}
	}
	return ""
}

// mayChange says whether this person may put something else into the folder dir. For one that is not there yet, that is asked of the
// last folder on the way to it that is.
func (sys System) mayChange(dir string) bool {
	if sys.GOOS == "windows" {
		return true // where npm keeps its packages there is the person's own
	}
	for !isDir(dir) && dir != filepath.Dir(dir) {
		dir = filepath.Dir(dir)
	}
	if sys.MayChange != nil {
		return sys.MayChange(dir)
	}
	return mayChange(dir)
}

func isDir(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

// runShort runs a program that only says something, with no input and a time limit, and keeps what it printed.
func runShort(ctx context.Context, env []string, path string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, VersionTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, path, args...)
	cmd.Env = append(os.Environ(), env...)
	var out bytes.Buffer
	cmd.Stdout = &limited{buf: &out, max: 4 << 10}
	cmd.Stderr = cmd.Stdout
	cmd.WaitDelay = time.Second
	err := cmd.Run()
	if ctx.Err() == context.DeadlineExceeded {
		return out.String(), errSlow
	}
	return out.String(), err
}

// errSlow: a version flag that did not answer in VersionTimeout.
var errSlow = errors.New("no answer in time")

// limited keeps the first max bytes written to it.
type limited struct {
	buf *bytes.Buffer
	max int
}

func (l *limited) Write(p []byte) (int, error) {
	if room := l.max - l.buf.Len(); room > 0 {
		if len(p) > room {
			l.buf.Write(p[:room])
		} else {
			l.buf.Write(p)
		}
	}
	return len(p), nil
}

// HostSystem is the System of the machine the app runs on.
func HostSystem(forgeRoot string, doctor func(context.Context) (string, error)) System {
	home, _ := os.UserHomeDir()
	registry := os.Getenv("FORGE_REGISTRY")
	if registry == "" && forgeRoot != "" {
		registry = filepath.Join(forgeRoot, "registry.tsv")
	}
	return System{GOOS: runtime.GOOS, Home: home, Path: os.Getenv("PATH"), Getenv: os.Getenv,
		ForgeRoot: forgeRoot, Registry: registry, Shared: sharedFolders(runtime.GOOS), Doctor: doctor}
}
