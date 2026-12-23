package app

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/forgefind"
	"github.com/Giamme/forge/dash/internal/proc"
)

// mended is outputIn with a limit for programs that keep the output open after the command was ended.
func mended(ctx context.Context, f forgeReader, args ...string) error {
	cmd := exec.Command(f.program[0], append(slices.Clone(f.program[1:]), args...)...)
	cmd.Env = f.env
	var out, errs bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errs
	cmd.WaitDelay = 2 * time.Second
	proc.Group(cmd)
	proc.MSYSQuoting(cmd)
	if err := cmd.Start(); err != nil {
		return err
	}
	done := make(chan struct{})
	var err error
	go func() {
		err = cmd.Wait()
		close(done)
	}()
	select {
	case <-done:
		return err
	case <-ctx.Done():
	}
	proc.Stop(cmd, done, 2*time.Second)
	<-done
	return err
}

// TestLookGivenUp gives up `forge run chat list` after a while, a longer one each time, and says how long it took until
// the app was told that it is over.
func TestLookGivenUp(t *testing.T) {
	if os.Getenv("LOOK") == "" {
		t.Skip("a look, not a test")
	}
	root, err := filepath.Abs("../../..")
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("XDG_DATA_HOME", t.TempDir())
	reader, ok := newForgeReader(forgefind.Result{State: forgefind.Found, Root: root})
	if !ok {
		t.Fatal("no forge")
	}
	t.Log("runs", reader.program)
	for range 3 {
		start := time.Now()
		out, errs, err := reader.outputIn(context.Background(), time.Minute, "", "run", "chat", "list")
		t.Logf("let alone: %v, %v, %q, %q", time.Since(start).Round(time.Millisecond), err, strings.TrimSpace(out), errs)
	}
	ways := map[string]func(ctx context.Context){
		"as it is": func(ctx context.Context) { _, _, _ = reader.outputIn(ctx, time.Minute, "", "run", "chat", "list") },
		"mended":   func(ctx context.Context) { _ = mended(ctx, reader, "run", "chat", "list") },
	}
	for _, name := range []string{"as it is", "mended"} {
		run := ways[name]
		var mu sync.Mutex
		var wait sync.WaitGroup
		var took []time.Duration
		hung := 0
		seats := make(chan struct{}, 3)
		for i := range 120 {
			after := time.Duration(i*13) * time.Millisecond
			seats <- struct{}{}
			wait.Add(1)
			go func() {
				defer wait.Done()
				defer func() { <-seats }()
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				start := time.Now()
				time.AfterFunc(after, cancel)
				done := make(chan struct{})
				go func() {
					run(ctx)
					close(done)
				}()
				select {
				case <-done:
					mu.Lock()
					took = append(took, time.Since(start)-after)
					mu.Unlock()
				case <-time.After(after + 12*time.Second):
					mu.Lock()
					hung++
					mu.Unlock()
					t.Logf("%s: given up after %v, and 12 s later the app still waits for it", name, after)
				}
			}()
		}
		wait.Wait()
		slices.Sort(took)
		if len(took) > 0 {
			t.Logf("%s: %d of 120 never came back in 12 s; the others took %v at the median, %v at most", name, hung, took[len(took)/2].Round(time.Millisecond), took[len(took)-1].Round(time.Millisecond))
		}
		if runtime.GOOS == "windows" {
			left, _ := exec.Command("powershell", "-NoProfile", "-Command", "Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'bash|python|^sh|dirname|env|cat|cygpath|readlink' } | Select-Object ProcessId,ParentProcessId,Name,CreationDate,CommandLine | Format-Table -AutoSize | Out-String -Width 230").CombinedOutput()
			t.Logf("what is left:\n%s", left)
		}
	}
}
