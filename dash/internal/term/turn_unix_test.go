//go:build unix

package term

import (
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/sys/unix"

	line "github.com/Giamme/forge/dash/internal/command"
)

// infoUntil waits until the session's description is as done wants it.
func infoUntil(t *testing.T, s *Session, what string, done func(Info) bool) Info {
	t.Helper()
	deadline := time.Now().Add(wait)
	for {
		info := s.Info()
		if done(info) {
			return info
		}
		if time.Now().After(deadline) {
			t.Fatalf("never %s: %+v", what, info)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// drain reads the page's events in the background, as a page that shows the session does.
func (p *page) drain() {
	go func() {
		for !p.closed && p.next(wait) {
		}
	}()
}

func TestAPageThatMissedTheStartGetsWhatTheProgramHadSet(t *testing.T) {
	m := newTestManager(t, Options{Scrollback: 64 << 10})
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh"}})
	p, _ := attach(t, s, -1)
	typeIn(t, s, `printf '\033[?2004h\033[?1004h\033[?25l'; seq 1 30000; echo seq-$((40+2))`+"\n")
	p.waitFor("seq-42")
	late, offset := attach(t, s, -1)
	if offset == 0 {
		t.Fatal("the scrollback dropped nothing: the test did not outgrow it")
	}
	// bash turns bracketed paste off while a command runs, and on again for its prompt: the rest is this test's.
	if !strings.Contains(late.state, "\x1b[?1004h") || !strings.Contains(late.state, "\x1b[?25l") {
		t.Fatalf("a page that starts at %d is told %q", offset, late.state)
	}
	// One that has the output already is told nothing.
	s.mu.Lock()
	end := s.ring.end
	s.mu.Unlock()
	if again, from := attach(t, s, end); from != end || again.state != "" {
		t.Fatalf("a page that goes on from %d starts at %d with %q", end, from, again.state)
	}
}

func TestAProgramOnTheFullScreenDrawsAgainForAPageThatMissedItsStart(t *testing.T) {
	m := newTestManager(t, Options{Scrollback: 64 << 10})
	// Like a program on Node, it draws only for a size it does not have. It is busy: it looks at its size when each
	// sleep is over, long after it was told.
	s := open(t, m, OpenRequest{Cols: 80, Rows: 24, Command: []string{"/bin/sh", "-c",
		`was=$(stty size); trap 'now=$(stty size); if [ "$now" != "$was" ]; then was=$now; echo "drawn for $now"; fi' WINCH
printf '\033[?1049h'; seq 1 30000; echo ready; while :; do sleep 0.3; done`}})
	p, _ := attach(t, s, -1)
	p.waitFor("ready")
	late, _ := attach(t, s, -1)
	if late.state != "\x1b[?1047h" {
		t.Fatalf("the page is told %q", late.state)
	}
	late.waitFor("drawn for 23 80")
	late.waitFor("drawn for 24 80")
	if info := s.Info(); info.Cols != 80 || info.Rows != 24 {
		t.Fatalf("the session says it is %dx%d", info.Cols, info.Rows)
	}
}

func TestASessionSaysWhatItsShellRunsAndWhere(t *testing.T) {
	dir := t.TempDir()
	m := newTestManager(t, Options{Harness: func(path string) string {
		if filepath.Base(path) == "sleep" {
			return "sleeper"
		}
		return ""
	}})
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh"}})
	p, _ := attach(t, s, -1)
	p.drain()
	if info := s.Info(); info.Runs != "" || info.Folder != "" || info.Turn != "" {
		t.Fatalf("a shell that waits at its prompt: %+v", info)
	}
	typeIn(t, s, "cd "+line.Quote(dir)+"\n")
	info := infoUntil(t, s, "in the other folder", func(i Info) bool { return i.Folder != "" })
	if filepath.Base(info.Folder) != filepath.Base(dir) {
		t.Fatalf("the folder is %q, not %q", info.Folder, dir)
	}
	typeIn(t, s, "sleep 300\n")
	info = infoUntil(t, s, "running sleep", func(i Info) bool { return i.Runs != "" })
	if info.Runs != "sleep 300" || info.Turn != TurnWork || info.TurnSince == nil || info.Harness != "sleeper" {
		t.Fatalf("while a command runs: %+v", info)
	}
	typeIn(t, s, "\x03")
	info = infoUntil(t, s, "back at its prompt", func(i Info) bool { return i.Runs == "" })
	if info.Turn != "" || info.Harness != "" {
		t.Fatalf("back at its prompt: %+v", info)
	}
}

// On a busy computer a shell takes a while to start what was typed, and a command that prints nothing gives no sign of it.
func TestASessionSeesACommandThatItsShellStartsLate(t *testing.T) {
	bash, err := exec.LookPath("bash")
	if err != nil {
		t.Skip("no bash")
	}
	fifo := filepath.Join(t.TempDir(), "never")
	if err := unix.Mkfifo(fifo, 0o600); err != nil {
		t.Fatal(err)
	}
	m := newTestManager(t, Options{})
	s := open(t, m, OpenRequest{Command: []string{bash, "--norc", "-i"}})
	p, _ := attach(t, s, -1)
	typeIn(t, s, "trap "+line.Quote("read -t 1 never <>"+line.Quote(fifo))+" DEBUG; echo set-$((40+2))\n") // it waits in the shell itself
	p.waitFor("set-42")
	p.drain()
	typeIn(t, s, "sleep 300\n")
	if info := infoUntil(t, s, "running sleep", func(i Info) bool { return i.Runs != "" }); info.Runs != "sleep 300" {
		t.Fatalf("while a command runs: %+v", info)
	}
}

func TestATitleGoesWithTheCommandThatGaveIt(t *testing.T) {
	m := newTestManager(t, Options{})
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh"}})
	p, _ := attach(t, s, -1)
	p.drain()
	typeIn(t, s, `sh -c "printf '\033]0;⠋ web\007'; exec sleep 300"`+"\n")
	if info := infoUntil(t, s, "titled by it", func(i Info) bool { return i.Said != "" && i.Runs != "" }); info.Said != "web" || info.Turn != TurnWork {
		t.Fatalf("while it runs: %+v", info)
	}
	typeIn(t, s, "\x03")
	if info := infoUntil(t, s, "back at its prompt", func(i Info) bool { return i.Runs == "" && i.Said == "" }); info.Turn != "" {
		t.Fatalf("back at its prompt: %+v", info)
	}
	// The shell's own title stays.
	typeIn(t, s, `printf '\033]0;~/code\007'`+"\n")
	infoUntil(t, s, "titled by the shell", func(i Info) bool { return i.Said == "~/code" })
	typeIn(t, s, "sleep 1\n")
	infoUntil(t, s, "running", func(i Info) bool { return i.Runs != "" })
	if info := infoUntil(t, s, "done", func(i Info) bool { return i.Runs == "" }); info.Said != "~/code" {
		t.Fatalf("after another command: %+v", info)
	}
}

// newsOf keeps what a manager's sessions had to say, and which of them were seen.
type newsOf struct {
	mu   sync.Mutex
	news []News
	seen []string
}

func (n *newsOf) options() Options {
	return Options{
		OnNews: func(news News) { n.mu.Lock(); n.news = append(n.news, news); n.mu.Unlock() },
		OnSeen: func(id string) { n.mu.Lock(); n.seen = append(n.seen, id); n.mu.Unlock() },
	}
}

func (n *newsOf) kinds() string {
	n.mu.Lock()
	defer n.mu.Unlock()
	var kinds []string
	for _, news := range n.news {
		kinds = append(kinds, string(news.Kind))
	}
	return strings.Join(kinds, " ")
}

// until waits for what was told: a session is marked first, and tells it a moment later (tellNow).
func (n *newsOf) until(t *testing.T, kinds string) {
	t.Helper()
	deadline := time.Now().Add(wait)
	for n.kinds() != kinds {
		if time.Now().After(deadline) {
			t.Fatalf("told %q, not %q", n.kinds(), kinds)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestATerminalNobodyLooksAtSaysWhenItWaits(t *testing.T) {
	var told newsOf
	m := newTestManager(t, told.options())
	harness := []string{"/bin/sh", "-c", `title() { printf '\033]0;%s\007' "$1"; }
title '✳ Claude Code'; read go; title '◐ Fix the login'; read go; title '✳ Fix the login'; read go; title '◑ Fix the login'; read go
title '✳ Fix the login'; read go; title ''; read go`}
	s := open(t, m, OpenRequest{Command: harness})
	p, _ := attach(t, s, -1)
	p.drain()

	info := infoUntil(t, s, "titled", func(i Info) bool { return i.Said != "" })
	if info.Said != "Claude Code" || info.Turn != "" {
		t.Fatalf("a harness that has only started: %+v", info)
	}
	typeIn(t, s, "\n")
	info = infoUntil(t, s, "at work", func(i Info) bool { return i.Turn == TurnWork })
	if info.Said != "Fix the login" {
		t.Fatalf("at work it says %q", info.Said)
	}
	typeIn(t, s, "\n")
	info = infoUntil(t, s, "marked", func(i Info) bool { return i.Unseen })
	if info.Turn != TurnYou {
		t.Fatalf("it waits: %+v", info)
	}
	told.until(t, "you")
	// The person sees it: what was told is old. It waits for them until they are in it.
	p.a.See(Sight{Looked: true})
	if info = s.Info(); !info.Unseen || info.Turn != TurnYou {
		t.Fatalf("after a look: %+v", info)
	}
	told.mu.Lock()
	seen := strings.Join(told.seen, " ")
	told.mu.Unlock()
	if seen != s.ID() {
		t.Fatalf("seen: %q", seen)
	}
	p.a.See(Sight{Looked: true, Held: true})
	if info = s.Info(); info.Unseen || info.Turn != TurnYou {
		t.Fatalf("once they are in it: %+v", info)
	}
	// While they see it nothing is told, and what waits is marked when they are in another.
	p.a.See(Sight{Looked: true})
	typeIn(t, s, "\n")
	infoUntil(t, s, "at work again", func(i Info) bool { return i.Turn == TurnWork })
	typeIn(t, s, "\n")
	infoUntil(t, s, "marked", func(i Info) bool { return i.Unseen && i.Turn == TurnYou })
	typeIn(t, s, "\n")
	info = infoUntil(t, s, "without a title", func(i Info) bool { return i.Said == "" })
	if info.Turn != "" || told.kinds() != "you" {
		t.Fatalf("told %q: %+v", told.kinds(), info)
	}
}

func TestAHarnessBetweenTwoStepsIsNoNews(t *testing.T) {
	var told newsOf
	m := newTestManager(t, told.options())
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh", "-c",
		`title() { printf '\033]0;%s\007' "$1"; }; title '◐ a'; sleep 0.2; title '✳ a'; sleep 0.2; title '◑ a'; sleep 3; echo over; read go`}})
	p, _ := attach(t, s, -1)
	p.waitFor("over")
	if kinds := told.kinds(); kinds != "" {
		t.Fatalf("told %q", kinds)
	}
}

func TestWhatAProgramSaysOfItsTurnStands(t *testing.T) {
	var told newsOf
	m := newTestManager(t, told.options())
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh", "-c",
		`printf '\033]0;◐ Fix the login\007'; sleep 0.2; printf '\033]0;✳ Fix the login\007\033]9;Claude needs your permission\007'; sleep 2; echo over; read go`}})
	p, _ := attach(t, s, -1)
	p.waitFor("over")
	if kinds := told.kinds(); kinds != "says" {
		t.Fatalf("told %q: it said itself what it waits for", kinds)
	}
	// One that the person ends has nothing left to tell them.
	m.Close(s.ID())
	told.mu.Lock()
	defer told.mu.Unlock()
	if len(told.seen) != 1 || told.seen[0] != s.ID() || told.news[0].Session.Turn != TurnYou {
		t.Fatalf("seen %q, told %+v", told.seen, told.news)
	}
}

