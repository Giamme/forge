package harness

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/command"
)

// doctorStep is the step every update ends with when forge was found.
var doctorStep = command.Step{Argv: []string{"doctor"}, Forge: true, Check: true}

func TestAnUpdateGoesThroughTheChannelItWasInstalledWith(t *testing.T) {
	unixOnly(t)
	cat := catalogue(t)
	home := t.TempDir()
	onPath := filepath.Join(home, "usr", "bin")
	program(t, filepath.Join(onPath, "npm"), "10.9.0")
	program(t, filepath.Join(onPath, "brew"), "Homebrew 4.6.0")
	codex := program(t, filepath.Join(onPath, "codex"), "codex-cli 0.178.0")
	openclaude := program(t, filepath.Join(onPath, "openclaude"), "0.30.1")
	opencode := program(t, filepath.Join(onPath, "opencode"), "2.5.1")
	nvm := filepath.Join(home, ".nvm", "versions", "node", "v22.11.0")
	nvmNPM := program(t, filepath.Join(nvm, "bin", "npm"), "10.9.0")
	brew := filepath.Join(home, "homebrew")
	program(t, filepath.Join(brew, "bin", "brew"), "Homebrew 4.6.0")
	elsewhere := program(t, filepath.Join(home, "apps", "codex"), "codex-cli 0.178.0")
	sys := System{GOOS: runtime.GOOS, Home: home, Path: onPath}
	p := planner{sys: sys, cat: cat, forge: true}
	found := func(id, path string, channel Install) Found {
		entry, _ := cat.Entry(id)
		return Found{ID: id, Binary: entry.Binary, State: Ready, Path: path, Real: path, Version: "1.0.0", Channel: channel}
	}

	cases := []struct {
		name  string
		found Found
		want  []command.Step
	}{
		{"npm under nvm: that node's npm, with that node first on PATH",
			found("codex", codex, Install{ID: "npm", Package: "@openai/codex", Prefix: nvm}),
			[]command.Step{{Argv: []string{nvmNPM, "install", "-g", "@openai/codex@latest"}, Line: command.Quote(nvmNPM) + " install -g @openai/codex@latest",
				Env: []string{"PATH=" + filepath.Join(nvm, "bin") + string(os.PathListSeparator) + onPath}}}},
		{"npm on PATH, its prefix",
			found("codex", codex, Install{ID: "npm", Package: "@openai/codex", Prefix: filepath.Join(home, "usr")}),
			[]command.Step{{Argv: []string{filepath.Join(onPath, "npm"), "install", "-g", "@openai/codex@latest"}, Line: "npm install -g @openai/codex@latest",
				Env: []string{"PATH=" + onPath + string(os.PathListSeparator) + onPath}}}},
		{"npm, a package that moved: removed, and the one that replaced it installed",
			found("openclaude", openclaude, Install{ID: "npm", Package: "@gitlawb/openclaude", MovedTo: "@twigpine/openclaude"}),
			[]command.Step{
				{Argv: []string{filepath.Join(onPath, "npm"), "uninstall", "-g", "@gitlawb/openclaude"}, Line: "npm uninstall -g @gitlawb/openclaude"},
				{Argv: []string{filepath.Join(onPath, "npm"), "install", "-g", "@twigpine/openclaude@latest"}, Line: "npm install -g @twigpine/openclaude@latest"}}},
		{"npm, a prefix with no npm of its own: npm on PATH, told that prefix",
			found("codex", codex, Install{ID: "npm", Package: "@openai/codex", Prefix: filepath.Join(home, ".npm-global")}),
			[]command.Step{{Argv: []string{filepath.Join(onPath, "npm"), "install", "-g", "@openai/codex@latest", "--prefix", filepath.Join(home, ".npm-global")},
				Line: command.Line([]string{"npm", "install", "-g", "@openai/codex@latest", "--prefix", filepath.Join(home, ".npm-global")})}}},
		{"a Homebrew cask, by that Homebrew",
			found("codex", codex, Install{ID: "brew", Prefix: brew, Brew: &Brew{Kind: "cask", Name: "codex"}}),
			[]command.Step{{Argv: []string{filepath.Join(brew, "bin", "brew"), "upgrade", "--cask", "codex"},
				Line: command.Quote(filepath.Join(brew, "bin", "brew")) + " upgrade --cask codex"}}},
		{"a tap's formula",
			found("opencode", opencode, Install{ID: "brew", Prefix: filepath.Join(home, "usr"), Brew: &Brew{Kind: "formula", Name: "anomalyco/tap/opencode-v2"}}),
			[]command.Step{{Argv: []string{filepath.Join(onPath, "brew"), "upgrade", "anomalyco/tap/opencode-v2"}, Line: "brew upgrade anomalyco/tap/opencode-v2"}}},
		{"an installer whose harness updates itself",
			found("codex", codex, Install{ID: "installer"}),
			[]command.Step{{Argv: []string{codex, "update"}, Line: "codex update"}}},
		{"one that PATH does not find is named by its path",
			found("opencode", elsewhere, Install{ID: "installer"}),
			[]command.Step{{Argv: []string{elsewhere, "upgrade"}, Line: command.Quote(elsewhere) + " upgrade"}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			plan, manual, err := p.update(tc.found)
			if err != nil || manual != nil {
				t.Fatalf("update: %v %+v", err, manual)
			}
			shown := tc.found.Binary
			if tc.found.Path == elsewhere {
				shown = command.Quote(elsewhere)
			}
			want := append(append([]command.Step{}, tc.want...),
				command.Step{Argv: []string{tc.found.Path, "--version"}, Line: shown + " --version"}, doctorStep)
			if !reflect.DeepEqual(plan.Steps, want) {
				t.Errorf("steps\n%+v\nwant\n%+v", plan.Steps, want)
			}
			if plan.Lock != "harness:"+tc.found.ID || !plan.WaitIdle || plan.Timeout != UpdateTimeout {
				t.Errorf("plan %+v: an update locks its harness and waits until nothing uses it", plan)
			}
		})
	}

	// Without forge, there is no forge doctor to run after.
	plan, _, _ := planner{sys: sys, cat: cat}.update(found("codex", codex, Install{ID: "installer"}))
	if last := plan.Steps[len(plan.Steps)-1]; last.Forge {
		t.Errorf("without forge the update ends with %+v", last)
	}
}

