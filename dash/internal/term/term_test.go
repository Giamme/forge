package term

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/proc"
)

const wait = 20 * time.Second // CI machines are slow, Windows' most of all

// testEnv is the test's environment with a plain prompt, and a variable from another terminal.
func testEnv() []string {
	return append(os.Environ(), "PS1=$ ", "ENV=", "TMUX=/tmp/tmux-1000/default,1,0")
}

func newTestManager(t *testing.T, opts Options) *Manager {
	t.Helper()
	if opts.Env == nil {
		opts.Env = testEnv()
	}
	if opts.Grace == 0 {
		opts.Grace = 500 * time.Millisecond
	}
	m := NewManager(opts)
	t.Cleanup(m.CloseAll)
	return m
}

// shell is a command for an interactive shell.
func shell() []string {
	if runtime.GOOS == "windows" {
		return []string{"cmd.exe", "/d", "/q"}
	}
	return []string{"/bin/sh"}
}

// script runs a line of the system's shell.
func script(unix, windows string) []string {
	if runtime.GOOS == "windows" {
		return []string{"cmd.exe", "/d", "/c", windows}
	}
	return []string{"/bin/sh", "-c", unix}
}

// say is a line that prints word with something the shell adds, and what it prints: the echo of
// the typed line alone does not match.
func say(word string) (string, string) {
	if runtime.GOOS == "windows" {
		return "echo " + word + "-%OS%\r\n", word + "-Windows_NT"
	}
	return "echo " + word + "-$((40+2))\n", word + "-42"
}

// page reads an attachment as a page would, and keeps what it got.
type page struct {
	t       *testing.T
	a       *Attachment
	buf     []byte
	out     bytes.Buffer
	exit    *int
	resets  []int64
	state   string // what the last start (Attach, a reset) said the program had set before
	answers []bool // what Answer events said, in order
	closed  bool
	slow    time.Duration // a pause before each ack: a page that draws slowly
}

func attach(t *testing.T, s *Session, from int64) (*page, int64) {
	t.Helper()
	a, offset, state := s.Attach(from, false)
	t.Cleanup(a.Detach)
	return &page{t: t, a: a, buf: make([]byte, MaxFrame), state: state}, offset
}

// next takes one event; false when none came in time.
func (p *page) next(timeout time.Duration) bool {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	event, err := p.a.Next(ctx, p.buf)
	if err != nil {
		return false
	}
	switch event.Kind {
	case Output:
		p.out.Write(event.Data)
		if p.slow > 0 {
			time.Sleep(p.slow)
		}
		p.a.Ack(event.Offset + int64(len(event.Data)))
	case Reset:
		p.resets = append(p.resets, event.Offset)
		p.state = event.State
		p.out.Reset()
	case Exit:
		code := event.Code
		p.exit = &code
	case Closed:
		p.closed = true
	case Answer:
		p.answers = append(p.answers, event.On)
	}
	return true
}

// until reads until done says so, and fails the test when that takes too long.
func (p *page) until(what string, done func() bool) {
	p.t.Helper()
	deadline := time.Now().Add(wait)
	for !done() {
		if time.Now().After(deadline) {
			p.t.Fatalf("no %s in time; the page has %q", what, tail(p.out.String()))
		}
		p.next(time.Until(deadline))
	}
}

func (p *page) waitFor(text string) {
	p.t.Helper()
	// A line editor that wraps a long line on its own (macOS's bash 3.2) writes " \r" where it wraps.
	p.until(text, func() bool { return strings.Contains(strings.ReplaceAll(p.out.String(), " \r", ""), text) })
}

func (p *page) waitExit() int {
	p.t.Helper()
	p.until("exit", func() bool { return p.exit != nil })
	return *p.exit
}

func tail(text string) string {
	if len(text) > 400 {
		return "…" + text[len(text)-400:]
	}
	return text
}

