package harness

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"
)

// TestDiscoveryTellsHowEachHarnessWasInstalled lays out a machine as each harness's own installer
// leaves it, and runs each one's version flag for real.
func TestDiscoveryTellsHowEachHarnessWasInstalled(t *testing.T) {
	unixOnly(t)
	cat := catalogue(t)
	home, brew := t.TempDir(), t.TempDir()

	// codex: npm, under nvm. npm links the package's script into the node's bin folder.
	node := filepath.Join(home, ".nvm", "versions", "node", "v22.11.0")
	codex := program(t, filepath.Join(node, "lib", "node_modules", "@openai", "codex", "bin", "codex.js"), "codex-cli 0.178.0")
	link(t, filepath.Join("..", "lib", "node_modules", "@openai", "codex", "bin", "codex.js"), filepath.Join(node, "bin", "codex"))
	// claude: its native installer, which keeps versions and links the newest into ~/.local/bin.
	claude := program(t, filepath.Join(home, ".local", "share", "claude", "versions", "2.1.349"), "2.1.349 (Claude Code)")
	link(t, claude, filepath.Join(home, ".local", "bin", "claude"))
	// openclaude: npm, the old package, which moved.
	global := filepath.Join(home, ".npm-global")
	openclaude := program(t, filepath.Join(global, "lib", "node_modules", "@gitlawb", "openclaude", "dist", "cli.mjs"), "0.30.1")
	link(t, filepath.Join("..", "lib", "node_modules", "@gitlawb", "openclaude", "dist", "cli.mjs"), filepath.Join(global, "bin", "openclaude"))
	// opencode: a Homebrew formula from a tap, which Homebrew's receipt names.
	keg := filepath.Join(brew, "Cellar", "opencode-v2", "2.5.1")
	opencode := program(t, filepath.Join(keg, "bin", "opencode"), "2.5.1")
	file(t, filepath.Join(keg, "INSTALL_RECEIPT.json"), `{"source":{"tap":"anomalyco/tap","spec":"stable"}}`)
	link(t, filepath.Join("..", "Cellar", "opencode-v2", "2.5.1", "bin", "opencode"), filepath.Join(brew, "bin", "opencode"))
	// antigravity: not installed. grok: its installer's folder, which is not on PATH.
	grok := program(t, filepath.Join(home, ".grok", "bin", "grok"), "grok 1.0.77")
	// pi and kimi: the same. pi's installer leaves a launcher there, and may link it into a folder on PATH.
	pi := program(t, filepath.Join(home, ".pi", "agent", "bin", "pi"), "1.12.0")
	link(t, pi, filepath.Join(home, ".local", "bin", "pi"))
	kimi := program(t, filepath.Join(home, ".kimi-code", "bin", "kimi"), "2.12.0")
	// copilot: its installer puts the program itself beside the others. qwen's and uv, for vibe, link to theirs.
	copilot := program(t, filepath.Join(home, ".local", "bin", "copilot"), "GitHub Copilot CLI 1.0.129.")
	qwen := program(t, filepath.Join(home, ".local", "lib", "qwen-code", "bin", "qwen"), "0.35.1")
	link(t, qwen, filepath.Join(home, ".local", "bin", "qwen"))
	vibe := program(t, filepath.Join(home, ".local", "share", "uv", "tools", "mistral-vibe", "bin", "vibe"), "vibe 3.2.10")
	link(t, vibe, filepath.Join(home, ".local", "bin", "vibe"))

	sys := System{GOOS: runtime.GOOS, Home: home,
		Path: pathList(filepath.Join(node, "bin"), filepath.Join(home, ".local", "bin"), filepath.Join(global, "bin"), filepath.Join(brew, "bin"))}
	scan := Discover(context.Background(), sys, cat)

	if scan.Doctor != "forge was not found, so the app looked for itself" {
		t.Errorf("scan.Doctor = %q", scan.Doctor)
	}
	want := map[string]struct {
		state, path, real, version string
		channel                    Install
	}{
		"codex": {Ready, filepath.Join(node, "bin", "codex"), codex, "0.178.0",
			Install{ID: "npm", Name: "npm under nvm", Package: "@openai/codex", Prefix: resolved(t, node)}},
		"claude": {Ready, filepath.Join(home, ".local", "bin", "claude"), claude, "2.1.349",
			Install{ID: "installer", Name: channelName(t, cat, "claude", "installer", runtime.GOOS)}},
		"openclaude": {Ready, filepath.Join(global, "bin", "openclaude"), openclaude, "0.30.1",
			Install{ID: "npm", Name: "npm", Package: "@gitlawb/openclaude", MovedTo: "@twigpine/openclaude", Prefix: resolved(t, global)}},
		"opencode": {Ready, filepath.Join(brew, "bin", "opencode"), opencode, "2.5.1",
			Install{ID: "brew", Name: "Homebrew formula anomalyco/tap/opencode-v2", Prefix: resolved(t, brew),
				Brew: &Brew{Kind: "formula", Name: "anomalyco/tap/opencode-v2"}}},
		"antigravity": {state: Missing},
		"grok": {OffPath, grok, grok, "1.0.77",
			Install{ID: "installer", Name: channelName(t, cat, "grok", "installer", runtime.GOOS)}},
		"pi": {Ready, filepath.Join(home, ".local", "bin", "pi"), pi, "1.12.0",
			Install{ID: "installer", Name: channelName(t, cat, "pi", "installer", runtime.GOOS)}},
		"kimi": {OffPath, kimi, kimi, "2.12.0",
			Install{ID: "installer", Name: channelName(t, cat, "kimi", "installer", runtime.GOOS)}},
		"copilot": {Ready, copilot, copilot, "1.0.129",
			Install{ID: "installer", Name: channelName(t, cat, "copilot", "installer", runtime.GOOS)}},
		"qwen": {Ready, filepath.Join(home, ".local", "bin", "qwen"), qwen, "0.35.1",
			Install{ID: "installer", Name: channelName(t, cat, "qwen", "installer", runtime.GOOS)}},
		"vibe": {Ready, filepath.Join(home, ".local", "bin", "vibe"), vibe, "3.2.10",
			Install{ID: "installer", Name: channelName(t, cat, "vibe", "installer", runtime.GOOS)}},
	}
	for _, f := range scan.Harnesses {
		w := want[f.ID]
		if f.State != w.state || f.Path != w.path || f.Version != w.version || f.Broken != "" {
			t.Errorf("%s: state %q path %q version %q broken %q, want %q %q %q", f.ID, f.State, f.Path, f.Version, f.Broken, w.state, w.path, w.version)
		}
		if w.real != "" && f.Real != resolved(t, w.real) {
			t.Errorf("%s: real %q, want %q", f.ID, f.Real, resolved(t, w.real))
		}
		if !reflect.DeepEqual(f.Channel, w.channel) {
			t.Errorf("%s: channel %+v, want %+v", f.ID, f.Channel, w.channel)
		}
	}
	for _, dir := range []string{".local/bin", ".grok/bin", ".npm-global/bin", ".nvm/versions/node/v22.11.0/bin"} {
		if shown := "~" + string(filepath.Separator) + filepath.FromSlash(dir); !slices.Contains(scan.Looked, shown) {
			t.Errorf("Looked %v does not name %s", scan.Looked, shown)
		}
	}
	if scan.At == 0 {
		t.Error("the scan has no time")
	}
}