func TestAnUpdateTheAppCannotRunIsShownToDoByHand(t *testing.T) {
	cat := catalogue(t)
	p := planner{sys: System{GOOS: "linux", Home: "/home/me"}, cat: cat, forge: true}
	cases := []struct {
		name   string
		found  Found
		manual Manual
	}{
		{"no update command: its installer, run again",
			Found{ID: "antigravity", Binary: "agy", State: Ready, Path: "/home/me/.local/bin/agy", Channel: Install{ID: "installer"}},
			Manual{Copy: "curl -fsSL https://antigravity.google/cli/install.sh | bash", Runs: true,
				Note: "Antigravity documents no update command: its installer, run again, installs the newest."}},
		{"installed with bun",
			Found{ID: "codex", Binary: "codex", State: Ready, Path: "/home/me/.bun/bin/codex", Channel: Install{ID: "other", Name: "bun"}},
			Manual{Note: "It was installed with bun: update it the same way."}},
		{"installed a way the app cannot tell",
			Found{ID: "codex", Binary: "codex", State: Ready, Path: "/home/me/apps/codex", Real: "/home/me/apps/codex", Channel: Install{ID: "other", Name: "another way"}},
			Manual{Note: "The app cannot tell how it was installed (" + filepath.Join("~", "apps", "codex") + "): update it the way you installed it."}},
		{"a channel this system does not have",
			Found{ID: "claude", Binary: "claude", State: Ready, Path: "/usr/bin/claude", Channel: Install{ID: "winget"}},
			Manual{Note: "Its channel is not known on this system: update it the way you installed it."}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			plan, manual, err := p.update(tc.found)
			if err != nil || manual == nil || *manual != tc.manual || len(plan.Steps) != 0 {
				t.Errorf("update: %+v %+v %v, want %+v", plan, manual, err, tc.manual)
			}
		})
	}
	_, _, err := p.update(Found{ID: "grok", State: Missing})
	var invalid *command.Invalid
	if !errors.As(err, &invalid) {
		t.Errorf("updating a harness that is not installed: %v", err)
	}
}