func open(t *testing.T, m *Manager, req OpenRequest) *Session {
	t.Helper()
	info, err := m.Open(req)
	if err != nil {
		t.Fatalf("open %v: %v", req.Command, err)
	}
	s, ok := m.Get(info.ID)
	if !ok {
		t.Fatalf("session %s is not listed", info.ID)
	}
	return s
}

func typeIn(t *testing.T, s *Session, text string) {
	t.Helper()
	if err := s.Write([]byte(text)); err != nil {
		t.Fatalf("write %q: %v", text, err)
	}
}

func TestASessionTakesInputAndShowsOutput(t *testing.T) {
	var changes [][]Info
	var mu sync.Mutex
	m := newTestManager(t, Options{OnChange: func(list []Info) {
		mu.Lock()
		changes = append(changes, list)
		mu.Unlock()
	}})
	command := shell()
	s := open(t, m, OpenRequest{Command: command, Cols: 90, Rows: 30, Opener: "you"})
	p, offset := attach(t, s, -1)
	if offset != 0 {
		t.Fatalf("a new session's output starts at %d", offset)
	}
	line, printed := say("forge-says")
	typeIn(t, s, line)
	p.waitFor(printed)

	info := s.Info()
	if !info.Running || info.ExitCode != nil || info.Pid <= 0 || info.Opener != "you" || info.Attached != 1 {
		t.Fatalf("info %+v", info)
	}
	if info.Cols != 90 || info.Rows != 30 || info.Title == "" || info.Dir == "" {
		t.Fatalf("size, title or folder: %+v", info)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(changes) == 0 || len(changes[len(changes)-1]) != 1 {
		t.Fatalf("the list was not published: %v", changes)
	}
}

func TestAPageThatComesBackSeesTheOutputItMissed(t *testing.T) {
	m := newTestManager(t, Options{})
	command := shell()
	s := open(t, m, OpenRequest{Command: command})
	first, _ := attach(t, s, -1)
	line, before := say("before-reload")
	typeIn(t, s, line)
	first.waitFor(before)
	first.a.Detach() // the page reloads

	line, away := say("while-away")
	typeIn(t, s, line)
	again, offset := attach(t, s, -1)
	if offset != 0 {
		t.Fatalf("replay starts at %d, want 0", offset)
	}
	again.waitFor(away)
	if !strings.Contains(again.out.String(), before) {
		t.Fatalf("the replay lacks the output from before the reload: %q", tail(again.out.String()))
	}

	// A page that had everything picks up where it stopped: no replay.
	s.mu.Lock()
	end := s.ring.end
	s.mu.Unlock()
	if _, from := attach(t, s, end); from != end {
		t.Fatalf("a page with everything starts at %d, want %d", from, end)
	}
	// An offset the session never had is not trusted: the page gets everything kept.
	if _, from := attach(t, s, end+1000); from != 0 {
		t.Fatalf("an unknown offset starts at %d, want 0", from)
	}
}

func TestTheExitComesAfterTheLastOutput(t *testing.T) {
	m := newTestManager(t, Options{})
	s := open(t, m, OpenRequest{Command: script("printf last-words; exit 3", "echo last-words& exit /b 3")})
	p, _ := attach(t, s, -1)
	if code := p.waitExit(); code != 3 {
		t.Fatalf("exit code %d, want 3", code)
	}
	if !strings.Contains(p.out.String(), "last-words") {
		t.Fatalf("the exit came before the output: %q", p.out.String())
	}
	info := s.Info()
	if info.Running || info.ExitCode == nil || *info.ExitCode != 3 || info.Ended == nil {
		t.Fatalf("info after the exit: %+v", info)
	}
	if err := s.Write([]byte("x")); !errors.Is(err, ErrEnded) {
		t.Fatalf("input after the exit: %v", err)
	}
	// A page that attaches after the exit gets the output, then the exit.
	late, _ := attach(t, s, -1)
	if code := late.waitExit(); code != 3 || !strings.Contains(late.out.String(), "last-words") {
		t.Fatalf("late page: code %d, output %q", code, late.out.String())
	}
}

func TestClosingASessionEndsItsProgram(t *testing.T) {
	m := newTestManager(t, Options{})
	command := shell()
	s := open(t, m, OpenRequest{Command: command})
	p, _ := attach(t, s, -1)
	pid := s.Info().Pid
	if !m.Close(s.ID()) {
		t.Fatal("close: not found")
	}
	if m.Close(s.ID()) {
		t.Fatal("a closed session closed again")
	}
	p.until("closed", func() bool { return p.closed })
	m.sweeps.Wait()
	if !proc.WaitGone(pid, 5*time.Second) {
		t.Fatalf("the program (%d) outlived its terminal", pid)
	}
	if _, ok := m.Get(s.ID()); ok || len(m.List()) != 0 {
		t.Fatal("a closed session is still listed")
	}
}

func TestStoppingTheAppEndsEverySession(t *testing.T) {
	m := newTestManager(t, Options{})
	command := shell()
	var pids []int
	for i := 0; i < 3; i++ {
		pids = append(pids, open(t, m, OpenRequest{Command: command}).Info().Pid)
	}
	m.CloseAll()
	for _, pid := range pids {
		if proc.Alive(pid) {
			t.Fatalf("%d outlived the app", pid)
		}
	}
	if _, err := m.Open(OpenRequest{Command: command}); !errors.Is(err, ErrClosing) {
		t.Fatalf("open after the app stopped: %v", err)
	}
}

func TestReadOnlyOpensNothing(t *testing.T) {
	m := newTestManager(t, Options{ReadOnly: true})
	if _, err := m.Open(OpenRequest{}); !errors.Is(err, ErrReadOnly) {
		t.Fatalf("open in read-only mode: %v", err)
	}
}

func TestTheReadOnlySettingRefusesSessionsWhileItIsOn(t *testing.T) {
	var locked atomic.Bool
	locked.Store(true)
	m := newTestManager(t, Options{Locked: locked.Load})
	if !m.ReadOnly() {
		t.Fatal("the setting is on, and the manager is not read-only")
	}
	if _, err := m.Open(OpenRequest{Command: shell()}); !errors.Is(err, ErrReadOnly) {
		t.Fatalf("open while the setting is on: %v", err)
	}
	locked.Store(false)
	if m.ReadOnly() {
		t.Fatal("the setting is off, and the manager is still read-only")
	}
	open(t, m, OpenRequest{Command: shell()})
}

func TestTheCapCountsSessionsAndAnEndedOneMakesRoom(t *testing.T) {
	m := newTestManager(t, Options{Max: 2})
	ended := open(t, m, OpenRequest{Command: script("exit 0", "exit /b 0")})
	p, _ := attach(t, ended, -1)
	p.waitExit()
	command := shell()
	open(t, m, OpenRequest{Command: command})
	third := open(t, m, OpenRequest{Command: command}) // the ended one goes
	list := m.List()
	if len(list) != 2 || list[1].ID != third.ID() {
		t.Fatalf("list after the cap: %+v", list)
	}
	if _, ok := m.Get(ended.ID()); ok {
		t.Fatal("the ended session is still there")
	}
	if _, err := m.Open(OpenRequest{Command: command}); !errors.Is(err, ErrTooMany) {
		t.Fatalf("open past the cap: %v", err)
	}
}

func TestTerminalsOfOneTitleAreNumbered(t *testing.T) {
	m := newTestManager(t, Options{})
	titled := func(title string) *Session { return open(t, m, OpenRequest{Command: shell(), Title: title}) }
	first, second, third, other := titled("zsh"), titled("zsh"), titled("zsh"), titled("tests")
	if a, b, c, d := first.Info().Nth, second.Info().Nth, third.Info().Nth, other.Info().Nth; a != 0 || b != 2 || c != 3 || d != 0 {
		t.Fatalf("numbers %d %d %d, and %d for the one with a title of its own", a, b, c, d)
	}
	// One that ends leaves its number to the next, and the others keep theirs.
	m.Close(second.ID())
	if next := titled("zsh").Info().Nth; next != 2 || third.Info().Nth != 3 {
		t.Fatalf("the next one is %d, the third %d", next, third.Info().Nth)
	}
	m.Close(first.ID())
	if next := titled("zsh").Info().Nth; next != 0 {
		t.Fatalf("after the first ended the next one is %d", next)
	}
}

func TestARequestIsChecked(t *testing.T) {
	m := newTestManager(t, Options{})
	file := filepath.Join(t.TempDir(), "file")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	for _, req := range []OpenRequest{
		{Command: []string{"forge-dash-no-such-program"}},
		{Dir: "relative/folder"},
		{Dir: file},
		{Env: map[string]string{"BAD NAME": "x"}},
		{Command: []string{"sh", "a\x00b"}},
	} {
		var bad *RequestError
		if _, err := m.Open(req); !errors.As(err, &bad) {
			t.Errorf("%+v: %v, want a RequestError", req, err)
		}
	}
	if len(m.List()) != 0 {
		t.Fatal("a refused request opened a session")
	}
}

func TestASessionGetsItsFolderAndEnvironment(t *testing.T) {
	m := newTestManager(t, Options{Version: "1.2.3"})
	dir := t.TempDir()
	command := script(
		`echo "[$COLORTERM $TERM_PROGRAM $TERM_PROGRAM_VERSION $FORGE_TEST_VAR ${TMUX-no-tmux}]"; pwd`,
		`echo [%COLORTERM% %TERM_PROGRAM% %TERM_PROGRAM_VERSION% %FORGE_TEST_VAR% %TMUX%]& cd`,
	)
	s := open(t, m, OpenRequest{Command: command, Dir: dir, Env: map[string]string{"FORGE_TEST_VAR": "hello"}})
	p, _ := attach(t, s, -1)
	p.waitExit()
	out := p.out.String()
	want := "[truecolor forge-dash 1.2.3 hello no-tmux]"
	if runtime.GOOS == "windows" {
		want = "[truecolor forge-dash 1.2.3 hello %TMUX%]" // cmd leaves an unset variable as it is
	}
	if !strings.Contains(out, want) {
		t.Fatalf("environment: %q, want %q", out, want)
	}
	real, _ := filepath.EvalSymlinks(dir)
	if !strings.Contains(out, dir) && !strings.Contains(out, real) && !strings.Contains(strings.ToLower(out), strings.ToLower(dir)) {
		t.Fatalf("folder: %q, want %s", out, dir)
	}
}

// A run that starts in a terminal of the app says in which one, by the id its page knows it by.
func TestASessionTellsItsProgramsWhichOneItIs(t *testing.T) {
	m := newTestManager(t, Options{Env: append(os.Environ(), IDVariable+"=another-apps")})
	s := open(t, m, OpenRequest{Command: script(`echo "[$FORGE_DASH_TERMINAL]"`, `echo [%FORGE_DASH_TERMINAL%]`)})
	p, _ := attach(t, s, -1)
	p.waitExit()
	if out := p.out.String(); !strings.Contains(out, "["+s.ID()+"]") {
		t.Fatalf("%q, want the id %s", out, s.ID())
	}
}

func TestTheEnvironmentDropsAnotherTerminalsVariables(t *testing.T) {
	env := sessionEnv([]string{"PATH=/bin", "TMUX=x", "COLUMNS=80", "TERM=screen", "FORGE_DASH_TOKEN=secret", "=C:=C:\\"},
		map[string]string{"EXTRA": "1"}, "linux", "0.1")
	joined := strings.Join(env, "\n")
	for _, gone := range []string{"TMUX=", "COLUMNS=", "TERM=screen", "FORGE_DASH_TOKEN"} {
		if strings.Contains(joined, gone) {
			t.Errorf("%s is still in %q", gone, env)
		}
	}
	for _, kept := range []string{"PATH=/bin", "TERM=xterm-256color", "COLORTERM=truecolor", "TERM_PROGRAM=forge-dash", "TERM_PROGRAM_VERSION=0.1", "EXTRA=1", "=C:=C:\\"} {
		if !strings.Contains(joined, kept) {
			t.Errorf("%s is missing from %q", kept, env)
		}
	}
	windows := sessionEnv([]string{"Path=C:\\", "tmux=x", "Term=cygwin"}, nil, "windows", "")
	if slices.Contains(windows, "tmux=x") || slices.Contains(windows, "Term=cygwin") || !slices.Contains(windows, "Path=C:\\") {
		t.Fatalf("windows environment %q", windows)
	}
	for _, entry := range windows {
		if strings.HasPrefix(entry, "TERM=") {
			t.Fatalf("windows has no TERM of its own: %q", windows)
		}
	}
}

func TestInputQueuesForABusyProgramUpToALimit(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the console host reads all input itself, whether a program reads it or not")
	}
	m := newTestManager(t, Options{})
	// A program that never reads its input, on a terminal that keeps what it is sent (raw mode).
	s := open(t, m, OpenRequest{Command: script("stty raw -echo; sleep 30", "")})
	chunk := bytes.Repeat([]byte("x"), MaxFrame)
	var err error
	for i := 0; i < 2*MaxInput/MaxFrame && err == nil; i++ {
		err = s.Write(chunk)
	}
	if !errors.Is(err, ErrInputFull) {
		t.Fatalf("input past the limit: %v", err)
	}
}

