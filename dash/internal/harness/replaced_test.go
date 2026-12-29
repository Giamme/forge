package harness

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
)

// The test binary is also the npm that an update runs: with FAKE_NPM set, a prefix with forge 0.50 in it, it puts 0.51 there as far
// as its download, and stands still.
func TestMain(m *testing.M) {
	if prefix := os.Getenv("FAKE_NPM"); prefix != "" {
		n := npmAt(prefix, os.Getenv("FAKE_NPM_GOOS"))
		n.until(halfUnpacked)
		open, err := os.Create(filepath.Join(n.folder, "being-written"))
		if err != nil {
			panic(err)
		}
		defer open.Close()
		time.Sleep(time.Minute)
	}
	os.Exit(m.Run())
}

// npm is npm's global folder with forge 0.50 in it, and what npm does to bring 0.51 there, step by step.
type npm struct {
	folder string
	links  string
	names  []string // under which npm has forge's program there
}

// How far npm came with 0.51 before it was cut off.
const (
	notBegun = iota
	oldAside
	halfUnpacked
	unpacked
	linked
	halfDeleted
	finished
)

func npmAt(prefix, goos string) npm {
	n := npm{names: []string{"forge"}}
	n.folder, n.links = npmPlaces(Install{ID: "npm", Package: "@giamme/forge", Prefix: prefix}, goos)
	if goos == "windows" {
		n.names = []string{"forge", "forge.cmd", "forge.ps1"}
	}
	return n
}

func lay(path, text string) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		panic(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o755); err != nil {
		panic(err)
	}
}

// put lays a version of forge into its place. The links are plain files here, as they are on Windows, and say whose they are.
func (n npm) put(version string) {
	lay(filepath.Join(n.folder, "VERSION"), version)
	lay(filepath.Join(n.folder, "ui", "forge_ui", "__init__.py"), "")
	lay(filepath.Join(n.folder, "forge"), "forge "+version)
	lay(filepath.Join(n.folder, "package.json"), `{"name": "@giamme/forge", "version": "`+version+`.0", "bin": {"forge": "forge"}}`)
}

func (n npm) link(version string) {
	for _, name := range n.names {
		lay(filepath.Join(n.links, name), version)
	}
}

func (n npm) old() string { return filepath.Join(filepath.Dir(n.folder), ".forge-r73D0nth") }

func (n npm) until(step int) {
	must := func(err error) {
		if err != nil {
			panic(err)
		}
	}
	if step >= oldAside {
		must(os.Rename(n.folder, n.old()))
		for _, name := range n.names {
			must(os.Rename(filepath.Join(n.links, name), filepath.Join(n.links, "."+name+"-QmFzZTY0")))
		}
	}
	if step >= halfUnpacked {
		lay(filepath.Join(n.folder, "VERSION"), "0.51")
	}
	if step >= unpacked {
		n.put("0.51")
	}
	if step >= linked {
		n.link("0.51")
	}
	if step >= halfDeleted {
		for _, name := range n.names {
			must(os.Remove(filepath.Join(n.links, "."+name+"-QmFzZTY0")))
		}
		must(os.RemoveAll(filepath.Join(n.old(), "ui")))
	}
	if step >= finished {
		must(os.RemoveAll(n.old()))
	}
}

// stands is the version that is in the place and that the links lead to, "" when they are not one and the same.
func (n npm) stands(t *testing.T) string {
	t.Helper()
	version, _ := os.ReadFile(filepath.Join(n.folder, "VERSION"))
	for _, path := range []string{filepath.Join(n.folder, "forge"), filepath.Join(n.folder, "package.json")} {
		if data, err := os.ReadFile(path); err != nil || !strings.Contains(string(data), string(version)) {
			t.Errorf("%s says %q %v, and VERSION %q", path, data, err, version)
			return ""
		}
	}
	for _, name := range n.names {
		if data, err := os.ReadFile(filepath.Join(n.links, name)); err != nil || string(data) != string(version) {
			t.Errorf("%s is of %q %v, and forge is %q", name, data, err, version)
			return ""
		}
	}
	for _, dir := range []string{filepath.Dir(n.folder), n.links} {
		entries, _ := os.ReadDir(dir)
		for _, entry := range entries {
			if strings.HasPrefix(entry.Name(), ".") {
				t.Errorf("%s is left in %s: the next update stumbles over it", entry.Name(), dir)
			}
		}
	}
	return string(version)
}

// newNPM is one with forge 0.50, and the guard of an update of it.
func newNPM(t *testing.T, goos string) (npm, *guard) {
	n := npmAt(t.TempDir(), goos)
	n.put("0.50")
	n.link("0.50")
	return n, &guard{note: replaced{Harness: ForgeID, Version: "0.50", Folder: n.folder, Links: n.links}, file: replacedFile(t.TempDir(), ForgeID)}
}

