package harness

import (
	"context"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

// Somebody installs, updates and removes harnesses in a terminal while the app is open. What the app itself is at work on it leaves
// alone until that is over.
func TestAHarnessThatChangesInATerminalIsSeen(t *testing.T) {
	var changing atomic.Bool
	r := newRig(t, func(o *Options) {
		o.Look = 5 * time.Millisecond
		o.Changing = func(id string) bool { return id == "codex" && changing.Load() }
	})
	ctx, cancel := context.WithCancel(context.Background())
	over := make(chan struct{})
	go func() { r.m.Run(ctx); close(over) }()
	defer func() { cancel(); <-over }()
	sees := func(id, want string) {
		t.Helper()
		said := ""
		for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(5 * time.Millisecond) {
			found, _ := r.m.found(id)
			if said = found.State + " " + found.Version; said == want {
				time.Sleep(20 * time.Millisecond) // the clock of a file system may not be faster
				return
			}
		}
		t.Fatalf("the app says that %s is %q, want %q", id, said, want)
	}
	codex := filepath.Join(r.home, "npm", "lib", "node_modules", "@openai", "codex")
	update := func(version string) { // as npm does it: the folder is a new one, and its files may be as old as before
		t.Helper()
		r.install("codex", "codex-cli "+version)
		if err := os.RemoveAll(codex); err != nil {
			t.Fatal(err)
		}
		script := program(t, filepath.Join(codex, "bin", "codex.js"), "")
		if err := os.Chtimes(script, time.Unix(500_000_000, 0), time.Unix(500_000_000, 0)); err != nil {
			t.Fatal(err)
		}
	}

	sees("codex", Ready+" 0.178.0")
	sees("grok", Missing+" ")
	r.install("grok", "grok 1.2.3")
	grok := program(t, filepath.Join(r.home, ".local", "bin", "grok"), "")
	sees("grok", Ready+" 1.2.3")
	update("0.180.0")
	sees("codex", Ready+" 0.180.0")
	update("0.181.0")
	sees("codex", Ready+" 0.181.0")
	if err := os.Remove(grok); err != nil {
		t.Fatal(err)
	}
	sees("grok", Missing+" ")

	told := r.count(Topic)
	time.Sleep(100 * time.Millisecond)
	if now := r.count(Topic); now != told {
		t.Errorf("nothing changed, and it was told %d times", now-told)
	}

	changing.Store(true)
	update("0.182.0")
	time.Sleep(100 * time.Millisecond)
	sees("codex", Ready+" 0.181.0")
	changing.Store(false)
	sees("codex", Ready+" 0.182.0")
}