// TestWhatOnlyAnAdministratorMayChangeIsShownWithSudo: npm would fail in such a folder. What forge does then is in the person's own
// folders.
func TestWhatOnlyAnAdministratorMayChangeIsShownWithSudo(t *testing.T) {
	unixOnly(t)
	prefix := t.TempDir()
	program(t, filepath.Join(prefix, "bin", "npm"), "10.9.0")
	program(t, filepath.Join(prefix, "bin", "node"), "v22.24.0")
	folder := filepath.Join(prefix, "lib", "node_modules")
	program(t, filepath.Join(folder, "@openai", "codex", "bin", "codex.js"), "")
	p := planner{cat: catalogue(t), forge: true, npmFolder: folder, sys: System{GOOS: "darwin", Path: filepath.Join(prefix, "bin"),
		MayChange: func(dir string) bool { return !strings.HasPrefix(dir, folder) }}}
	from := func(name string) Install { return Install{ID: "npm", Package: name, Prefix: prefix} }
	byHand := func(line string) Manual {
		return Manual{Copy: line, Runs: true, Note: "npm keeps its packages in " + folder +
			", which only an administrator may change. Run this in a terminal, which asks for your password."}
	}

	codex := Found{ID: "codex", Binary: "codex", State: Ready, Channel: from("@openai/codex")}
	plan, manual, err := p.update(codex)
	if want := byHand("sudo -H npm install -g @openai/codex@latest"); err != nil || manual == nil || *manual != want || len(plan.Steps) != 0 {
		t.Errorf("codex: %+v %+v %v, want %+v", plan, manual, err, want)
	}

	// One that is new there has no folder yet, so the one that npm would make it in counts.
	claude, _ := p.cat.Entry("claude")
	if plan, manual, err = p.install(claude, "npm"); err != nil || manual == nil || *manual != byHand("sudo -H npm install -g @anthropic-ai/claude-code") || len(plan.Steps) != 0 {
		t.Errorf("claude, which is not there yet: %+v %+v %v", plan, manual, err)
	}
	mine := p
	mine.npmFolder = ""
	if plan, manual, err = mine.install(claude, "npm"); err != nil || manual != nil || len(plan.Steps) != 1 {
		t.Errorf("claude, where npm's folder is the person's own: %+v %+v %v", plan, manual, err)
	}

	forge := Self{Version: "0.24", App: "0.24", Channel: from("@giamme/forge"), Comes: "install"}
	plan, manual = p.self(forge, Newest{Version: "0.25", State: UpdateReady})
	want := byHand("sudo -H npm install -g @giamme/forge@latest && FORGE_SETUP=off forge install && forge dash install --yes")
	if manual == nil || *manual != want || len(plan.Steps) != 0 {
		t.Errorf("forge: %+v %+v, want %+v", plan, manual, want)
	}

	// Its app alone needs no npm.
	forge.Version = "0.25"
	plan, manual = p.self(forge, Newest{Version: "0.25", State: UpdateReady})
	if lines := p.lines(plan); manual != nil || !slices.Equal(lines, []string{"forge dash install --yes"}) {
		t.Errorf("the app of forge: %q %+v, want it to come by itself", lines, manual)
	}
}

