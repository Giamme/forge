package launcher

import (
	"errors"
	"net"
	"os"
	"os/exec"
	"strings"
	"testing"
)

// away is the record of an app that is open outside of an agent's sandbox, as a command in there finds it: its number is nobody's in
// there, and nothing answers at its address.
func away(t *testing.T, o Options) State {
	t.Helper()
	gone := exec.Command(o.Self, "-test.run=^$")
	nobody, err := net.Listen("tcp", "127.0.0.1:0")
	if err := errors.Join(err, gone.Run(), os.MkdirAll(o.StateDir, 0o700)); err != nil {
		t.Fatal(err)
	}
	port := nobody.Addr().(*net.TCPAddr).Port
	nobody.Close()
	state := State{PID: gone.Process.Pid, Port: port, Build: "build-1", Token: "secret"}
	if err := WriteState(o.StateDir, &state); err != nil {
		t.Fatal(err)
	}
	return state
}

// An app that started in there would end with the command, and its record would take the place of the open app's.
func TestFromAnAgentsSandboxTheAppIsLeftAlone(t *testing.T) {
	o, stdout, stderr := testOptions(t, "build-1")
	o.Sandbox = "Codex's sandbox"
	o.Dir, _ = aRun(t)
	links := showing(t, &o)
	was := away(t, o)
	refused := func(command string) string {
		return "forge dash: error: `forge dash " + command + "` does not work in Codex's sandbox. Run it outside of the sandbox.\n"
	}
	asJSON := o
	asJSON.JSON = true
	for name, c := range map[string]struct {
		command     func(Options) int
		o           Options
		code        int
		says, warns string
	}{
		"open": {Open, o, ExitState, "", refused("open")},
		"stop": {Stop, o, ExitState, "", refused("stop")},
		"show": {Show, o, ExitOK, "forge dash: the app cannot be reached from Codex's sandbox; `forge dash open` outside of it has the run, under Runs\n", ""},
		"status": {Status, o, ExitNotRunning,
			"forge dash: the app cannot be reached from Codex's sandbox; `forge dash status` outside of it tells whether it runs\n", ""},
		"status --json": {Status, asJSON, ExitNotRunning, `{"running":false,"sandbox":"Codex's sandbox"}` + "\n", ""},
	} {
		stdout.Reset()
		stderr.Reset()
		if code := c.command(c.o); code != c.code || stdout.String() != c.says || stderr.String() != c.warns {
			t.Errorf("%s: exit %d, printed %q and %q", name, code, stdout, stderr)
		}
		if now := ReadState(o.StateDir); now == nil || *now != was {
			t.Fatalf("%s: the record of the open app is %+v, was %+v", name, now, was)
		}
	}
	if len(*links) > 0 {
		t.Errorf("%d windows opened", len(*links))
	}
}

// Where the network is open in there, the app answers.
func TestFromAnAgentsSandboxTheOpenAppIsUsedWhereItAnswers(t *testing.T) {
	o, stdout, stderr := testOptions(t, "build-1")
	dir, page := aRun(t)
	if code := Open(o); code != ExitOK {
		t.Fatalf("open: exit %d %s", code, stderr)
	}
	was := *ReadState(o.StateDir)
	o.Sandbox, o.Dir, o.Build, o.ReadOnly = "Claude Code's sandbox", dir, "build-2", true
	links := showing(t, &o)
	for name, c := range map[string]struct {
		command func(Options) int
		code    int
		says    string
	}{
		"open":   {Open, ExitOK, was.Token + page + "\n"},
		"show":   {Show, ExitOK, "forge dash: the run is in the app, under Runs\n"},
		"status": {Status, ExitOK, "`forge dash open` prints its link\n"},
		"stop":   {Stop, ExitState, ""},
	} {
		stdout.Reset()
		if code := c.command(o); code != c.code || !strings.HasSuffix(stdout.String(), c.says) {
			t.Errorf("%s: exit %d, and its answer is another one", name, code)
		}
		if now := ReadState(o.StateDir); now == nil || *now != was {
			t.Fatalf("%s: another app took its place", name)
		}
	}
	if len(*links) > 0 {
		t.Errorf("%d windows opened", len(*links))
	}
}

func TestFromAnAgentsSandboxNothingIsLeftWhereNoAppRan(t *testing.T) {
	o, stdout, stderr := testOptions(t, "build-1")
	o.Sandbox = "Codex's sandbox"
	for name, c := range map[string]struct {
		command func(Options) int
		code    int
		says    string
	}{
		"open":   {Open, ExitState, ""},
		"status": {Status, ExitNotRunning, "forge dash: not running\n"},
		"stop":   {Stop, ExitOK, "forge dash: not running\n"},
	} {
		stdout.Reset()
		if code := c.command(o); code != c.code || stdout.String() != c.says {
			t.Errorf("%s: exit %d, printed %q, %s", name, code, stdout, stderr)
		}
	}
	if _, err := os.Stat(o.StateDir); !os.IsNotExist(err) {
		t.Errorf("the folder of the app's record was made: %v", err)
	}
}
