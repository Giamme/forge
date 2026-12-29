package harness

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/forgefind"
)

// The time limits of harness commands: a package manager downloads, and may build.
const (
	UpdateTimeout  = 20 * time.Minute
	InstallTimeout = 20 * time.Minute
	LinkTimeout    = 5 * time.Minute
)

// Manual is a harness command the app shows to copy and does not run, and why.
type Manual struct {
	Copy string `json:"copy,omitempty"` // the line to run in a terminal, when there is one
	Runs bool   `json:"runs,omitempty"` // it runs here as it is, so the page can open a terminal with it
	Note string `json:"note"`
}

// Action is what a key of the Harnesses panel does: the lines it runs, or a line to copy.
type Action struct {
	Channel string   `json:"channel,omitempty"` // install: the channel
	Name    string   `json:"name,omitempty"`    // install: the channel's name
	Lines   []string `json:"lines,omitempty"`   // what it runs, step by step (forge's steps as "forge ...")
	Manual  *Manual  `json:"manual,omitempty"`  // nothing to run: what to do instead
	Source  string   `json:"source,omitempty"`  // where the command was read
}

// planner builds harness commands from what discovery found and the catalogue.
type planner struct {
	sys   System
	cat   *Catalogue
	forge bool // forge was found: its steps (forge doctor, forge install) can run
	// npmFolder is where npm puts what it installs, when only an administrator may change it (Scan.NPM).
	npmFolder string
}

// update is the plan that updates a found harness through the channel it was installed with, then
// starts it once (`--version`: if it does not start, the update failed) and runs forge doctor.
func (p planner) update(f Found) (command.Plan, *Manual, error) {
	entry, _ := p.cat.Entry(f.ID)
	if f.State == Missing {
		return command.Plan{}, nil, &command.Invalid{Detail: f.ID + " is not installed: install it first"}
	}
	steps, manual, err := p.updateSteps(entry, f)
	if err != nil || manual != nil {
		return command.Plan{}, manual, err
	}
	steps = append(steps, command.Step{Argv: []string{f.Path, "--version"}, Line: p.shown(f) + " --version"})
	if p.forge {
		steps = append(steps, command.Step{Argv: []string{"doctor"}, Forge: true, Check: true})
	}
	return command.Plan{Steps: steps, Lock: "harness:" + f.ID, WaitIdle: true, Timeout: UpdateTimeout}, nil, nil
}

func (p planner) updateSteps(entry *Entry, f Found) ([]command.Step, *Manual, error) {
	switch f.Channel.ID {
	case "npm":
		npm := p.npm(f.Channel.Prefix)
		steps := []command.Step{npm.step("install", "-g", f.Channel.Package+"@latest")}
		if f.Channel.MovedTo != "" {
			// The harness's own instructions: remove the old package, then install the one that replaced it.
			steps = []command.Step{npm.step("uninstall", "-g", f.Channel.Package), npm.step("install", "-g", f.Channel.MovedTo+"@latest")}
		}
		if manual := p.byAdmin(f.Channel.npmFolder(), f.Channel.Package, steps); manual != nil {
			return nil, manual, nil
		}
		return steps, nil, nil
	case "brew":
		args := []string{"upgrade"}
		if f.Channel.Brew.Kind == "cask" {
			args = append(args, "--cask")
		}
		return []command.Step{p.brew(f.Channel.Prefix).step(append(args, f.Channel.Brew.Name)...)}, nil, nil
	case "other":
		what := "It was installed with " + f.Channel.Name + ": update it the same way."
		if f.Channel.Name == "another way" {
			what = "The app cannot tell how it was installed (" + tilde(f.Real, p.sys.Home) + "): update it the way you installed it."
		}
		return nil, &Manual{Note: what}, nil
	}
	ch, ok := entry.Channel(f.Channel.ID, p.sys.GOOS)
	if !ok {
		return nil, &Manual{Note: "Its channel is not known on this system: update it the way you installed it."}, nil
	}
	update := ch.Update
	switch {
	case update.ByHand != "":
		manual := &Manual{Note: update.ByHand}
		if ch.Install != nil {
			manual.Copy, manual.Runs = installLine(*ch.Install), ch.Install.Sh != "" && p.sys.GOOS != "windows"
		}
		return nil, manual, nil
	case len(update.Self) > 0:
		return []command.Step{{Argv: append([]string{f.Path}, update.Self...), Line: p.shown(f) + " " + strings.Join(update.Self, " ")}}, nil, nil
	}
	step, manual := p.commandStep(*update)
	if manual != nil {
		return nil, manual, nil
	}
	return []command.Step{step}, nil, nil
}

