package cli

import (
	"bytes"
	"io"
	"os"
	"strings"
	"testing"
)

func TestEveryCommandAnswersHelp(t *testing.T) {
	for _, args := range [][]string{{"--help"}, {"open", "--help"}, {"stop", "-h"}, {"theme", "check", "--help"}, {"serve", "--help"}} {
		var out, errs bytes.Buffer
		if code := Main(args, &out, &errs); code != 0 || errs.Len() != 0 {
			t.Errorf("%q: exit %d, %q", args, code, errs.String())
		}
		if strings.Contains(out.String(), `\n`) {
			t.Errorf("%q: a literal \\n in the help: %q", args, out.String())
		}
		want := "usage: forge dash"
		if args[0] == "serve" {
			want = "usage: forge-dash serve"
		}
		if !strings.HasPrefix(out.String(), want) {
			t.Errorf("%q: %q", args, out.String())
		}
	}
}

func TestTheIconsOptionsThatDoNotGoTogether(t *testing.T) {
	for _, args := range [][]string{{"icon", "--once", "--remove"}, {"icon", "here"}, {"icon", "--away"}, {"open", "--keep", "--force"}} {
		var out, errs bytes.Buffer
		if code := Main(args, &out, &errs); code != 2 || errs.Len() == 0 {
			t.Errorf("%q: exit %d, %q", args, code, errs.String())
		}
	}
}

func TestNobodyIsAskedWithoutATerminal(t *testing.T) {
	null, err := os.Open(os.DevNull) // a desktop shortcut's input, and a device, as a terminal is
	if err != nil {
		t.Fatal(err)
	}
	defer null.Close()
	file, err := os.CreateTemp(t.TempDir(), "answers")
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	for _, in := range []*os.File{null, file} {
		if asker(in, io.Discard) != nil {
			t.Errorf("%s: a question goes to nobody", in.Name())
		}
	}
}

// An agent can start the app, to show a run in it. What is started from the app then is not that agent's.
func TestTheAppBelongsToNoAgentsSession(t *testing.T) {
	const kept = "CLAUDE_CONFIG_DIR" // where the person keeps their sessions, and nothing of any one
	names := []string{"CLAUDECODE", "CLAUDE_CODE_SESSION_ID", "CODEX_CI", "CODEX_THREAD_ID", "FORGE_DASH_TERMINAL"}
	for _, name := range append(names, kept) {
		t.Setenv(name, "x")
	}
	leaveSession()
	for _, name := range names {
		if value, ok := os.LookupEnv(name); ok {
			t.Errorf("%s is still %q", name, value)
		}
	}
	if os.Getenv(kept) != "x" {
		t.Errorf("%s is gone", kept)
	}
}