// TestDiscoveryKnowsTheOtherWaysAHarnessIsInstalled: one harness per layout, its channel read from
// where it lives.
func TestDiscoveryKnowsTheOtherWaysAHarnessIsInstalled(t *testing.T) {
	unixOnly(t)
	cat := catalogue(t)
	cases := []struct {
		name, id string
		lay      func(t *testing.T, home, prefix string) string // returns the folder to put on PATH
		want     func(t *testing.T, home, prefix string) Install
	}{
		{"codex's standalone installer", "codex",
			func(t *testing.T, home, _ string) string {
				bin := program(t, filepath.Join(home, ".codex", "packages", "standalone", "releases", "0.178.0", "codex"), "codex-cli 0.178.0")
				link(t, bin, filepath.Join(home, ".local", "bin", "codex"))
				return filepath.Join(home, ".local", "bin")
			},
			func(t *testing.T, _, _ string) Install {
				return Install{ID: "installer", Name: channelName(t, cat, "codex", "installer", runtime.GOOS)}
			}},
		{"a Homebrew cask", "codex",
			func(t *testing.T, _, prefix string) string {
				program(t, filepath.Join(prefix, "Caskroom", "codex", "0.178.0", "codex"), "codex-cli 0.178.0")
				link(t, filepath.Join("..", "Caskroom", "codex", "0.178.0", "codex"), filepath.Join(prefix, "bin", "codex"))
				return filepath.Join(prefix, "bin")
			},
			func(t *testing.T, _, prefix string) Install {
				return Install{ID: "brew", Name: "Homebrew cask codex", Prefix: resolved(t, prefix), Brew: &Brew{Kind: "cask", Name: "codex"}}
			}},
		{"a formula of Homebrew's own", "opencode",
			func(t *testing.T, _, prefix string) string {
				keg := filepath.Join(prefix, "Cellar", "opencode", "1.19.6")
				program(t, filepath.Join(keg, "bin", "opencode"), "1.19.6")
				file(t, filepath.Join(keg, "INSTALL_RECEIPT.json"), `{"source":{"tap":"homebrew/core"}}`)
				link(t, filepath.Join("..", "Cellar", "opencode", "1.19.6", "bin", "opencode"), filepath.Join(prefix, "bin", "opencode"))
				return filepath.Join(prefix, "bin")
			},
			func(t *testing.T, _, prefix string) Install {
				return Install{ID: "brew", Name: "Homebrew formula opencode", Prefix: resolved(t, prefix), Brew: &Brew{Kind: "formula", Name: "opencode"}}
			}},
		{"npm, outside nvm", "opencode",
			func(t *testing.T, _, prefix string) string {
				program(t, filepath.Join(prefix, "lib", "node_modules", "opencode-ai", "bin", "opencode"), "1.19.6")
				link(t, filepath.Join("..", "lib", "node_modules", "opencode-ai", "bin", "opencode"), filepath.Join(prefix, "bin", "opencode"))
				return filepath.Join(prefix, "bin")
			},
			func(t *testing.T, _, prefix string) Install {
				return Install{ID: "npm", Name: "npm", Package: "opencode-ai", Prefix: resolved(t, prefix)}
			}},
		{"bun", "codex",
			func(t *testing.T, home, _ string) string {
				program(t, filepath.Join(home, ".bun", "install", "global", "node_modules", "@openai", "codex", "bin", "codex.js"), "codex-cli 0.178.0")
				link(t, filepath.Join(home, ".bun", "install", "global", "node_modules", "@openai", "codex", "bin", "codex.js"), filepath.Join(home, ".bun", "bin", "codex"))
				return filepath.Join(home, ".bun", "bin")
			},
			func(*testing.T, string, string) Install { return Install{ID: "other", Name: "bun", Detail: "bun"} }},
		{"a way the app cannot tell", "antigravity",
			func(t *testing.T, home, _ string) string {
				program(t, filepath.Join(home, "apps", "agy"), "1.2.0")
				return filepath.Join(home, "apps")
			},
			func(*testing.T, string, string) Install { return Install{ID: "other", Name: "another way"} }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			home, prefix := t.TempDir(), t.TempDir()
			dir := tc.lay(t, home, prefix)
			scan := Discover(context.Background(), System{GOOS: runtime.GOOS, Home: home, Path: dir}, cat)
			f := harnessIn(t, scan, tc.id)
			if f.State != Ready || f.Version == "" {
				t.Fatalf("%s: %+v", tc.id, f)
			}
			if want := tc.want(t, home, prefix); !reflect.DeepEqual(f.Channel, want) {
				t.Errorf("channel %+v, want %+v", f.Channel, want)
			}
		})
	}
}