func TestAProgramThatEndsOrCallsIsToldWhenNobodyLooks(t *testing.T) {
	var told newsOf
	m := newTestManager(t, told.options())
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh", "-c", `printf '\033]9;Come and see\007\007'; sleep 0.3; exit 3`}})
	infoUntil(t, s, "ended", func(i Info) bool { return !i.Running && i.Unseen })
	told.until(t, "says ended")
	told.mu.Lock()
	defer told.mu.Unlock()
	if told.news[0].Text != "Come and see" || told.news[1].Session.ExitCode == nil || *told.news[1].Session.ExitCode != 3 {
		t.Fatalf("told %+v", told.news)
	}
	// One the person ends is no news.
	other := open(t, m, OpenRequest{Command: []string{"/bin/sh"}})
	told.news = nil
	m.Close(other.ID())
}

func TestATerminalTakesANameOfThePersonsOwn(t *testing.T) {
	m := newTestManager(t, Options{})
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh"}})
	if info, err := m.Rename(s.ID(), " Login work "); err != nil || info.Name != "Login work" || info.Title != "sh" {
		t.Fatalf("%+v, %v", info, err)
	}
	if _, err := m.Rename(s.ID(), "two\nlines"); err != ErrName {
		t.Fatalf("a name of two lines: %v", err)
	}
	if _, err := m.Rename(s.ID(), strings.Repeat("x", 81)); err != ErrName {
		t.Fatalf("a long name: %v", err)
	}
	if info, err := m.Rename(s.ID(), ""); err != nil || info.Name != "" {
		t.Fatalf("a name taken back: %+v, %v", info, err)
	}
	if _, err := m.Rename("nobody", "x"); err != ErrNotFound {
		t.Fatalf("a terminal that is not there: %v", err)
	}
}