// TestALineForATerminalMeansTheSameProgramsThere: npm installs beside the node that it runs on, which is the first on PATH, and a
// computer can have two of them, each with a forge. On a Linux sudo looks in folders of its own.
func TestALineForATerminalMeansTheSameProgramsThere(t *testing.T) {
	unixOnly(t)
	home := resolved(t, t.TempDir())
	in := func(names ...string) string { return filepath.Join(append([]string{home}, names...)...) }
	node := func(dir string) (prefix, bin, root string) {
		prefix, bin, root = in(dir), in(dir, "bin"), in(dir, "lib", "node_modules", "@giamme", "forge")
		program(t, filepath.Join(bin, "npm"), "10.9.0")
		program(t, filepath.Join(bin, "node"), "v22.24.0")
		link(t, program(t, filepath.Join(root, "bin", "forge.js"), "forge 0.24"), filepath.Join(bin, "forge"))
		return prefix, bin, root
	}
	ours, bin, root := node("ours")
	_, other, _ := node("other")
	dear, dearBin, dearRoot := node("with $5")
	own := program(t, in("alone", "node"), "v24.0.0")

	for _, tc := range []struct {
		name, goos, prefix, root string
		path                     []string
		npm, forge               string
	}{
		{"one node", "darwin", ours, root, []string{bin}, `npm`, `forge`},
		{"another node before it", "darwin", ours, root, []string{other, bin}, `PATH="` + bin + `:$PATH" npm`, bin + `/forge`},
		{"another node before it, without an npm", "darwin", ours, root, []string{filepath.Dir(own), bin}, `PATH="` + bin + `:$PATH" npm`, `forge`},
		{"another node after it", "darwin", ours, root, []string{bin, other}, `npm`, `forge`},
		{"none on PATH", "darwin", ours, root, []string{in("empty")}, `PATH="` + bin + `:$PATH" npm`, bin + `/forge`},
		{"a folder with a sign that a shell reads", "darwin", dear, dearRoot, []string{bin}, `PATH="` + home + `/with \$5/bin:$PATH" npm`,
			`'` + dearBin + `/forge'`},
		{"one node on a Linux", "linux", ours, root, []string{bin}, `env "PATH=$PATH" npm`, `forge`},
		{"another node before it on a Linux", "linux", ours, root, []string{other, bin}, `env "PATH=` + bin + `:$PATH" npm`, bin + `/forge`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := planner{cat: catalogue(t), forge: true, sys: System{GOOS: tc.goos, ForgeRoot: tc.root, Path: pathList(tc.path...),
				MayChange: func(string) bool { return false }}}
			self := Self{Version: "0.24", App: "0.24", Comes: "install", Channel: Install{ID: "npm", Package: "@giamme/forge", Prefix: tc.prefix}}
			line := func() string {
				_, manual := p.self(self, Newest{Version: "0.25", State: UpdateReady})
				if manual == nil {
					return ""
				}
				return manual.Copy
			}
			rest := " install -g @giamme/forge@latest && FORGE_SETUP=off " + tc.forge + " install && " + tc.forge + " dash install --yes"
			sudo := "sudo -H " + strings.Replace(tc.npm, "PATH=\"", "env \"PATH=", 1)
			if tc.goos == "linux" {
				sudo = "sudo -H " + tc.npm
			}
			if got := line(); got != sudo+rest {
				t.Errorf("with a password the line is\n%s, want\n%s", got, sudo+rest)
			}
			if tc.goos == "linux" {
				return
			}
			p.forge, p.sys.MayChange = false, func(string) bool { return true } // a forge that is too old for the app to run it
			if got := line(); got != tc.npm+rest {
				t.Errorf("without one the line is\n%s, want\n%s", got, tc.npm+rest)
			}
		})
	}
}

// TestNPMSaysWhereItInstalls: its settings may name another place than the one that it lies in, and it is not asked for nothing.
func TestNPMSaysWhereItInstalls(t *testing.T) {
	unixOnly(t)
	home := resolved(t, t.TempDir())
	systems, own := filepath.Join(home, "usr", "lib", "node_modules"), filepath.Join(home, "ada", "lib", "node_modules")
	for _, dir := range []string{systems, filepath.Dir(own)} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for _, tc := range []struct {
		what, says string
		locked     []string // what only an administrator may change
		want       string
	}{
		{"npm and its packages are the system's", "npm warn config a remark\n" + systems, []string{filepath.Join(home, "bin"), systems}, systems},
		{"the person's settings name another place", own, []string{filepath.Join(home, "bin"), systems}, ""},
		{"npm is the person's own", systems, []string{systems}, ""}, // and is not asked
		{"npm says nothing of use", "npm error something", []string{filepath.Join(home, "bin"), systems}, ""},
	} {
		program(t, filepath.Join(home, "bin", "npm"), tc.says)
		sys := System{GOOS: "linux", Path: filepath.Join(home, "bin"), MayChange: func(dir string) bool { return !slices.Contains(tc.locked, dir) }}
		if got := sys.askNPM(t.Context()); got != tc.want {
			t.Errorf("%s: %q, want %q", tc.what, got, tc.want)
		}
	}
}