func TestDiscoveryOnWindowsFollowsForgesOwnLookup(t *testing.T) {
	cat := catalogue(t)
	home := t.TempDir()
	appData, local := filepath.Join(home, "AppData", "Roaming"), filepath.Join(home, "AppData", "Local")
	npm := filepath.Join(appData, "npm")
	// npm's shims on PATH name the package they start.
	file(t, filepath.Join(npm, "codex.cmd"), "@ECHO off\r\nnode \"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js\" %*\r\n")
	file(t, filepath.Join(npm, "openclaude.cmd"), "@ECHO off\r\nnode \"%dp0%\\node_modules\\@gitlawb\\openclaude\\dist\\cli.mjs\" %*\r\n")
	// Off PATH, where forge looks on Windows: claude's installer, antigravity's, opencode's desktop app.
	file(t, filepath.Join(home, ".local", "bin", "claude.exe"), "")
	file(t, filepath.Join(local, "agy", "bin", "agy.exe"), "")
	file(t, filepath.Join(local, "Programs", "@opencode-aidesktop", "resources", "opencode-cli.exe"), "")
	file(t, filepath.Join(npm, "pi.cmd"), "@ECHO off\r\nnode \"%dp0%\\node_modules\\@earendil-works\\pi-coding-agent\\dist\\cli.js\" %*\r\n")
	// Off PATH, where forge does not look: grok's installer and kimi's.
	file(t, filepath.Join(home, ".grok", "bin", "grok.exe"), "")
	file(t, filepath.Join(home, ".kimi-code", "bin", "kimi.exe"), "")
	// The same: qwen's installer. npm's copilot and uv's vibe are where forge looks.
	file(t, filepath.Join(local, "qwen-code", "bin", "qwen.cmd"), "")
	file(t, filepath.Join(npm, "copilot.cmd"), "@ECHO off\r\nnode \"%dp0%\\node_modules\\@github\\copilot\\npm-loader.js\" %*\r\n")
	file(t, filepath.Join(home, ".local", "bin", "vibe.exe"), "")

	sys := System{GOOS: "windows", Home: home, Path: npm,
		Getenv: environment(map[string]string{"APPDATA": appData, "LOCALAPPDATA": local, "USERPROFILE": home, "PATHEXT": ".COM;.EXE;.BAT;.CMD"}),
		Version: versions(map[string]string{"codex": "codex-cli 0.178.0", "claude": "2.1.349 (Claude Code)", "openclaude": "0.30.1",
			"opencode-cli": "1.19.6", "agy": "1.2.0", "grok": "grok 1.0.77", "pi": "1.12.0", "kimi": "2.12.0",
			"copilot": "GitHub Copilot CLI 1.0.129.", "qwen": "0.35.1", "vibe": "vibe 3.2.10"})}
	scan := Discover(context.Background(), sys, cat)

	want := map[string]struct {
		state, path string
		channel     Install
	}{
		"codex":      {Ready, filepath.Join(npm, "codex.cmd"), Install{ID: "npm", Name: "npm", Package: "@openai/codex", Prefix: npm}},
		"openclaude": {Ready, filepath.Join(npm, "openclaude.cmd"), Install{ID: "npm", Name: "npm", Package: "@gitlawb/openclaude", MovedTo: "@twigpine/openclaude", Prefix: npm}},
		"claude": {Ready, filepath.Join(home, ".local", "bin", "claude.exe"),
			Install{ID: "installer", Name: channelName(t, cat, "claude", "installer", "windows")}},
		"antigravity": {Ready, filepath.Join(local, "agy", "bin", "agy.exe"),
			Install{ID: "installer", Name: channelName(t, cat, "antigravity", "installer", "windows")}},
		"opencode": {Ready, filepath.Join(local, "Programs", "@opencode-aidesktop", "resources", "opencode-cli.exe"),
			Install{ID: "other", Name: "another way"}},
		"grok": {OffPath, filepath.Join(home, ".grok", "bin", "grok.exe"),
			Install{ID: "installer", Name: channelName(t, cat, "grok", "installer", "windows")}},
		"pi": {Ready, filepath.Join(npm, "pi.cmd"), Install{ID: "npm", Name: "npm", Package: "@earendil-works/pi-coding-agent", Prefix: npm}},
		"kimi": {OffPath, filepath.Join(home, ".kimi-code", "bin", "kimi.exe"),
			Install{ID: "installer", Name: channelName(t, cat, "kimi", "installer", "windows")}},
		"copilot": {Ready, filepath.Join(npm, "copilot.cmd"), Install{ID: "npm", Name: "npm", Package: "@github/copilot", Prefix: npm}},
		"qwen": {OffPath, filepath.Join(local, "qwen-code", "bin", "qwen.cmd"),
			Install{ID: "installer", Name: channelName(t, cat, "qwen", "installer", "windows")}},
		"vibe": {Ready, filepath.Join(home, ".local", "bin", "vibe.exe"),
			Install{ID: "installer", Name: channelName(t, cat, "vibe", "installer", "windows")}},
	}
	for _, f := range scan.Harnesses {
		w := want[f.ID]
		if f.State != w.state || f.Path != w.path || f.Version == "" {
			t.Errorf("%s: state %q path %q version %q, want %q %q", f.ID, f.State, f.Path, f.Version, w.state, w.path)
		}
		if !reflect.DeepEqual(f.Channel, w.channel) {
			t.Errorf("%s: channel %+v, want %+v", f.ID, f.Channel, w.channel)
		}
	}
}