var cuts = []struct {
	name  string
	step  int
	want  string
	again bool // the old one is taken back
}{
	{"before npm touched anything", notBegun, "0.50", false},
	{"with the old one aside", oldAside, "0.50", true},
	{"in the download", halfUnpacked, "0.50", true},
	{"before the programs have their names", unpacked, "0.50", true},
	{"before the old one is deleted", linked, "0.50", true},
	{"while the old one is deleted", halfDeleted, "0.51", false},
	{"once all is done", finished, "0.51", false},
}

func TestNpmCutOffAtAnyPointLeavesAForgeThatWorks(t *testing.T) {
	for _, goos := range []string{"linux", "windows"} {
		for _, cut := range cuts {
			t.Run(goos+" "+cut.name, func(t *testing.T) {
				n, guard := newNPM(t, goos)
				guard.Begins()
				guard.Runs(os.Getpid())
				n.until(cut.step)
				said := guard.Ends(false)
				if got := n.stands(t); got != cut.want {
					t.Errorf("forge is %q, want %q", got, cut.want)
				}
				if want := map[int]string{notBegun: "0.50 is as it was", halfDeleted: "", finished: ""}[cut.step]; said != want &&
					(!cut.again || said != "0.50 is back in its place") {
					t.Errorf("it says %q", said)
				}
				if _, err := os.Stat(guard.file.Path); err == nil {
					t.Error("the note is still there")
				}
			})
		}
	}
}

func TestWhatWasCutOffWithTheAppIsTakenBackAsItStarts(t *testing.T) {
	now := time.UnixMilli(1_700_000_000_000)
	for _, cut := range cuts {
		t.Run(cut.name, func(t *testing.T) {
			n, guard := newNPM(t, "linux")
			state := filepath.Dir(guard.file.Path)
			lay(filepath.Join(state, "replaced-codex.json"), "half a no") // the computer went off as it was written
			guard.Begins()
			n.until(cut.step)
			back := TakeBack(state, now)
			if got := n.stands(t); got != cut.want {
				t.Errorf("forge is %q, want %q", got, cut.want)
			}
			var want []Record
			if cut.again {
				want = []Record{{At: now.UnixMilli(), Harness: ForgeID, Action: "update", From: "0.50", To: "0.50", Result: command.Stopped,
					Detail: "it was cut off"}}
			}
			if !reflect.DeepEqual(back, want) {
				t.Errorf("it took back %+v, want %+v", back, want)
			}
			if left, _ := os.ReadDir(state); len(left) > 0 {
				t.Errorf("%v is still in the state folder", left)
			}
		})
	}
}

func TestTakingBackCanBeCutOffToo(t *testing.T) {
	n, guard := newNPM(t, "linux")
	guard.Begins()
	n.until(halfUnpacked)
	// The links come first, then the half new folder goes.
	if err := os.Rename(filepath.Join(n.links, ".forge-QmFzZTY0"), filepath.Join(n.links, "forge")); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(n.folder); err != nil {
		t.Fatal(err)
	}
	if back := TakeBack(filepath.Dir(guard.file.Path), time.Now()); len(back) != 1 || n.stands(t) != "0.50" {
		t.Errorf("it took back %+v, want 0.50", back)
	}
}

func TestNpmIsKnownByItsProgram(t *testing.T) {
	for program, want := range map[string]bool{
		"/home/ada/.nvm/versions/node/v24.13.0/bin/node": true,
		"/usr/bin/nodejs":                         true,
		"npm install -g @giamme/forge@0.51":       true,
		`C:\Windows\System32\cmd.exe`:             true,
		`C:\Program Files\nodejs\node.exe`:        true,
		"":                                        false,
		"/usr/sbin/cron":                          false,
		`C:\Program Files\nodejs\other.exe`:       false,
		"/home/ada/.nvm/versions/node/v24/bin/yo": false,
	} {
		if got := npmProgram.MatchString(program); got != want {
			t.Errorf("%q is npm: %t, want %t", program, got, want)
		}
	}
}

func TestAnNpmThatIsStillAtItIsLeftAlone(t *testing.T) {
	is, grace := isNPM, npmGrace
	isNPM, npmGrace = func(pid int) bool { return pid == os.Getpid() }, 10*time.Millisecond
	t.Cleanup(func() { isNPM, npmGrace = is, grace })
	n, guard := newNPM(t, "linux")
	guard.Begins()
	guard.Runs(os.Getpid())
	n.until(halfUnpacked)
	if back := TakeBack(filepath.Dir(guard.file.Path), time.Now()); back != nil {
		t.Errorf("it took back %+v under an npm at work", back)
	}
	if _, err := os.Stat(n.old()); err != nil {
		t.Errorf("the old one: %v", err)
	}
	if _, err := os.Stat(guard.file.Path); err != nil {
		t.Errorf("the note for the next start: %v", err)
	}
}