// install is the plan that installs a harness through one of its channels on this system.
func (p planner) install(entry *Entry, channelID string) (command.Plan, *Manual, error) {
	ch, ok := entry.Channel(channelID, p.sys.GOOS)
	if !ok {
		return command.Plan{}, nil, &command.Invalid{Detail: fmt.Sprintf("%s has no channel %q on this system", entry.ID, channelID)}
	}
	var step command.Step
	switch ch.ID {
	case "npm":
		npm, here := p.manager("npm")
		step = npm.step("install", "-g", ch.Packages[0].Name)
		if !here {
			return command.Plan{}, &Manual{Copy: step.Line, Note: "npm is not on this machine. It comes with Node.js: install that, then scan again."}, nil
		}
		if manual := p.byAdmin(p.npmFolder, ch.Packages[0].Name, []command.Step{step}); manual != nil {
			return command.Plan{}, manual, nil
		}
	case "brew":
		args := []string{"install"}
		if ch.Brew.Kind == "cask" {
			args = append(args, "--cask")
		}
		brew, here := p.manager("brew")
		step = brew.step(append(args, ch.Brew.Name)...)
		if !here {
			return command.Plan{}, &Manual{Copy: step.Line, Note: "Homebrew is not on this machine: install it first, then scan again."}, nil
		}
	default:
		var manual *Manual
		if step, manual = p.commandStep(*ch.Install); manual != nil {
			return command.Plan{}, manual, nil
		}
	}
	return command.Plan{Steps: []command.Step{step}, Lock: "harness:" + entry.ID, Timeout: InstallTimeout}, nil, nil
}

// linkLock keeps apart the commands that link forge into the harnesses.
const linkLock = "forge-install"

// link is forge install: it links forge into every harness it finds (scripts/forge-install.sh).
func (p planner) link() (command.Plan, *Manual, error) {
	if !p.forge {
		return command.Plan{}, nil, &command.Unavailable{Detail: "forge was not found, so it cannot be linked"}
	}
	return command.Plan{Steps: []command.Step{{Argv: []string{"install"}, Forge: true}}, Lock: linkLock, Timeout: LinkTimeout}, nil, nil
}

// commandStep is a catalogue command as a step: run as it is, through sh -c, or shown to copy.
func (p planner) commandStep(c Command) (command.Step, *Manual) {
	switch {
	case len(c.Argv) > 0:
		argv := append([]string{}, c.Argv...)
		if path := lookPath(argv[0], p.sys); path != "" {
			argv[0] = path
		}
		return command.Step{Argv: argv, Line: command.Line(c.Argv)}, nil
	case c.Sh != "":
		if p.sys.GOOS == "windows" {
			return command.Step{}, &Manual{Copy: c.Sh, Note: "Run it in a POSIX shell."}
		}
		return command.Step{Argv: []string{"/bin/sh", "-c", c.Sh}, Line: c.Sh}, nil
	case c.Copy != "":
		return command.Step{}, &Manual{Copy: c.Copy, Note: "Run it in a terminal: it leaves files in the folder it runs in."}
	}
	return command.Step{}, &Manual{Note: c.ByHand}
}

// installLine is a catalogue install command as one line.
func installLine(c Command) string {
	switch {
	case len(c.Argv) > 0:
		return command.Line(c.Argv)
	case c.Sh != "":
		return c.Sh
	}
	return c.Copy
}

// shown is how a harness's binary reads in a line: its name when that name finds it on PATH.
func (p planner) shown(f Found) string {
	if found := lookPath(f.Binary, p.sys); found != "" && sameFile(found, f.Path) {
		return f.Binary
	}
	return command.Quote(f.Path)
}

