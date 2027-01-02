// Package cli is forge-dash's command line: open, status and stop for people (through `forge dash`),
// and serve for the server process the launcher starts.
package cli

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/signal"
	"runtime"
	"strconv"
	"strings"
	"syscall"

	"github.com/Giamme/forge/dash/internal/app"
	"github.com/Giamme/forge/dash/internal/buildinfo"
	"github.com/Giamme/forge/dash/internal/forgefind"
	harnesses "github.com/Giamme/forge/dash/internal/harness"
	"github.com/Giamme/forge/dash/internal/launcher"
	"github.com/Giamme/forge/dash/internal/paths"
	"github.com/Giamme/forge/dash/internal/proc"
	"github.com/Giamme/forge/dash/internal/term"
)

const usage = `usage: forge dash <command> [options]

The dashboard app: forge's runs, terminals and harnesses in one local workbench. It is optional;
forge works the same without it.

commands:
  open [DIR]   start the app, or reuse the running one, print its link and open it in its desktop
               window (else a Chrome window, else a tab); DIR, a run dir, opens that run, and any other
               folder (such as .) opens as a project
  show RUN     show a run, by its run dir, in the app that is open, as it is, or start the app for it: what
               a run with --ui does where the app is installed. It prints the link only where no window opens
  status       whether the app is running: exit 0 when it is, 1 when not
  stop         stop the app and everything it started (exit 0 when nothing was running)
  icon         put Forge among the computer's programs, where it opens by its icon with no terminal:
               Applications on a Mac, the Start menu on Windows, the desktop's list on Linux
  install      download this app from forge's release, checked by its SHA-256 (forge runs it; it asks
               first, --yes does not)
  build        build this app from forge's checkout, after offering what the build needs (Go, Node)
               and, on Linux, what the window needs (GTK 4, WebKitGTK 6.0) (forge runs it; it asks first)
  theme schema       print every value a theme may set: what it is for, its default, its bounds
  theme check FILE…  check theme files as the app's Import does: problems (exit 5) and contrast warnings
  theme add FILE     check a theme file and copy it into the themes folder, where Settings, Themes
                     offers it
  theme dir          print the themes folder
  ext new NAME       write a starter extension in a new folder NAME's id (--in DIR: inside DIR): a
                     manifest, a panel with the runs and the last commits, two actions that read;
                     --template app: an app of its own, with a page, a document in the project, an AI
                     beside it and tools for it
  ext check PATH…    check extensions as the app does: problems (exit 5), and warnings from their
                     pages' code (a method whose permission is not asked for, a permission not used)
                     and their skills (tools and no skill, or one that names a tool or a field which
                     is not there);
                     --live: also load its pages in the running app and report what they met (exit 4
                     when it could not)
  ext dev PATH       load the folder in the running app, reload its panels on every save and print what
                     goes wrong there, until Ctrl C (it still needs its card in the app once)
  ext add PATH       check an extension and copy it into the extensions folder (--replace: over one
                     with the same id); the app shows its card, and it runs once that is accepted
  ext add owner/repo[@ref]
                     the same from a git repository (or an https address), pinned to the commit the
                     ref names now (--path DIR: the extension's folder inside the repository)
  ext add ID         an extension of the index (Giamme/forge-skills, extensions.json), at the commit
                     the index pins; ext index lists them (--refresh: read it again now)
  ext update [ID]    put in the newest commit of the ref an extension was added from (every one with
                     no ID; --ref REF: another ref; --check: only say which have one); one that asks
                     for more than before is off until its card is accepted again
  ext list           the extensions, their state and key (--project DIR: with that project's own);
                     --for-planning: what each is for and when to use it, in a line, those that are not
                     turned on too, for an agent that plans work in this project; --for-tasks: what the
                     agent of a run's task gets of each that is on, where the plan has it use one
  ext enable ID      turn an allowed extension on again; ext disable ID turns it off (ID or key)
  ext rm ID          delete an extension of the extensions folder, its consent, and the skill it brought
                     for your agents, unless you changed that
  ext models         the models that the extensions that are on bring, and what of each is here; you
                     get and delete them in the app
  ext tools          the tools the extensions that are on offer AIs in this project (--project DIR)
  ext call TOOL [FIELD=VALUE…]
                     call a tool through the running app (a VALUE of - is read from the standard
                     input; --fields JSON; --project DIR): a read answers what it printed; a change
                     waits until you confirm its exact line in the app (exit 4 when you decline or it
                     is refused, 1 when its program fails)
  ext dir            print the extensions folder
  ext schema         print the manifest's schema, the places a piece may show, the bridge's methods and
                     the kit's elements and icons as one JSON text (--types: the kit's types instead,
                     for an extension written in TypeScript)
  board new NAME     write a starter design board in a new folder of design/boards (--in DIR: of DIR):
                     board.json, one frame, tokens.css, components.css, comments.json; it uses the
                     project's design system where there is one
  board new --system [NAME]
                     write a starter design system in design/system (--in DIR: in DIR): the tokens and
                     the components that every board of the project may use
  board check PATH…  check design boards as Design shows them: problems (exit 5), such as a page that
                     loads something from the network or links to no frame, and warnings (--strict: exit 5
                     for those too). --full has Design's own check go over the pages as the browser of shot
                     draws them, offline: contrast, sizes, names, tokens, in the light and the dark, each
                     component as its variants (--system-only: held to the design system); exit 4 when there
                     is no browser
  board shot PATH FRAME
                     draw a frame of the board to a PNG at its size, with no network, using the
                     browser the app's window uses (--out FILE, else the board's .shots/FRAME.png;
                     --scale N: pixels per CSS pixel, 1 by default; --scheme light|dark; --mode
                     GROUP=NAME,…: modes of the tokens, else those that board.json says of the frame);
                     exit 4 when there is no browser
  board shot PATH --pdf [FRAME…]
                     print frames of the board, or all, into one PDF, a sheet of its size for each, with
                     their words as words (--out FILE, else the board's .shots; --out - gives the PDF
                     itself; --frames A,B names them as well; --looks JSON shows some in
                     the dark, or with a class or data- attribute at their root)
  board schema       print the schemas of board.json, comments.json and components.json as one JSON text
  mcp                serve the extensions' tools to a harness session over MCP, on the standard input
                     and output (--project DIR, else the folder it starts in; --extension ID and
                     --tools A,B offer only those): claude mcp add forge-dash -- forge dash mcp

options of open:
  --tab         open it in a tab of the default browser, not in a window of its own (also
                FORGE_DASH_BROWSER=tab; FORGE_DASH_BROWSER=chrome skips the desktop window); the Chrome
                window needs Chrome, Edge, Brave or Chromium, or the one FORGE_DASH_CHROME names
  --no-browser  print the link without opening a browser (also FORGE_DASH_BROWSER=off)
  --port N      the preferred port (default FORGE_DASH_PORT or 8766; a taken one falls back to a free one)
  --read-only   an app that shows everything and changes nothing (also FORGE_DASH_READONLY=1)
  --no-extensions
                a window without anything that extensions add, at Extensions, Manage: to turn off one that
                breaks the app (they stay as they are, and other windows keep theirs)
  --force       when the running app must be replaced (another mode, build or forge) and has
                terminals open, or does not answer, end it without asking
  --keep        when it must be replaced and has terminals open, open it as it is: what the icon does
options of stop:
  --force       end the app without asking when it has terminals open or does not answer
options of icon:
  --remove      take it away again
  --once        only when the app never had one: forge dash install does so, and brings none back that
                was taken away
  --json        print where it is as JSON
options of status:
  --json        print the answer as JSON
options of theme check:
  --json        print the results as JSON
options of ext:
  --json        every ext command prints its answer as JSON (dev: one line per save)
options of board:
  --json        every board command prints its answer as JSON

Exit codes: 0 done, 1 not running (status, ext dev), 2 usage, 3 DIR or RUN cannot be opened, 4 the app's state or start
failed, or an ext or board command could not be done, 5 a theme file or an extension has problems (theme check,
theme add, ext check, ext add, ext enable, board check), 6 the app has terminals open, or does not answer, and was left
running (open, stop: answer no, or no terminal to ask on; --force ends it).
`

