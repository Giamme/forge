package launcher

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/browser"
)

// aRun is a run dir as forge makes one, and the page of the app that shows it.
func aRun(t *testing.T) (dir, page string) {
	t.Helper()
	dir = t.TempDir()
	for name, text := range map[string]string{"tasks.tsv": "id\n", "repo": "/home/dev/code/app\n"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	real, err := filepath.EvalSymlinks(dir)
	if err != nil {
		t.Fatal(err)
	}
	return dir, "#/runs/" + RunKey(real)
}

// showing has the app's window open, and tells which links it was given.
func showing(t *testing.T, o *Options) *[]string {
	t.Helper()
	t.Setenv("FORGE_DASH_WINDOW", o.Self)
	t.Setenv("FORGE_DASH_BROWSER", "")
	var links []string
	was := showOpen
	showOpen = func(_, link string) bool {
		links = append(links, link)
		return true
	}
	t.Cleanup(func() { showOpen = was })
	o.Browser = true
	return &links
}

// What a run prints is kept in the session of the agent that started it, and the link opens the app for whoever has it.
func TestShowTellsTheLinkOnlyWhereNoWindowOpens(t *testing.T) {
	o, stdout, stderr := testOptions(t, "build-1")
	dir, page := aRun(t)
	o.Dir = dir
	links := showing(t, &o)
	if code := Show(o); code != ExitOK || stdout.String() != "forge dash: the run is open in the app\n" || stderr.Len() > 0 {
		t.Fatalf("exit %d, printed %q, %s", code, stdout, stderr)
	}
	token := ReadState(o.StateDir).Token
	if len(*links) != 1 || !strings.HasSuffix((*links)[0], token+page) {
		t.Fatalf("the window was given %d links, and not the run's", len(*links))
	}

	missing := errors.New("there is none")
	nothing := browser.Machine{
		OS: "linux", Home: t.TempDir(),
		Getenv: func(string) string { return "" }, Exists: func(string) bool { return false },
		LookPath: func(string) (string, error) { return "", missing }, Resolve: func(string) (string, error) { return "", missing },
		Query: func(string, ...string) (string, error) { return "", missing }, Start: func([]string, bool) error { return missing },
	}
	for name, change := range map[string]func(o *Options){
		"no display": func(o *Options) { o.Browser = false },
		"no browser": func(o *Options) { o.Machine = &nothing },
	} {
		tried := o
		change(&tried)
		stdout.Reset()
		if code := Show(tried); code != ExitOK || !strings.HasSuffix(stdout.String(), token+page+"\n") {
			t.Errorf("%s: exit %d, and the link was not printed", name, code)
		}
	}
	if len(*links) != 1 {
		t.Errorf("a window was shown %d times", len(*links))
	}
}

// Nobody is there to be asked what may end, and the app lists the run whatever its build, its mode or its forge.
func TestShowLeavesTheRunningAppAsItIs(t *testing.T) {
	o, stdout, stderr := testOptions(t, "build-1")
	if code := Open(o); code != ExitOK {
		t.Fatalf("open: exit %d %s", code, stderr)
	}
	was := ReadState(o.StateDir)
	dir, _ := aRun(t)
	o.Dir, o.Build, o.ReadOnly, o.Forge = dir, "build-2", true, t.TempDir()
	links := showing(t, &o)
	stdout.Reset()
	if code := Show(o); code != ExitOK || len(*links) != 1 {
		t.Fatalf("exit %d, %d windows, %s", code, len(*links), stderr)
	}
	if now := ReadState(o.StateDir); now.PID != was.PID || now.Build != "build-1" {
		t.Fatalf("another app took its place: pid %d (%s), was %d", now.PID, now.Build, was.PID)
	}
}

// The window of an app that has the run's agent in one of its terminals stays where it is.
func TestShowInATerminalOfTheApp(t *testing.T) {
	o, stdout, stderr := testOptions(t, "build-1")
	o.Dir, _ = aRun(t)
	o.Inside = true
	links := showing(t, &o)
	for i, want := range []string{"forge dash: the run is open in the app\n", "forge dash: the run is in the app, under Runs\n"} {
		stdout.Reset()
		if code := Show(o); code != ExitOK || stdout.String() != want { // first there is no app: the terminal's own went away
			t.Fatalf("%d: exit %d, printed %q, %s", i, code, stdout, stderr)
		}
	}
	if len(*links) != 1 {
		t.Fatalf("%d windows, want the first one's", len(*links))
	}
}

func TestShowRefusesWhatIsNoRun(t *testing.T) {
	o, stdout, stderr := testOptions(t, "build-1")
	o.Dir = t.TempDir()
	if code := Show(o); code != ExitNotARun || stdout.Len() > 0 || !bytes.Contains(stderr.Bytes(), []byte("error: "+o.Dir)) {
		t.Fatalf("exit %d, printed %q, %s", code, stdout, stderr)
	}
	if ReadState(o.StateDir) != nil {
		t.Fatal("a refused show started the app")
	}
}