// TestForgeDoctorsWordWins: forge doctor finds harnesses on the PATH forge's commands get, which may
// not be the app's. What it finds is ready; what only the app sees is off forge's path.
func TestForgeDoctorsWordWins(t *testing.T) {
	unixOnly(t)
	cat := catalogue(t)
	home := t.TempDir()
	tools := filepath.Join(home, "tools")
	codex := program(t, filepath.Join(tools, "codex"), "codex-cli 0.178.0")
	program(t, filepath.Join(tools, "claude"), "2.1.349 (Claude Code)")
	table := "HARNESS      STATUS     DETAIL\n" +
		"codex        found      " + codex + "\r\n" +
		"claude       MISSING    claude not on PATH\n" +
		"openclaude   MISSING    openclaude not on PATH\n" +
		"opencode     MISSING    opencode not on PATH\n" +
		"antigravity  MISSING    agy not on PATH\n" +
		"grok         MISSING    grok not on PATH\n" +
		"\nripwire: 0.6.2\n"
	sys := System{GOOS: runtime.GOOS, Home: home, Path: tools,
		Doctor: func(context.Context) (string, error) { return table, errors.New("exit status 1") }}
	scan := Discover(context.Background(), sys, cat)
	if scan.Doctor != "" {
		t.Errorf("scan.Doctor = %q: forge doctor answered (its exit 1 only says a harness is missing)", scan.Doctor)
	}
	if f := harnessIn(t, scan, "codex"); f.State != Ready || f.Path != codex || f.Doctor != codex {
		t.Errorf("codex: %+v", f)
	}
	if f := harnessIn(t, scan, "claude"); f.State != OffPath || f.Doctor != "claude not on PATH" || f.Version != "2.1.349" {
		t.Errorf("claude: %+v", f)
	}
	if f := harnessIn(t, scan, "grok"); f.State != Missing || f.Doctor != "grok not on PATH" {
		t.Errorf("grok: %+v", f)
	}

	for name, doctor := range map[string]func(context.Context) (string, error){
		"no answer":   func(context.Context) (string, error) { return "", errors.New("forge: python3 not found") },
		"no table":    func(context.Context) (string, error) { return "forge: unknown role 'doctor'\n", nil },
		"not started": nil,
	} {
		t.Run(name, func(t *testing.T) {
			sys.Doctor = doctor
			scan := Discover(context.Background(), sys, cat)
			if scan.Doctor == "" {
				t.Error("scan.Doctor does not say why forge doctor's word is missing")
			}
			if f := harnessIn(t, scan, "claude"); f.State != Ready || f.Doctor != "" {
				t.Errorf("claude, by the app's own lookup: %+v", f)
			}
		})
	}
}