// tool is a package manager as a step's program.
type tool struct {
	path  string
	shown string
	env   []string
	after []string // options after the arguments
}

func (t tool) step(args ...string) command.Step {
	args = append(append([]string{}, args...), t.after...)
	return command.Step{Argv: append([]string{t.path}, args...), Line: command.Line(append([]string{t.shown}, args...)), Env: t.env}
}

// manager is the package manager a harness is installed with: the one on PATH, else one in the folders that programs are
// put in (an app started from the desktop has a shorter PATH than a terminal), with its folder first on PATH, so that
// npm finds its node. here is false when this machine has none.
func (p planner) manager(name string) (t tool, here bool) {
	if path := lookPath(name, p.sys); path != "" {
		return tool{path: path, shown: name}, true
	}
	for _, dir := range knownFolders(p.sys) {
		if path := lookIn(dir.path, name, p.sys); path != "" {
			return tool{path: path, shown: path, env: []string{"PATH=" + dir.path + string(os.PathListSeparator) + p.sys.Path}}, true
		}
	}
	return tool{path: name, shown: name}, false
}

// npm is the npm of a global prefix: the one beside the node that installed the package, with that
// node first on PATH, so an update lands where the package is ("same npm and node"). A prefix with no
// npm of its own (npm's prefix setting, or --prefix when it was installed) gets npm on PATH told that
// prefix, so the update lands there too and not in npm's default one. With no prefix, npm on PATH.
func (p planner) npm(prefix string) tool {
	onPath := lookPath("npm", p.sys)
	if onPath == "" {
		onPath = "npm"
	}
	if p.sys.GOOS == "windows" {
		t := tool{path: onPath, shown: "npm"}
		if prefix != "" {
			// npm's Windows shims sit in the prefix itself; --prefix keeps the update there.
			t.after = []string{"--prefix", prefix}
		}
		return t
	}
	if prefix == "" {
		return tool{path: onPath, shown: "npm"}
	}
	own := filepath.Join(prefix, "bin", "npm")
	if !isFile(own) {
		return tool{path: onPath, shown: "npm", after: []string{"--prefix", prefix}}
	}
	t := tool{path: own, shown: "npm", env: []string{"PATH=" + filepath.Join(prefix, "bin") + string(os.PathListSeparator) + p.sys.Path}}
	if onPath == "npm" || !sameFile(onPath, own) {
		t.shown = own
	}
	return t
}

// npmFolder is where npm keeps the packages of the prefix that a program was installed in.
func (i Install) npmFolder() string {
	if i.Prefix == "" {
		return ""
	}
	return filepath.Join(i.Prefix, "lib", "node_modules")
}

// byAdmin is what to do instead of steps where npm keeps the package name in a folder that only an administrator may change, as Node's
// own installer for a Mac has it, and the Node of many a Linux. npm would fail there, and the app asks nobody for a password.
func (p planner) byAdmin(folder, name string, steps []command.Step) *Manual {
	if folder == "" || p.sys.mayChange(filepath.Dir(filepath.Join(folder, filepath.FromSlash(name)))) {
		return nil
	}
	if !slices.ContainsFunc(steps, func(step command.Step) bool { return !step.Forge }) {
		return nil // what forge does is in the person's own folders
	}
	return &Manual{Copy: p.oneLine(steps, true), Runs: true, Note: "npm keeps its packages in " + folder +
		", which only an administrator may change. Run this in a terminal, which asks for your password."}
}

// oneLine is some steps of npm and of forge as a person runs them in a terminal, npm's with sudo or without. There forge install
// asks what a first run needs, but not in an update: it is told so as forge update tells it.
func (p planner) oneLine(steps []command.Step, sudo bool) string {
	lines := p.lines(command.Plan{Steps: steps})
	if p.sys.GOOS != "windows" { // where forge has another name, and a variable is set in another way
		for i, step := range steps {
			if !step.Forge {
				lines[i] = p.npmLine(step, sudo)
				continue
			}
			lines[i] = command.Line(append([]string{p.forgeName()}, step.Argv...))
			if len(step.Argv) == 1 && step.Argv[0] == "install" {
				lines[i] = "FORGE_SETUP=off " + lines[i]
			}
		}
	}
	return strings.Join(lines, " && ")
}