// serveUsage is serve's own help: the launcher runs it, people run open.
const serveUsage = `usage: forge-dash serve [options]

The app's server, as ` + "`forge dash open`" + ` starts it in the background; run open instead.

options:
  --state DIR      the app's state folder (default: the user's state folder)
  --port N         the preferred port (a taken one falls back to a free one)
  --forge DIR      forge's checkout (default: found as forge dash's other commands find it)
  --dev URL        serve the page from a Vite dev server at URL (development)
  --read-only      show everything and change nothing
  --log-requests   log every request
`

// wantsHelp says whether a command's arguments ask for its help (before a bare --).
func wantsHelp(args []string) bool {
	for _, arg := range args {
		if arg == "--" {
			return false
		}
		if arg == "-h" || arg == "--help" {
			return true
		}
	}
	return false
}

// Main runs the command line and returns the exit code.
func Main(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprint(stderr, usage)
		return launcher.ExitUsage
	}
	if len(args) > 1 && wantsHelp(args[1:]) {
		if args[0] == "serve" {
			fmt.Fprint(stdout, serveUsage)
		} else {
			fmt.Fprint(stdout, usage)
		}
		return launcher.ExitOK
	}
	switch args[0] {
	case "-h", "--help", "help":
		fmt.Fprint(stdout, usage)
		return launcher.ExitOK
	case "--version", "version":
		fmt.Fprintln(stdout, buildinfo.Describe())
		return launcher.ExitOK
	case "open":
		return open(args[1:], stdout, stderr)
	case "show":
		return show(args[1:], stdout, stderr)
	case "status":
		return status(args[1:], stdout, stderr)
	case "stop":
		return stop(args[1:], stdout, stderr)
	case "icon":
		return icon(args[1:], stdout, stderr)
	case "serve":
		return serve(args[1:], stdout, stderr)
	case "theme":
		return theme(args[1:], stdout, stderr)
	case "ext":
		return ext(context.Background(), args[1:], stdout, stderr)
	case "board":
		return board(context.Background(), args[1:], stdout, stderr)
	case "mcp":
		return mcpMain(args[1:], stdout, stderr)
	}
	fmt.Fprintf(stderr, "forge dash: unknown command: %s\n\n%s", args[0], usage)
	return launcher.ExitUsage
}