func TestDoctorsTableIsReadAsForgeSetupReadsIt(t *testing.T) {
	out := "HARNESS      STATUS     DETAIL\r\n" +
		"codex        found      /usr/local/bin/codex\r\n" +
		"cursor       found      /usr/local/bin/cursor\n" + // not forge's
		"claude       MISSING    claude not on PATH\n" +
		"codex        MISSING    a second line for codex\n" +
		"opencode     found      /home/me/My Tools/opencode   \n"
	got := parseDoctor(out)
	want := map[string]doctorLine{
		"codex":    {found: true, detail: "/usr/local/bin/codex"},
		"claude":   {found: false, detail: "claude not on PATH"},
		"opencode": {found: true, detail: "/home/me/My Tools/opencode"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("parseDoctor = %+v, want %+v", got, want)
	}
}

// TestTheAppFindsWhatForgeDoctorFinds runs forge's own doctor on a laid-out machine and holds the
// app's lookup to the same answer.
func TestTheAppFindsWhatForgeDoctorFinds(t *testing.T) {
	unixOnly(t)
	root := repoRoot(t)
	bash, err := exec.LookPath("bash")
	if err != nil {
		t.Skip("no bash")
	}
	home := t.TempDir()
	// The tools forge's script uses, in a folder of their own, last on PATH.
	tools := filepath.Join(home, "tools")
	if err := os.MkdirAll(tools, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"python3", "dirname", "uname", "cat", "awk", "sed", "tr", "mktemp", "head", "env", "grep"} {
		if path, err := exec.LookPath(name); err == nil {
			link(t, path, filepath.Join(tools, name))
		}
	}
	first, second := filepath.Join(home, "first"), filepath.Join(home, "second")
	program(t, filepath.Join(first, "codex"), "codex-cli 0.178.0")
	program(t, filepath.Join(second, "codex"), "codex-cli 0.150.0") // PATH's first wins
	program(t, filepath.Join(second, "claude"), "2.1.349 (Claude Code)")
	write(t, filepath.Join(first, "openclaude"), "not a program", 0o644) // no exec bit: found, and it cannot start
	link(t, filepath.Join(home, "nowhere", "agy"), filepath.Join(second, "agy"))
	program(t, filepath.Join(home, ".grok", "bin", "grok"), "grok 1.0.77") // not on PATH
	path := pathList(first, second, tools)

	cmd := exec.Command(bash, filepath.Join(root, "scripts", "forge-dispatch.sh"), "doctor")
	cmd.Env = []string{"PATH=" + path, "HOME=" + home, "FORGE_REGISTRY=" + filepath.Join(root, "registry.tsv"), "LC_ALL=C"}
	out, _ := cmd.Output() // it exits 1: harnesses are missing
	doctor := parseDoctor(string(out))
	if len(doctor) != len(IDs) {
		t.Fatalf("forge doctor's table has %d harnesses:\n%s", len(doctor), out)
	}
	cat := catalogue(t)
	sys := System{GOOS: runtime.GOOS, Home: home, Path: path}
	for _, entry := range cat.Harnesses {
		own := resolveBinary(sys, entry.ID, entry.Binary)
		line := doctor[entry.ID]
		if line.found != (own != "") || (line.found && line.detail != own) {
			t.Errorf("%s: forge doctor says %+v, the app finds %q", entry.ID, line, own)
		}
	}

	sys.Doctor = func(context.Context) (string, error) { return string(out), nil }
	scan := Discover(context.Background(), sys, cat)
	states := map[string]string{}
	for _, f := range scan.Harnesses {
		states[f.ID] = f.State
	}
	want := map[string]string{"codex": Ready, "claude": Ready, "openclaude": Ready, "opencode": Missing, "antigravity": Missing, "grok": OffPath, "pi": Missing, "kimi": Missing,
		"copilot": Missing, "qwen": Missing, "vibe": Missing}
	if !reflect.DeepEqual(states, want) {
		t.Errorf("states %v, want %v", states, want)
	}
	if f := harnessIn(t, scan, "openclaude"); !strings.HasPrefix(f.Broken, "it did not start: ") {
		t.Errorf("openclaude, which cannot run: %+v", f)
	}
	if f := harnessIn(t, scan, "codex"); f.Version != "0.178.0" {
		t.Errorf("codex: the first on PATH is 0.178.0, got %+v", f)
	}
}

func TestAVersionFlagThatFailsSaysHow(t *testing.T) {
	unixOnly(t)
	cat := catalogue(t)
	home := t.TempDir()
	bin := filepath.Join(home, "bin")
	write(t, filepath.Join(bin, "codex"), "#!/bin/sh\necho 'codex-cli 0.178.0' >&2\nexit 3\n", 0o755) // a version on stderr counts
	write(t, filepath.Join(bin, "claude"), "#!/bin/sh\necho 'error: unknown option --version'\nexit 2\n", 0o755)
	write(t, filepath.Join(bin, "grok"), "#!/bin/sh\nexit 0\n", 0o755)
	write(t, filepath.Join(bin, "opencode"), "#!/nowhere/interpreter\n", 0o755)
	scan := Discover(context.Background(), System{GOOS: runtime.GOOS, Home: home, Path: bin}, cat)
	for id, want := range map[string]string{
		"codex":    "",
		"claude":   "its version flag printed no version: error: unknown option --version",
		"grok":     "its version flag printed nothing",
		"opencode": "it did not start: ",
	} {
		f := harnessIn(t, scan, id)
		if (want == "" && f.Broken != "") || !strings.HasPrefix(f.Broken, want) {
			t.Errorf("%s: broken %q, want %q", id, f.Broken, want)
		}
	}
	if f := harnessIn(t, scan, "codex"); f.Version != "0.178.0" {
		t.Errorf("codex: version %q", f.Version)
	}

	sys := System{GOOS: runtime.GOOS, Home: home, Path: bin,
		Version: func(context.Context, string) (string, error) { return "", errSlow }}
	if f := harnessIn(t, Discover(context.Background(), sys, cat), "codex"); f.Broken != "its version flag gave no answer within 8s" {
		t.Errorf("a slow version flag: %q", f.Broken)
	}
}

func TestAVersionIsReadFromWhatTheFlagPrinted(t *testing.T) {
	for out, want := range map[string]string{
		"2.1.349 (Claude Code)":            "2.1.349",
		"codex-cli 0.178.0":                "0.178.0",
		"grok 1.0.77\n":                    "1.0.77",
		"opencode v2.5.1":                  "2.5.1",
		"agy version 1.2.0-beta.3 (build)": "1.2.0-beta.3",
		"tool 3.12":                        "3.12",
		"no version here":                  "",
		"":                                 "",
	} {
		if got := parseVersion(out); got != want {
			t.Errorf("parseVersion(%q) = %q, want %q", out, got, want)
		}
	}
}

// TestForgesSkillIsFoundAsForgeInstallLeavesIt follows scripts/forge-install.sh: a link in each
// harness's skills folder, the claude folder that opencode and grok read, antigravity's plugin.
func TestForgesSkillIsFoundAsForgeInstallLeavesIt(t *testing.T) {
	unixOnly(t)
	cat := catalogue(t)
	home := t.TempDir()
	forge := file(t, filepath.Join(home, "src", "forge", "VERSION"), "0.24.0\n")
	root := filepath.Dir(forge)
	other := filepath.Dir(file(t, filepath.Join(home, "old", "forge", "VERSION"), "0.20.0\n"))
	sys := System{GOOS: runtime.GOOS, Home: home, ForgeRoot: root}
	skill := func(id string) SkillState {
		entry, _ := cat.Entry(id)
		return skillOf(entry, sys)
	}

	link(t, root, filepath.Join(home, ".claude", "skills", "forge"))
	link(t, other, filepath.Join(home, ".codex", "skills", "forge"))
	file(t, filepath.Join(home, ".gemini", "config", "plugins", "forge", "plugin.json"), `{"name":"forge","version":"0.23.0"}`)
	for id, want := range map[string]SkillState{
		"claude":      {Linked, "", filepath.Join("~", ".claude", "skills", "forge")},
		"codex":       {OtherForge, filepath.Join("~", "old", "forge"), filepath.Join("~", ".codex", "skills", "forge")},
		"openclaude":  {NoFolder, "Link forge makes " + filepath.Join("~", ".openclaude", "skills"), filepath.Join("~", ".openclaude", "skills", "forge")},
		"opencode":    {ReadsClaude, "", filepath.Join("~", ".claude", "skills", "forge")},
		"grok":        {ReadsClaude, "", filepath.Join("~", ".claude", "skills", "forge")},
		"pi":          {NoFolder, "Link forge makes " + filepath.Join("~", ".pi", "agent", "skills"), filepath.Join("~", ".pi", "agent", "skills", "forge")},
		"antigravity": {Stale, "forge 0.23.0", filepath.Join("~", ".gemini", "config", "plugins", "forge")},
	} {
		if got := skill(id); got != want {
			t.Errorf("%s: %+v, want %+v", id, got, want)
		}
	}

	// A folder forge did not put there, a copy forge did, a broken link, nothing linked yet.
	must(t, os.Remove(filepath.Join(home, ".codex", "skills", "forge")))
	file(t, filepath.Join(home, ".codex", "skills", "forge", "SKILL.md"), "someone else's")
	if got := skill("codex"); got.State != InTheWay || got.Text != "move "+filepath.Join("~", ".codex", "skills", "forge")+" aside, then Scan" {
		t.Errorf("a folder in the way: %+v", got)
	}
	file(t, filepath.Join(home, ".codex", "skills", "forge", ".forge-installed"), "")
	if got := skill("codex"); got.State != Copied {
		t.Errorf("a copy forge made: %+v", got)
	}
	must(t, os.MkdirAll(filepath.Join(home, ".openclaude", "skills"), 0o755))
	if got := skill("openclaude"); got.State != NotLinked || got.Text != "" {
		t.Errorf("a skills folder with no forge: %+v", got)
	}
	link(t, filepath.Join(home, "gone"), filepath.Join(home, ".openclaude", "skills", "forge"))
	if got := skill("openclaude"); got.State != NotLinked || got.Text != "its link leads nowhere" {
		t.Errorf("a broken link: %+v", got)
	}
	must(t, os.Remove(filepath.Join(home, ".claude", "skills", "forge")))
	if got := skill("opencode"); got.State != NotLinked {
		t.Errorf("opencode, with forge not in the claude folder: %+v", got)
	}
	file(t, filepath.Join(home, ".gemini", "config", "plugins", "forge", "plugin.json"), `{"name":"forge","version":"0.24.0"}`)
	if got := skill("antigravity"); got.State != Plugin {
		t.Errorf("the plugin of this forge: %+v", got)
	}
	must(t, os.RemoveAll(filepath.Join(home, ".gemini")))
	if got := skill("antigravity"); got.State != NotLinked || got.Text != "" {
		t.Errorf("no plugin: %+v", got)
	}
	sys.GOOS = "windows"
	file(t, filepath.Join(home, ".gemini", "config", "skills", "forge", ".forge-installed"), "")
	if got := skill("antigravity"); got.State != Copied {
		t.Errorf("antigravity on Windows, where forge install copies it: %+v", got)
	}
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func TestTheRegistryGivesEachHarnessItsModels(t *testing.T) {
	path := file(t, filepath.Join(t.TempDir(), "registry.tsv"),
		"# alias\tharness\tmodel\tceiling\ttimeout\n"+
			"sol\tcodex\tgpt-6.2\t<=xhigh\t2700\n"+
			"astra\tclaude\tclaude-opus-5-5\t\t\n"+
			"sol\tcodex\tgpt-6.2-again\t\t\n"+ // an alias once per harness
			"short\tcodex\n"+
			"x\tcursor\tsome-model\n"+
			"luna\tcodex\tgpt-6.2-mini\n")
	got := readRegistry(path)
	want := map[string][]Model{
		"codex":  {{"sol", "gpt-6.2"}, {"luna", "gpt-6.2-mini"}},
		"claude": {{"astra", "claude-opus-5-5"}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("readRegistry = %+v, want %+v", got, want)
	}
	if got := readRegistry(filepath.Join(t.TempDir(), "none.tsv")); len(got) != 0 {
		t.Errorf("no registry: %+v", got)
	}

	// forge's own registry runs a model on every harness.
	real := readRegistry(filepath.Join(repoRoot(t), "registry.tsv"))
	for _, id := range IDs {
		if len(real[id]) == 0 {
			t.Errorf("forge's registry has no model on %s", id)
		}
	}
}

func TestTheNewestNodeIsLookedInFirst(t *testing.T) {
	unixOnly(t)
	home := t.TempDir()
	for _, version := range []string{"v8.17.0", "v22.11.0", "v20.18.1"} {
		program(t, filepath.Join(home, ".nvm", "versions", "node", version, "bin", "codex"), "codex-cli "+strings.TrimPrefix(version, "v"))
	}
	var nvm []string
	for _, dir := range knownFolders(System{GOOS: runtime.GOOS, Home: home}) {
		if strings.Contains(dir.path, ".nvm") {
			nvm = append(nvm, filepath.Base(filepath.Dir(dir.path)))
		}
	}
	if want := []string{"v22.11.0", "v20.18.1", "v8.17.0"}; !reflect.DeepEqual(nvm, want) {
		t.Errorf("nvm's folders in order %v, want %v", nvm, want)
	}
	scan := Discover(context.Background(), System{GOOS: runtime.GOOS, Home: home}, catalogue(t))
	if f := harnessIn(t, scan, "codex"); f.State != OffPath || f.Version != "22.11.0" {
		t.Errorf("codex off PATH, in the newest node: %+v", f)
	}
}

func TestHostSystemLooksInTheSharedFolders(t *testing.T) {
	sys := HostSystem("/src/forge", nil)
	if sys.GOOS != runtime.GOOS || sys.ForgeRoot != "/src/forge" || sys.Doctor != nil {
		t.Errorf("HostSystem: %+v", sys)
	}
	if want := filepath.Join("/src/forge", "registry.tsv"); os.Getenv("FORGE_REGISTRY") == "" && sys.Registry != want {
		t.Errorf("registry %q, want %q", sys.Registry, want)
	}
	if runtime.GOOS != "windows" && len(sys.Shared) == 0 {
		t.Error("no shared folders on a Unix machine")
	}
	if sys.Now != nil || time.Duration(VersionTimeout) != 8*time.Second {
		t.Error("unexpected defaults")
	}
}

// A home reached through a link (macOS's temporary folders are under /var, which is /private/var):
// a link's target, read through the link, is still shown under ~.
func TestTildeFollowsAHomeReachedThroughALink(t *testing.T) {
	unixOnly(t)
	base, err := filepath.EvalSymlinks(t.TempDir()) // on macOS, the temporary folder is itself under a link
	must(t, err)
	real := filepath.Join(base, "private", "home")
	must(t, os.MkdirAll(filepath.Join(real, "old", "forge"), 0o755))
	home := link(t, real, filepath.Join(base, "home"))
	for path, want := range map[string]string{
		home:                                    "~",
		filepath.Join(home, ".codex"):           filepath.Join("~", ".codex"),
		filepath.Join(real, "old", "forge"):     filepath.Join("~", "old", "forge"),
		filepath.Join(base, "elsewhere", "bin"): filepath.Join(base, "elsewhere", "bin"),
	} {
		if got := tilde(path, home); got != want {
			t.Errorf("tilde(%q) = %q, want %q", path, got, want)
		}
	}
}