func TestOnWindowsNPMKeepsAnUpdateInTheShimsFolder(t *testing.T) {
	cat := catalogue(t)
	shims := filepath.Join(t.TempDir(), "AppData", "Roaming", "npm")
	p := planner{sys: System{GOOS: "windows", Getenv: environment(nil)}, cat: cat}
	plan, manual, err := p.update(Found{ID: "codex", Binary: "codex", State: Ready, Path: filepath.Join(shims, "codex.cmd"),
		Channel: Install{ID: "npm", Package: "@openai/codex", Prefix: shims}})
	if err != nil || manual != nil {
		t.Fatal(err, manual)
	}
	want := command.Step{Argv: []string{"npm", "install", "-g", "@openai/codex@latest", "--prefix", shims},
		Line: command.Line([]string{"npm", "install", "-g", "@openai/codex@latest", "--prefix", shims})}
	if !reflect.DeepEqual(plan.Steps[0], want) {
		t.Errorf("step %+v, want %+v", plan.Steps[0], want)
	}
	if _, manual := p.commandStep(Command{Sh: "curl -fsSL https://example.com/install.sh | sh"}); manual == nil || manual.Note != "Run it in a POSIX shell." {
		t.Errorf("an sh line on Windows: %+v", manual)
	}
}

// TestEachHarnessCanBeInstalledFromTheMarketplace: on macOS and Linux, each harness has an install the
// app runs; on Windows, at least one to run or copy. Each line is the one the harness's page gives.
func TestEachHarnessCanBeInstalledFromTheMarketplace(t *testing.T) {
	cat := catalogue(t)
	bin := t.TempDir()
	npm, brew := program(t, filepath.Join(bin, "npm"), "10.9.0"), program(t, filepath.Join(bin, "brew"), "Homebrew 4.6.0")
	program(t, filepath.Join(bin, "npm.cmd"), "10.9.0")
	for _, goos := range []string{"darwin", "linux", "windows"} {
		p := planner{sys: System{GOOS: goos, Getenv: environment(nil), Path: bin}, cat: cat, forge: true}
		for _, entry := range cat.Harnesses {
			update, installs := p.actions(Found{ID: entry.ID, Binary: entry.Binary, State: Missing})
			if update != nil || len(installs) != len(entry.ChannelsFor(goos)) {
				t.Errorf("%s on %s: update %+v, %d installs", entry.ID, goos, update, len(installs))
			}
			runs := 0
			for _, install := range installs {
				if install.Manual == nil && len(install.Lines) == 1 {
					runs++
				}
				if install.Source == "" || install.Name == "" {
					t.Errorf("%s on %s: %+v has no source or name", entry.ID, goos, install)
				}
			}
			if goos != "windows" && runs == 0 {
				t.Errorf("%s on %s: no install the app can run", entry.ID, goos)
			}
		}
	}

	p := planner{sys: System{GOOS: "linux", Getenv: environment(nil), Path: bin}, cat: cat}
	entry, _ := cat.Entry("codex")
	for channel, want := range map[string]command.Step{
		"installer": {Argv: []string{"/bin/sh", "-c", "curl -fsSL https://chatgpt.com/codex/install.sh | sh"}, Line: "curl -fsSL https://chatgpt.com/codex/install.sh | sh"},
		"npm":       {Argv: []string{npm, "install", "-g", "@openai/codex"}, Line: "npm install -g @openai/codex"},
		"brew":      {Argv: []string{brew, "install", "--cask", "codex"}, Line: "brew install --cask codex"},
	} {
		plan, manual, err := p.install(entry, channel)
		if err != nil || manual != nil || !reflect.DeepEqual(plan.Steps, []command.Step{want}) {
			t.Errorf("install codex with %s: %+v %+v %v, want %+v", channel, plan.Steps, manual, err, want)
		}
		if plan.Lock != "harness:codex" || plan.WaitIdle || plan.Timeout != InstallTimeout {
			t.Errorf("install codex with %s: %+v", channel, plan)
		}
	}
	if _, _, err := p.install(entry, "winget"); err == nil {
		t.Error("codex has no winget channel, and on Linux none")
	}

	windows := planner{sys: System{GOOS: "windows", Getenv: environment(nil)}, cat: cat}
	antigravity, _ := cat.Entry("antigravity")
	_, manual, _ := windows.install(antigravity, "installer")
	if manual == nil || !strings.Contains(manual.Copy, "install.ps1") || !strings.Contains(manual.Note, "leaves files") {
		t.Errorf("antigravity's Windows installer, which leaves a file where it runs: %+v", manual)
	}
	claude, _ := cat.Entry("claude")
	plan, _, _ := windows.install(claude, "winget")
	if !reflect.DeepEqual(plan.Steps[0].Argv, []string{"winget", "install", "Anthropic.ClaudeCode"}) {
		t.Errorf("claude with WinGet: %+v", plan.Steps)
	}
}