func TestWhatAnEarlierInstallLeftIsNotInTheWay(t *testing.T) {
	n, guard := newNPM(t, "linux")
	n.until(halfDeleted) // somebody's own update in a terminal, whose window they closed
	guard.note.Version = "0.51"
	guard.Begins()
	if got := n.stands(t); got != "0.51" {
		t.Errorf("forge is %q, want 0.51", got)
	}
	if want := contentOf(n.folder); guard.note.Had != want || want.Files != 4 {
		t.Errorf("the note has %+v, want %+v of the one that is there", guard.note.Had, want)
	}
}

func TestAnUpdateThatEndsWithTheAppLeavesTheOldForge(t *testing.T) {
	const goos = "windows" // with all the names that npm gives a program there
	prefix := t.TempDir()
	n := npmAt(prefix, goos)
	n.put("0.50")
	n.link("0.50")
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	guard := &guard{note: replaced{Harness: ForgeID, Version: "0.50", Folder: n.folder, Links: n.links}, file: replacedFile(t.TempDir(), ForgeID)}
	runner := command.New(command.Options{Env: os.Environ(), Harnesses: onePlan{Steps: []command.Step{{Argv: []string{exe}, Line: "npm install",
		Env: []string{"FAKE_NPM=" + prefix, "FAKE_NPM_GOOS=" + goos}, Guard: guard}}, Timeout: time.Minute}, Publish: func(string, any) {}, Forget: func(string) {}})
	update, err := runner.Prepare(context.Background(), []byte(`{"kind":"harness.update","harness":"forge"}`))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := runner.Start(update.ID); err != nil {
		t.Fatal(err)
	}
	for deadline := time.Now().Add(20 * time.Second); !isFile(filepath.Join(n.folder, "being-written")); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the update did not come to its download")
		}
	}
	runner.Close()
	if got := n.stands(t); got != "0.50" {
		t.Errorf("forge is %q, want 0.50", got)
	}
	if end, _ := runner.Get(update.ID); end.Detail != "the app stopped while it ran; 0.50 is back in its place" {
		t.Errorf("the end says %q", end.Detail)
	}
}

// onePlan answers every request with itself.
type onePlan command.Plan

func (p onePlan) Plan(string, string, string) (command.Plan, error) { return command.Plan(p), nil }
func (p onePlan) InUse(context.Context, string) ([]string, error)   { return nil, nil }
func (p onePlan) Ended(string, string, command.State)               {}

func TestTheHistoryNamesWhatNpmSaidAndNotWhereItsLogIs(t *testing.T) {
	reason := "npm error request to https://registry.npmjs.org/@giamme%2fforge failed, reason: getaddrinfo ENOTFOUND registry.npmjs.org"
	for name, printed := range map[string]string{
		"npm 10":   reason + "\nnpm error A complete log of this run can be found in: /home/ada/.npm/_logs/2026-12-29T10_20_11_123Z-debug-0.log\n",
		"npm 8":    reason + "\n\nnpm ERR! A complete log of this run can be found in:\nnpm ERR!     /home/ada/.npm/_logs/2026-12-29T10_20_11_123Z-debug-0.log\n",
		"one line": reason + "\n",
	} {
		exit := 1
		failed := command.State{State: command.Failed, Exit: &exit, Detail: "0.50 is as it was", Output: []command.Segment{{Stream: "err", Text: printed}}}
		if got := failure(failed); got != firstLine(reason) {
			t.Errorf("%s: the history says %q, want %q", name, got, firstLine(reason))
		}
	}
}

func TestOnlyWhatNpmReplacesIsLookedAfter(t *testing.T) {
	guards := func(plan command.Plan, err error) (lines []string) {
		if err != nil {
			t.Fatal(err)
		}
		for _, step := range plan.Steps {
			if _, looks := step.Guard.(*guard); looks {
				lines = append(lines, step.Line)
			}
		}
		return lines
	}
	f := newForgeRig(t, npmRoot, downloaded, nil)
	f.look(true)
	if got := guards(f.m.Plan("harness.update", ForgeID, "")); !reflect.DeepEqual(got, []string{"npm install -g @giamme/forge@0.25"}) {
		t.Errorf("of Forge's update it looks after %q", got)
	}
	if got := guards(f.m.Plan("harness.update", "codex", "")); !reflect.DeepEqual(got, []string{"npm install -g @openai/codex@latest"}) {
		t.Errorf("of codex' update it looks after %q", got)
	}
	if got := guards(f.m.Plan("harness.update", "claude", "")); got != nil { // it brings its own updates
		t.Errorf("of claude's update it looks after %q", got)
	}
	// Somebody's own link to a checkout, as npm link makes one: npm takes the link away, and not what it leads to.
	codex := filepath.Join(f.home, "npm", "lib", "node_modules", "@openai", "codex")
	if err := os.Rename(codex, filepath.Join(f.home, "codex")); err != nil {
		t.Fatal(err)
	}
	link(t, filepath.Join(f.home, "codex"), codex)
	if got := guards(f.m.Plan("harness.update", "codex", "")); got != nil {
		t.Errorf("of a linked codex it looks after %q", got)
	}
}