// npmLine is an npm step in a terminal. npm runs on the first node of PATH and installs where that one is, so the line says a PATH
// that the step has for itself, but where the terminal's leads to the same two. sudo has one of its own on a Linux. On a Mac it
// keeps the person's home, where npm would leave files that are the administrator's: -H gives it the administrator's.
func (p planner) npmLine(step command.Step, sudo bool) string {
	line := command.Line(append([]string{"npm"}, step.Argv[1:]...))
	dir, path := filepath.Dir(step.Argv[0]), "$PATH"
	there := func(name string) bool { return filepath.Dir(lookPath(name, p.sys)) == dir }
	if len(step.Env) > 0 && !(there("npm") && there("node")) {
		path = inQuotes.Replace(dir) + ":$PATH"
	}
	switch {
	case path == "$PATH" && !sudo:
		return line
	case !sudo:
		return `PATH="` + path + `" ` + line
	case path == "$PATH" && (p.sys.GOOS == "darwin" || dir == "/usr/bin"):
		return "sudo -H " + line
	}
	return `sudo -H env "PATH=` + path + `" ` + line
}

// inQuotes has a text stay as it is between a shell's double quotes.
var inQuotes = strings.NewReplacer(`\`, `\\`, `"`, `\"`, `$`, `\$`, "`", "\\`")

// forgeName is this forge in a terminal: its name where PATH leads to it, else its path, npm's link to it before its own.
func (p planner) forgeName() string {
	root := p.sys.ForgeRoot
	leads := func(path string) bool { return sameFile(forgefind.OnPath(path, p.sys.GOOS), root) }
	if root == "" || leads(p.sys.Path) {
		return "forge"
	}
	if bin := filepath.Join(forgeChannel(root, p.sys).Prefix, "bin"); leads(bin) {
		return filepath.Join(bin, "forge")
	}
	return filepath.Join(root, "forge")
}

// brew is the Homebrew of a prefix (/opt/homebrew, /usr/local, Linuxbrew's), else brew on PATH.
func (p planner) brew(prefix string) tool {
	onPath := lookPath("brew", p.sys)
	if prefix != "" {
		own := filepath.Join(prefix, "bin", "brew")
		if isFile(own) {
			t := tool{path: own, shown: "brew"}
			if onPath == "" || !sameFile(onPath, own) {
				t.shown = own
			}
			return t
		}
	}
	if onPath == "" {
		onPath = "brew"
	}
	return tool{path: onPath, shown: "brew"}
}

// actions are what the panel's keys do for a harness: its update, or its installs when it is missing.
func (p planner) actions(f Found) (update *Action, installs []Action) {
	entry, _ := p.cat.Entry(f.ID)
	if f.State != Missing {
		plan, manual, err := p.update(f)
		update = &Action{Manual: manual}
		if err != nil {
			update.Manual = &Manual{Note: err.Error()}
		}
		update.Lines = p.lines(plan)
		if f.Channel.ID != "other" {
			if ch, ok := entry.Channel(f.Channel.ID, p.sys.GOOS); ok {
				update.Source = ch.Source
			}
		}
		return update, nil
	}
	for _, ch := range entry.ChannelsFor(p.sys.GOOS) {
		plan, manual, err := p.install(entry, ch.ID)
		action := Action{Channel: ch.ID, Name: ch.Name, Manual: manual, Lines: p.lines(plan), Source: ch.Source}
		if err != nil {
			action.Manual = &Manual{Note: err.Error()}
		}
		installs = append(installs, action)
	}
	return nil, installs
}

// lines are a plan's steps as the dialog will show them, forge's as "forge ...".
func (p planner) lines(plan command.Plan) []string {
	var lines []string
	for _, s := range plan.Steps {
		line := s.Line
		if s.Forge && line == "" {
			line = command.Line(append([]string{"forge"}, s.Argv...))
		}
		lines = append(lines, line)
	}
	return lines
}