// TestAPackageManagerThatIsNotHereIsSaidBeforeItIsRun: npm or Homebrew missing is no install that fails, but one to do
// later, with what to install first. One that is not on the app's PATH but in its usual folder is used from there.
func TestAPackageManagerThatIsNotHereIsSaidBeforeItIsRun(t *testing.T) {
	unixOnly(t)
	cat := catalogue(t)
	home := t.TempDir()
	p := planner{sys: System{GOOS: "linux", Home: home, Getenv: environment(nil), Path: "/usr/bin-of-none"}, cat: cat}
	openclaude, _ := cat.Entry("openclaude")
	codex, _ := cat.Entry("codex")
	plan, manual, err := p.install(openclaude, "npm")
	if err != nil || len(plan.Steps) != 0 || manual == nil || manual.Copy != "npm install -g @twigpine/openclaude" || !strings.Contains(manual.Note, "Node.js") {
		t.Errorf("without npm: %+v %+v %v", plan, manual, err)
	}
	if _, manual, _ := p.install(codex, "brew"); manual == nil || !strings.Contains(manual.Note, "Homebrew is not on this machine") {
		t.Errorf("without Homebrew: %+v", manual)
	}
	_, installs := p.actions(Found{ID: "codex", Binary: "codex", State: Missing})
	for _, install := range installs {
		if runs := install.Manual == nil; runs != (install.Channel == "installer") {
			t.Errorf("only codex's installer runs on a machine without npm and Homebrew: %+v", install)
		}
	}

	node := filepath.Join(home, ".nvm", "versions", "node", "v24.1.0", "bin")
	npm := program(t, filepath.Join(node, "npm"), "11.0.0")
	plan, manual, err = p.install(openclaude, "npm")
	want := command.Step{Argv: []string{npm, "install", "-g", "@twigpine/openclaude"}, Line: command.Quote(npm) + " install -g @twigpine/openclaude",
		Env: []string{"PATH=" + node + string(os.PathListSeparator) + p.sys.Path}}
	if err != nil || manual != nil || !reflect.DeepEqual(plan.Steps, []command.Step{want}) {
		t.Errorf("npm under nvm, not on PATH: %+v %+v %v, want %+v", plan.Steps, manual, err, want)
	}
}

func TestLinkingForgeIsForgeInstall(t *testing.T) {
	cat := catalogue(t)
	p := planner{sys: System{GOOS: "linux"}, cat: cat, forge: true}
	plan, manual, err := p.link()
	if err != nil || manual != nil || !reflect.DeepEqual(plan.Steps, []command.Step{{Argv: []string{"install"}, Forge: true}}) ||
		plan.Lock != "forge-install" || plan.Timeout != LinkTimeout {
		t.Errorf("link: %+v %+v %v", plan, manual, err)
	}
	if lines := p.lines(plan); !reflect.DeepEqual(lines, []string{"forge install"}) {
		t.Errorf("lines %v", lines)
	}
	var unavailable *command.Unavailable
	if _, _, err := (planner{sys: System{GOOS: "linux"}, cat: cat}).link(); !errors.As(err, &unavailable) {
		t.Errorf("link without forge: %v", err)
	}
}
