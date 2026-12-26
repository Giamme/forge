package harness

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"sync/atomic"
	"testing"
	"time"
)

// watching runs the manager until the test is over.
func (r *rig) watching() {
	ctx, cancel := context.WithCancel(context.Background())
	over := make(chan struct{})
	go func() { r.m.Run(ctx); close(over) }()
	r.t.Cleanup(func() { cancel(); <-over })
}

// sees waits until the app says of a harness what is wanted.
func (r *rig) sees(want string, of func() string) {
	r.t.Helper()
	said := ""
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(5 * time.Millisecond) {
		if said = of(); said == want {
			time.Sleep(20 * time.Millisecond) // the clock of a file system may not be faster
			return
		}
	}
	r.t.Fatalf("the app says %q, want %q", said, want)
}

// is a harness's state and version.
func (r *rig) is(id string) func() string {
	return func() string {
		found, _ := r.m.found(id)
		return id + " " + found.State + " " + found.Version
	}
}

// quiet waits until the page is told nothing more of the harnesses, as nothing changes. It is told of a look as that begins, and
// again once what was found is kept on the disk, a moment after the app says so itself.
func (r *rig) quiet() {
	r.t.Helper()
	for range 50 {
		told := r.count(Topic)
		time.Sleep(100 * time.Millisecond)
		if r.count(Topic) == told {
			return
		}
	}
	r.t.Error("nothing changed, and the page was told of it again and again")
}

// byNPM puts a version of codex there as npm does it: the folder is a new one, its files may be as old as before, and a link that is
// right is left as it is.
func (r *rig) byNPM(version string) {
	r.t.Helper()
	r.install("codex", "codex-cli "+version)
	lib, bin := r.codex()
	if err := os.RemoveAll(lib); err != nil {
		r.t.Fatal(err)
	}
	script := program(r.t, filepath.Join(lib, "bin", "codex.js"), "")
	if err := os.Chtimes(script, time.Unix(500_000_000, 0), time.Unix(500_000_000, 0)); err != nil {
		r.t.Fatal(err)
	}
	if _, err := os.Lstat(bin); err != nil {
		link(r.t, script, bin)
	}
}

// withoutCodex takes codex away, as npm uninstall does.
func (r *rig) withoutCodex() {
	r.t.Helper()
	lib, bin := r.codex()
	if err := errors.Join(os.RemoveAll(lib), os.Remove(bin)); err != nil {
		r.t.Fatal(err)
	}
}

// codex is where npm has it: its folder, and the link to it.
func (r *rig) codex() (lib, bin string) {
	npm := filepath.Join(r.home, "npm")
	return filepath.Join(npm, "lib", "node_modules", "@openai", "codex"), filepath.Join(npm, "bin", "codex")
}

// Somebody installs, updates and removes harnesses in a terminal while the app is open. What the app itself is at work on it leaves
// alone until that is over.
func TestAHarnessThatChangesInATerminalIsSeen(t *testing.T) {
	var changing atomic.Bool
	r := newRig(t, func(o *Options) {
		o.Look = 5 * time.Millisecond
		o.Changing = func(id string) bool { return id == "codex" && changing.Load() }
	})
	r.set(ChecksSetting, "off")
	r.watching()

	r.sees("codex "+Ready+" 0.178.0", r.is("codex"))
	r.sees("grok "+Missing+" ", r.is("grok"))
	r.install("grok", "grok 1.2.3")
	grok := program(t, filepath.Join(r.home, ".local", "bin", "grok"), "")
	r.sees("grok "+Ready+" 1.2.3", r.is("grok"))
	r.byNPM("0.180.0")
	r.sees("codex "+Ready+" 0.180.0", r.is("codex"))
	r.byNPM("0.181.0")
	r.sees("codex "+Ready+" 0.181.0", r.is("codex"))
	if err := os.Remove(grok); err != nil {
		t.Fatal(err)
	}
	r.sees("grok "+Missing+" ", r.is("grok"))
	r.quiet()

	changing.Store(true)
	r.byNPM("0.182.0")
	time.Sleep(100 * time.Millisecond)
	r.sees("codex "+Ready+" 0.181.0", r.is("codex"))
	changing.Store(false)
	r.sees("codex "+Ready+" 0.182.0", r.is("codex"))

	if asked := r.channels.requests(); len(asked) != 0 {
		t.Errorf("the checks are off, and the network was asked: %v", asked)
	}
}

// A harness that has just come is asked for, it alone, and the daily check stays when it is.
func TestAHarnessThatHasJustComeIsAskedFor(t *testing.T) {
	r := newRig(t, func(o *Options) { o.Look = 5 * time.Millisecond })
	r.withoutCodex()
	r.watching()
	newest := func() string {
		report := r.m.Report()
		return report.Newest["codex"].State + " " + report.Newest["codex"].Version
	}
	r.sees("codex "+Missing+" ", r.is("codex"))
	r.sees(Current, func() string { return r.m.Report().Newest["claude"].State })
	checked := r.m.Report().LastCheck
	r.advance(time.Hour)

	r.byNPM("0.180.0")
	r.sees(Current+" 0.180.0", newest)
	r.channels.say("/npm/@openai%2Fcodex/latest", `{"version":"0.182.0"}`)
	r.byNPM("0.181.0") // newer than what was read
	r.sees(UpdateReady+" 0.182.0", newest)
	r.byNPM("0.182.0")
	r.sees(Current+" 0.182.0", newest)

	want := []string{"/npm/@anthropic-ai%2Fclaude-code/latest", "/npm/@openai%2Fcodex/latest", "/npm/@openai%2Fcodex/latest"}
	if asked := r.channels.requests(); !slices.Equal(asked, want) {
		t.Errorf("asked for %v, want %v", asked, want)
	}
	if now := r.m.Report().LastCheck; now != checked {
		t.Errorf("the check of all of them was at %d, and is said to have been at %d", checked, now)
	}
}
