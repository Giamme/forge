package server

import (
	"context"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/term"
)

// commandFixture is a server with a command runner whose "forge" prints the words it was given.
func commandFixture(t *testing.T, readOnly bool) (*fixture, *command.Log) {
	t.Helper()
	program := []string{"/bin/sh", "-c", `echo ran "$@"`, "forge"}
	if runtime.GOOS == "windows" {
		program = []string{"cmd.exe", "/d", "/c", "echo", "ran"}
	}
	log := command.OpenLog(filepath.Join(t.TempDir(), "commands.jsonl"))
	var f *fixture
	f = newFixture(t, nil, func(opts *Options) {
		opts.ReadOnly = readOnly
		opts.CommandLog = log
		opts.Commands = command.New(command.Options{
			Program: program, Shown: "forge", Dir: t.TempDir(), ReadOnly: readOnly, Log: log,
			Locate: func(_ context.Context, key string) (command.Run, error) {
				if key != "k1" {
					return command.Run{}, command.ErrNoRun
				}
				return command.Run{Key: "k1", Dir: "/runs/p1", Kind: "plan"}, nil
			},
			Publish: func(topic string, data any) { f.hub.Publish(topic, data) },
			Forget:  func(topic string) { f.hub.Forget(topic) },
		})
		t.Cleanup(opts.Commands.Close)
	})
	return f, log
}