func usageError(stderr io.Writer, format string, args ...any) int {
	fmt.Fprintf(stderr, "forge dash: "+format+"\n", args...)
	fmt.Fprintln(stderr, "Run `forge dash --help` for the options.")
	return launcher.ExitUsage
}

// options turns args into flags and positional arguments; flags may come anywhere. takesValue names
// the flags that take a value (as --port N or --port=N).
func options(args []string, takesValue map[string]bool, booleans map[string]bool) (map[string]string, []string, error) {
	flags := map[string]string{}
	var positional []string
	for i := 0; i < len(args); i++ {
		arg := args[i]
		if arg == "--" {
			positional = append(positional, args[i+1:]...)
			break
		}
		if !strings.HasPrefix(arg, "-") || arg == "-" {
			positional = append(positional, arg)
			continue
		}
		name, value, hasValue := strings.Cut(strings.TrimLeft(arg, "-"), "=")
		switch {
		case takesValue[name]:
			if !hasValue {
				if i+1 >= len(args) {
					return nil, nil, fmt.Errorf("--%s needs a value", name)
				}
				i++
				value = args[i]
			}
			flags[name] = value
		case booleans[name]:
			if hasValue {
				return nil, nil, fmt.Errorf("--%s takes no value", name)
			}
			flags[name] = "true"
		default:
			return nil, nil, fmt.Errorf("unknown option: %s", arg)
		}
	}
	return flags, positional, nil
}

func envOn(name string) bool {
	switch strings.ToLower(strings.TrimSpace(os.Getenv(name))) {
	case "1", "true", "yes", "on":
		return true
	}
	return false
}