func TestOnePageAnswersTheProgramsQueries(t *testing.T) {
	m := newTestManager(t, Options{})
	s := open(t, m, OpenRequest{Command: shell()})
	first, _ := attach(t, s, -1)
	if !first.a.Answering() || first.a.Answered() != 0 {
		t.Fatalf("the first page: answering %v, answered %d", first.a.Answering(), first.a.Answered())
	}
	line, printed := say("drawn")
	typeIn(t, s, line)
	first.waitFor(printed)
	drawn := first.a.acked

	// A second page (a reload, another window) draws what the first drew without answering it.
	second, _ := attach(t, s, 0)
	if second.a.Answering() || second.a.Answered() != drawn {
		t.Fatalf("the second page: answering %v, answered %d (the first drew %d)", second.a.Answering(), second.a.Answered(), drawn)
	}

	// The page typed in answers from then on, and the other is told it no longer does.
	line, printed = say("typed-in-second")
	if err := second.a.Write([]byte(line)); err != nil {
		t.Fatal(err)
	}
	second.waitFor(printed)
	second.until("its answer event", func() bool { return len(second.answers) > 0 })
	first.until("its answer event", func() bool { return len(first.answers) > 0 })
	if !slices.Equal(second.answers, []bool{true}) || !slices.Equal(first.answers, []bool{false}) {
		t.Fatalf("answers: first %v, second %v", first.answers, second.answers)
	}

	// When it goes, the page that attached last of those left answers.
	third, _ := attach(t, s, -1)
	if third.a.Answering() {
		t.Fatal("a third page answers while the second is there")
	}
	second.a.Detach()
	third.until("its answer event", func() bool { return len(third.answers) > 0 })
	if !slices.Equal(third.answers, []bool{true}) || first.a.Answering() {
		t.Fatalf("after the second left: third %v, first answering %v", third.answers, first.a.Answering())
	}
}

func TestATitleIsCleaned(t *testing.T) {
	if got := cleanTitle("  tests\x1b]0;evil\x07 · dwarf "); got != "tests]0;evil · dwarf" {
		t.Fatalf("clean title %q", got)
	}
	if got := programName(`C:\Program Files\PowerShell\7\pwsh.exe`); got != "pwsh" {
		t.Fatalf("program name %q", got)
	}
	if got := programName("/bin/zsh"); got != "zsh" {
		t.Fatalf("program name %q", got)
	}
}