func TestACommandIsShownThenRunOnConfirm(t *testing.T) {
	f, log := commandFixture(t, false)
	var prepared command.State
	f.json(t, "POST", "/app/commands", map[string]any{"kind": "control.drain", "run": "k1"}, 200, &prepared)
	if prepared.State != command.Prepared || prepared.Line != "forge control drain /runs/p1 --actor ui" || prepared.ReadOnly {
		t.Fatalf("prepared %+v", prepared)
	}
	if len(log.Recent()) != 0 {
		t.Fatal("preparing runs nothing")
	}
	var started command.State
	f.json(t, "POST", "/app/commands/"+prepared.ID+"/run", map[string]any{}, 202, &started)
	if started.State != command.Running && started.State != command.Done {
		t.Errorf("started %+v", started)
	}
	var done command.State
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		f.json(t, "GET", "/app/commands/"+prepared.ID, nil, 200, &done)
		if done.State == command.Done {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if done.State != command.Done || len(done.Output) == 0 || !strings.Contains(done.Output[0].Text, "ran control drain /runs/p1 --actor ui") {
		t.Fatalf("done %+v", done)
	}
	f.json(t, "POST", "/app/commands/"+prepared.ID+"/run", map[string]any{}, 409, nil) // confirmed twice
	var list struct {
		Commands []command.Entry `json:"commands"`
	}
	for {
		f.json(t, "GET", "/app/commands", nil, 200, &list)
		if len(list.Commands) > 0 || !time.Now().Before(deadline) {
			break
		}
		time.Sleep(20 * time.Millisecond) // the log has it a moment after the command says that it is done
	}
	if len(list.Commands) != 1 || list.Commands[0].Line != prepared.Line || list.Commands[0].State != command.Done {
		t.Errorf("the command log %+v", list.Commands)
	}
}

func TestReadOnlyRefusesARunSentStraightToTheServer(t *testing.T) {
	f, log := commandFixture(t, true)
	var prepared command.State
	f.json(t, "POST", "/app/commands", map[string]any{"kind": "control.stop", "run": "k1", "now": true}, 200, &prepared)
	if !prepared.ReadOnly || prepared.Copy != "forge control stop /runs/p1 --now --actor ui" {
		t.Fatalf("a read-only app still shows the command to copy: %+v", prepared)
	}
	f.json(t, "POST", "/app/commands/"+prepared.ID+"/run", map[string]any{}, 403, nil)
	time.Sleep(100 * time.Millisecond)
	if len(log.Recent()) != 0 {
		t.Error("nothing ran")
	}
	var state command.State
	f.json(t, "GET", "/app/commands/"+prepared.ID, nil, 200, &state)
	if state.State != command.Prepared {
		t.Errorf("state %s", state.State)
	}
}

// The read-only setting reaches the command runner, the terminals and the server while the app runs:
// on, every change is refused; off again, a command runs.
func TestTheReadOnlySettingRefusesEveryChangeWhileItIsOn(t *testing.T) {
	program := []string{"/bin/sh", "-c", `echo ran "$@"`, "forge"}
	if runtime.GOOS == "windows" {
		program = []string{"cmd.exe", "/d", "/c", "echo", "ran"}
	}
	log := command.OpenLog(filepath.Join(t.TempDir(), "commands.jsonl"))
	var f *fixture
	f = newFixture(t, nil, func(opts *Options) {
		settings := opts.Prefs
		locked := func() bool {
			on, _ := settings.Bool("app.read-only")
			return on
		}
		opts.Locked = locked
		opts.CommandLog = log
		opts.Commands = command.New(command.Options{
			Program: program, Shown: "forge", Dir: t.TempDir(), Locked: locked, Log: log,
			Locate: func(_ context.Context, key string) (command.Run, error) {
				return command.Run{Key: key, Dir: "/runs/p1", Kind: "plan"}, nil
			},
			Publish: func(topic string, data any) { f.hub.Publish(topic, data) },
			Forget:  func(topic string) { f.hub.Forget(topic) },
		})
		t.Cleanup(opts.Commands.Close)
		opts.Terminals = term.NewManager(term.Options{Locked: locked, Grace: 500 * time.Millisecond})
		t.Cleanup(opts.Terminals.CloseAll)
	})
	f.json(t, "PUT", "/app/prefs/app.read-only", true, 200, nil)
	var prepared command.State
	f.json(t, "POST", "/app/commands", map[string]any{"kind": "control.drain", "run": "k1"}, 200, &prepared)
	if !prepared.ReadOnly || prepared.Copy == "" {
		t.Fatalf("with the setting on, a command is shown to copy: %+v", prepared)
	}
	f.json(t, "POST", "/app/commands/"+prepared.ID+"/run", map[string]any{}, 403, nil)
	f.json(t, "POST", "/app/terminals", map[string]any{}, 403, nil)
	var list TerminalList
	f.json(t, "GET", "/app/terminals", nil, 200, &list)
	if !list.ReadOnly {
		t.Fatalf("the terminals do not say read-only: %+v", list)
	}
	if len(log.Recent()) != 0 {
		t.Fatal("nothing ran")
	}

	f.json(t, "PUT", "/app/prefs/app.read-only", false, 200, nil)
	var again command.State
	f.json(t, "POST", "/app/commands", map[string]any{"kind": "control.drain", "run": "k1"}, 200, &again)
	if again.ReadOnly {
		t.Fatalf("with the setting off, the command can run: %+v", again)
	}
	f.json(t, "POST", "/app/commands/"+again.ID+"/run", map[string]any{}, 202, nil)
}

func TestACommandRequestIsChecked(t *testing.T) {
	f, _ := commandFixture(t, false)
	f.json(t, "POST", "/app/commands", map[string]any{"kind": "control.drain", "run": "k1", "task": "t1"}, 400, nil)
	f.json(t, "POST", "/app/commands", map[string]any{"kind": "shell", "run": "k1"}, 400, nil)
	f.json(t, "POST", "/app/commands", map[string]any{"kind": "control.drain", "run": "gone"}, 404, nil)
	f.json(t, "POST", "/app/commands", map[string]any{"kind": "runs.rm", "run": "k1"}, 409, nil) // no dry run yet
	f.json(t, "POST", "/app/commands/0123456789abcdef/run", map[string]any{}, 404, nil)
	f.json(t, "GET", "/app/commands/0123456789abcdef", nil, 404, nil)
	response := f.do(t, "POST", "/app/commands", map[string]string{"Cookie": f.cookie(), "Content-Type": "text/plain"},
		`{"kind":"control.drain","run":"k1"}`)
	if response.StatusCode != 415 {
		t.Errorf("a form post: %d", response.StatusCode)
	}
}