func port(flags map[string]string) (int, error) {
	raw, ok := flags["port"]
	if !ok {
		raw = strings.TrimSpace(os.Getenv("FORGE_DASH_PORT"))
		if raw == "" {
			return launcher.DefaultPort, nil
		}
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value < 0 || value > 65535 {
		return 0, fmt.Errorf("port %q is out of range (0-65535)", raw)
	}
	return value, nil
}

func base(stdout, stderr io.Writer) (launcher.Options, error) {
	state, err := paths.StateDir()
	if err != nil {
		return launcher.Options{}, err
	}
	self, err := os.Executable()
	if err != nil {
		return launcher.Options{}, err
	}
	return launcher.Options{
		StateDir: state, Self: self, Build: buildinfo.BuildID(), Version: buildinfo.Version(),
		Forge: forgeHint(), Sandbox: proc.AgentSandbox(), Stdout: stdout, Stderr: stderr,
	}, nil
}

// forgeHint is the forge checkout that ran `forge dash` (the forge script passes it), made absolute.
func forgeHint() string {
	hint := strings.TrimSpace(os.Getenv("FORGE_DASH_FORGE"))
	if hint == "" {
		return ""
	}
	if !forgefind.IsRoot(hint) {
		return ""
	}
	return hint
}

func open(args []string, stdout, stderr io.Writer) int {
	flags, positional, err := options(args, map[string]bool{"port": true}, map[string]bool{"no-browser": true, "tab": true, "read-only": true, "no-extensions": true, "force": true, "keep": true})
	if err != nil {
		return usageError(stderr, "%v", err)
	}
	if flags["force"] == "true" && flags["keep"] == "true" {
		return usageError(stderr, "--force ends what is open in the app, and --keep keeps it")
	}
	if len(positional) > 1 {
		return usageError(stderr, "open takes one folder at most")
	}
	o, err := base(stdout, stderr)
	if err != nil {
		fmt.Fprintf(stderr, "forge dash: error: %v\n", err)
		return launcher.ExitState
	}
	if o.Port, err = port(flags); err != nil {
		return usageError(stderr, "%v", err)
	}
	o.ReadOnly = flags["read-only"] == "true" || envOn("FORGE_DASH_READONLY")
	o.NoExt = flags["no-extensions"] == "true"
	o.Force = flags["force"] == "true"
	o.Keep = flags["keep"] == "true"
	o.Ask = asker(os.Stdin, stderr)
	o.Browser = launcher.BrowserWanted(flags["no-browser"] == "true")
	o.Tab = launcher.TabWanted(flags["tab"] == "true")
	if len(positional) == 1 {
		o.Dir = positional[0]
		if python, err := forgefind.FindPython(runtime.GOOS); err == nil {
			o.Python = python.Command
		}
	}
	return launcher.Open(o)
}

func show(args []string, stdout, stderr io.Writer) int {
	_, positional, err := options(args, nil, nil)
	if err != nil {
		return usageError(stderr, "%v", err)
	}
	if len(positional) != 1 {
		return usageError(stderr, "show takes the run dir of one run")
	}
	o, err := base(stdout, stderr)
	if err != nil {
		fmt.Fprintf(stderr, "forge dash: error: %v\n", err)
		return launcher.ExitState
	}
	if o.Port, err = port(nil); err != nil {
		return usageError(stderr, "%v", err)
	}
	o.Dir = positional[0]
	if python, err := forgefind.FindPython(runtime.GOOS); err == nil {
		o.Python = python.Command
	}
	o.ReadOnly = envOn("FORGE_DASH_READONLY")
	o.Browser = launcher.BrowserWanted(false)
	o.Tab = launcher.TabWanted(false)
	o.Inside = os.Getenv("TERM_PROGRAM") == "forge-dash" // what the app's terminals call themselves (internal/term)
	return launcher.Show(o)
}

func status(args []string, stdout, stderr io.Writer) int {
	flags, positional, err := options(args, nil, map[string]bool{"json": true})
	if err != nil {
		return usageError(stderr, "%v", err)
	}
	if len(positional) > 0 {
		return usageError(stderr, "status takes no arguments")
	}
	o, err := base(stdout, stderr)
	if err != nil {
		fmt.Fprintf(stderr, "forge dash: error: %v\n", err)
		return launcher.ExitState
	}
	o.JSON = flags["json"] == "true"
	return launcher.Status(o)
}

func stop(args []string, stdout, stderr io.Writer) int {
	flags, positional, err := options(args, nil, map[string]bool{"force": true})
	if err != nil {
		return usageError(stderr, "%v", err)
	}
	if len(positional) > 0 {
		return usageError(stderr, "stop takes no arguments")
	}
	o, err := base(stdout, stderr)
	if err != nil {
		fmt.Fprintf(stderr, "forge dash: error: %v\n", err)
		return launcher.ExitState
	}
	o.Force = flags["force"] == "true"
	o.Ask = asker(os.Stdin, stderr)
	return launcher.Stop(o)
}

// icon puts the app among the computer's programs. What it starts the app with later is what `open` would start it with now.
func icon(args []string, stdout, stderr io.Writer) int {
	flags, positional, err := options(args, nil, map[string]bool{"remove": true, "once": true, "json": true})
	if err != nil {
		return usageError(stderr, "%v", err)
	}
	if len(positional) > 0 {
		return usageError(stderr, "icon takes no arguments")
	}
	if flags["remove"] == "true" && flags["once"] == "true" {
		return usageError(stderr, "--once adds the icon, and --remove takes it away")
	}
	o, err := base(stdout, stderr)
	if err != nil {
		fmt.Fprintf(stderr, "forge dash: error: %v\n", err)
		return launcher.ExitState
	}
	o.ReadOnly = envOn("FORGE_DASH_READONLY")
	o.Remove, o.Once, o.JSON = flags["remove"] == "true", flags["once"] == "true", flags["json"] == "true"
	return launcher.PutIcon(o)
}

// asker puts a yes/no question on stderr and reads the answer from in, when in is a terminal; nil when
// it is not (a script, a pipe): nobody is there to answer, and the launcher says what to run instead.
func asker(in *os.File, stderr io.Writer) func(string) bool {
	if !isTerminal(in) {
		return nil
	}
	return func(question string) bool {
		fmt.Fprintf(stderr, "%s [y/N] ", question)
		line, _ := bufio.NewReader(in).ReadString('\n')
		switch strings.ToLower(strings.TrimSpace(line)) {
		case "y", "yes":
			return true
		}
		return false
	}
}

// leaveSession takes out of the environment what says that an agent's session, or a terminal of another app, started this one:
// a run that is planned in the app, or in a terminal of it, would be taken for that session's own.
func leaveSession() {
	for _, name := range append([]string{term.IDVariable}, harnesses.ShellVariables...) {
		_ = os.Unsetenv(name)
	}
}

// serve is the server process. The launcher starts it detached with the launch's token in
// FORGE_DASH_TOKEN; run by hand (development), it makes a token and prints the link.
func serve(args []string, stdout, stderr io.Writer) int {
	flags, positional, err := options(args,
		map[string]bool{"state": true, "port": true, "forge": true, "dev": true},
		map[string]bool{"read-only": true, "log-requests": true})
	if err != nil {
		return usageError(stderr, "%v", err)
	}
	if len(positional) > 0 {
		return usageError(stderr, "serve takes no arguments")
	}
	cfg := app.Config{
		StateDir:    flags["state"],
		Forge:       flags["forge"],
		ReadOnly:    flags["read-only"] == "true",
		LogRequests: flags["log-requests"] == "true",
		Stdout:      stdout,
		Stderr:      stderr,
	}
	if cfg.Port, err = port(flags); err != nil {
		return usageError(stderr, "%v", err)
	}
	if cfg.Forge == "" {
		cfg.Forge = forgeHint()
	}
	if raw := flags["dev"]; raw != "" {
		dev, err := url.Parse(raw)
		if err != nil || dev.Scheme != "http" || dev.Host == "" {
			return usageError(stderr, "--dev needs the dev server's http:// address, e.g. http://127.0.0.1:5173")
		}
		cfg.Dev = dev
	}
	cfg.Token = os.Getenv("FORGE_DASH_TOKEN")
	_ = os.Unsetenv("FORGE_DASH_TOKEN") // nothing the app starts may inherit it
	leaveSession()
	if cfg.Token == "" {
		if cfg.Token, err = launcher.NewToken(); err != nil {
			fmt.Fprintf(stderr, "forge dash: error: %v\n", err)
			return launcher.ExitState
		}
		cfg.PrintLink = true
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	if err := app.Run(ctx, cfg); err != nil {
		fmt.Fprintf(stderr, "forge dash: error: %v\n", err)
		return launcher.ExitState
	}
	return launcher.ExitOK
}
