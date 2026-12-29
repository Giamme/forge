//go:build unix

package term

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/proc"
)

func TestClosingEndsEveryProcessTheSessionStarted(t *testing.T) {
	m := newTestManager(t, Options{})
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh"}})
	p, _ := attach(t, s, -1)
	// A job in a process group of its own, a job that ignores the hang-up, and a stopped job.
	typeIn(t, s, "set -m; sleep 1000 & echo job=$!\n")
	typeIn(t, s, "nohup sleep 1001 >/dev/null 2>&1 & echo nohup=$!\n")
	typeIn(t, s, "sleep 1002 & echo stopped=$!\n")
	typeIn(t, s, "kill -STOP $!\n") // on a line of its own: bash on macOS reads "!;" as history
	pids := map[string]int{}
	pattern := regexp.MustCompile(`(job|nohup|stopped)=(\d+)`)
	p.until("three pids", func() bool {
		for _, match := range pattern.FindAllStringSubmatch(p.out.String(), -1) {
			pids[match[1]], _ = strconv.Atoi(match[2])
		}
		return len(pids) == 3
	})
	pids["shell"] = s.Info().Pid
	for name, pid := range pids {
		if !proc.Alive(pid) {
			t.Fatalf("%s (%d) is not running before the close", name, pid)
		}
	}
	m.Close(s.ID())
	m.sweeps.Wait()
	for name, pid := range pids {
		if !proc.WaitGone(pid, 5*time.Second) {
			t.Errorf("%s (%d) outlived its terminal", name, pid)
		}
	}
}

func TestAResizeReachesTheProgram(t *testing.T) {
	m := newTestManager(t, Options{})
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh"}, Cols: 80, Rows: 24})
	p, _ := attach(t, s, -1)
	typeIn(t, s, "echo size=$(stty size)\n")
	// With the prompt after it: a shell that draws its prompt can undo a resize for a moment (keepSize).
	prompt := regexp.MustCompile(`size=24 80\r*\n[^\n]*[$#] `)
	p.until("the size and the next prompt", func() bool { return prompt.MatchString(p.out.String()) })
	if err := s.Resize(132, 40); err != nil {
		t.Fatal(err)
	}
	if cols, rows, err := s.prog.(*unixProgram).size(); err != nil || cols != 132 || rows != 40 {
		t.Fatalf("the system has the terminal at %dx%d (%v)", cols, rows, err)
	}
	typeIn(t, s, "echo size=$(stty size)\n")
	p.waitFor("size=40 132")
	if info := s.Info(); info.Cols != 132 || info.Rows != 40 {
		t.Fatalf("info after the resize: %dx%d", info.Cols, info.Rows)
	}
	// Out of bounds: kept within what a page can show.
	if err := s.Resize(0, 100000); err != nil {
		t.Fatal(err)
	}
	if info := s.Info(); info.Cols != 80 || info.Rows != 500 {
		t.Fatalf("info after an odd resize: %dx%d", info.Cols, info.Rows)
	}
}

// A shell reads the size and writes it back as it draws its prompt: a resize between the two is undone.
func TestAResizeThatTheProgramUndidIsMadeAgain(t *testing.T) {
	m := newTestManager(t, Options{})
	s := open(t, m, OpenRequest{Command: []string{"/bin/sleep", "60"}, Cols: 80, Rows: 24})
	if err := s.Resize(132, 40); err != nil {
		t.Fatal(err)
	}
	prog := s.prog.(*unixProgram)
	if err := prog.Resize(80, 24); err != nil {
		t.Fatal(err)
	}
	for end := time.Now().Add(wait); ; time.Sleep(10 * time.Millisecond) {
		cols, rows, err := prog.size()
		if err == nil && cols == 132 && rows == 40 {
			return
		}
		if time.Now().After(end) {
			t.Fatalf("the system still has the terminal at %dx%d (%v)", cols, rows, err)
		}
	}
}

// numbers checks that out holds 1 to last, one a line, in order, and nothing lost between. Carriage
// returns do not count: macOS's terminal sometimes sends two before a newline when the program had
// to wait for the page, which shows the same.
func numbers(t *testing.T, out string, last int) {
	t.Helper()
	out = strings.ReplaceAll(out, "\r", "")
	// The typed line is echoed first, and the prompt may come before the 1.
	start := strings.Index(out, "1\n2\n3\n")
	if start < 0 {
		t.Fatalf("no 1, 2, 3 in %q", tail(out))
	}
	lines := strings.Split(out[start:], "\n")
	for i := 1; i <= last; i++ {
		if i-1 >= len(lines) || lines[i-1] != strconv.Itoa(i) {
			got := "(end)"
			if i-1 < len(lines) {
				got = fmt.Sprintf("%q", lines[i-1])
			}
			t.Fatalf("line %d is %s", i, got)
		}
	}
}

func TestFastOutputLosesNothingForAPageThatShowsIt(t *testing.T) {
	m := newTestManager(t, Options{Scrollback: 64 << 10})
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh"}})
	p, _ := attach(t, s, -1)
	p.slow = 2 * time.Millisecond // a page that draws slowly
	const last = 150000           // about 1 MB, sixteen times the scrollback
	typeIn(t, s, fmt.Sprintf("seq 1 %d; echo seq-$((40+2))\n", last))
	p.waitFor("seq-42")
	numbers(t, p.out.String(), last)
	s.mu.Lock()
	dropped := s.ring.start
	s.mu.Unlock()
	if dropped == 0 {
		t.Fatal("the scrollback dropped nothing: the test did not outgrow it")
	}
}

func TestAHiddenPageDoesNotHoldTheProgramBackAndStartsAgain(t *testing.T) {
	m := newTestManager(t, Options{Scrollback: 64 << 10})
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh"}})
	hidden, _, _ := s.Attach(-1, true)
	defer hidden.Detach()
	shown, _ := attach(t, s, -1)
	typeIn(t, s, "seq 1 100000; echo seq-$((40+2))\n")
	shown.waitFor("seq-42")

	// The hidden page never read: what it missed is gone, and it starts again from what is kept.
	back := &page{t: t, a: hidden, buf: make([]byte, MaxFrame)}
	hidden.See(Sight{})
	back.until("a reset", func() bool { return len(back.resets) > 0 })
	s.mu.Lock()
	start := s.ring.start
	s.mu.Unlock()
	if back.resets[0] <= 0 || back.resets[0] > start {
		t.Fatalf("reset to %d; the scrollback starts at %d", back.resets[0], start)
	}
	// Its size is told again then, and the bash of a Mac draws its prompt once more for that, which comes in pieces.
	whole := regexp.MustCompile(`seq-42(?:[$ \r\n]|\x1b\[K)*$`)
	back.until("seq-42 at the end, before a prompt", func() bool { return whole.MatchString(back.out.String()) })
}

func TestAHiddenPageIsSentNoMoreThanItDraws(t *testing.T) {
	m := newTestManager(t, Options{Scrollback: 64 << 10})
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh", "-c", "while :; do seq 1 10000; done"}})
	hidden, _, _ := s.Attach(-1, true)
	defer hidden.Detach()
	buf := make([]byte, MaxFrame)
	next := func(timeout time.Duration) (Event, bool) {
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		event, err := hidden.Next(ctx, buf)
		return event, err == nil
	}
	// The program prints on, far past what is kept, and the page draws nothing.
	sent, end := 0, int64(0)
	for {
		event, more := next(500 * time.Millisecond)
		if !more {
			break
		}
		if event.Kind == Output {
			sent += len(event.Data)
			end = event.Offset + int64(len(event.Data))
		}
		if sent > Window {
			t.Fatalf("a page that draws nothing was sent %d bytes", sent)
		}
	}
	// Once it has drawn that, it starts again.
	hidden.Ack(end)
	start, more := next(wait)
	if !more || start.Kind != Reset || start.Offset <= end {
		t.Fatalf("after it drew what ends at %d comes %+v (%v)", end, start, more)
	}
	// The program prints on: what it was to start from can be gone when it asks for more, and it starts once more.
	event, more := next(wait)
	for deadline := time.Now().Add(wait); more && event.Kind == Reset && event.Offset > start.Offset && time.Now().Before(deadline); {
		start = event
		event, more = next(wait)
	}
	if !more || event.Kind != Output || event.Offset != start.Offset {
		t.Fatalf("after the start at %d comes %+v (%v)", start.Offset, event, more)
	}
}

func TestAPageThatMissedTheStartAsksTheProgramToDrawAgain(t *testing.T) {
	m := newTestManager(t, Options{Scrollback: 64 << 10})
	// A program that prints more than the scrollback keeps, then says when it is asked to draw again.
	command := []string{"/bin/sh", "-c", `trap 'echo redraw-$((40+2))' WINCH; seq 1 30000; echo ready; while :; do sleep 0.05; done`}
	s := open(t, m, OpenRequest{Command: command})
	deadline := time.Now().Add(wait)
	for {
		s.mu.Lock()
		start, end := s.ring.start, s.ring.end
		s.mu.Unlock()
		if start > 0 && end > 150000 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("the program did not print enough (%d bytes)", end)
		}
		time.Sleep(20 * time.Millisecond)
	}
	p, offset := attach(t, s, -1)
	if offset == 0 {
		t.Fatal("the page got everything: nothing was missed")
	}
	p.waitFor("redraw-42")
}

func TestASessionThatRunsAHarnessSaysWhichOne(t *testing.T) {
	var asked []string
	m := newTestManager(t, Options{Harness: func(path string) string {
		asked = append(asked, path)
		if strings.HasSuffix(path, "/sh") {
			return "codex"
		}
		return ""
	}})
	s := open(t, m, OpenRequest{Command: []string{"sh", "-c", "sleep 30"}})
	if info := s.Info(); info.Harness != "codex" || len(asked) != 1 || !strings.HasPrefix(asked[0], "/") {
		t.Errorf("info %+v, asked about %v (the path PATH found)", info, asked)
	}
	other := open(t, m, OpenRequest{Command: []string{"/bin/sleep", "30"}})
	if info := other.Info(); info.Harness != "" {
		t.Errorf("a program that is no harness: %+v", info)
	}
}

func TestTheShellSettingPicksTheShellASessionRuns(t *testing.T) {
	choice := "/bin/sh"
	m := newTestManager(t, Options{Shell: func() string { return choice }})
	if got, want := open(t, m, OpenRequest{}).Info().Command, shellCommand("/bin/sh"); !slices.Equal(got, want) {
		t.Fatalf("the session runs %q, want %q", got, want)
	}
	// A shell that is gone gives way to the user's own.
	choice = "/no/such/shell"
	if got, want := open(t, m, OpenRequest{}).Info().Command, defaultShell(m.env); !slices.Equal(got, want) {
		t.Fatalf("with a shell that is gone the session runs %q, want %q", got, want)
	}
	// A request's own command wins over the setting.
	choice = "/bin/sh"
	if got := open(t, m, OpenRequest{Command: []string{"/bin/sh", "-c", "exit 0"}}).Info().Command; len(got) != 3 {
		t.Fatalf("the request's command became %q", got)
	}
}

func TestShellsListTheUsersOwnFirstAndEachShellOnce(t *testing.T) {
	shells := Shells([]string{"SHELL=/bin/sh"})
	if len(shells) == 0 || shells[0].Path != "/bin/sh" || !shells[0].Default {
		t.Fatalf("the user's own shell is not first: %+v", shells)
	}
	seen := map[string]bool{}
	for i, shell := range shells {
		real := sameFile(shell.Path)
		if seen[real] || (i > 0 && shell.Default) || len(shell.Command) == 0 || shell.Command[0] != shell.Path {
			t.Fatalf("shell %d is listed twice, marked the default, or starts something else: %+v", i, shells)
		}
		seen[real] = true
	}
}

func TestOnlyInteractiveShellsAreReadFromEtcShells(t *testing.T) {
	file := filepath.Join(t.TempDir(), "shells")
	text := "# /etc/shells: valid login shells\n/bin/sh\n/usr/bin/tmux\n/usr/bin/git-shell\n/bin/rbash\nzsh\n\n  /usr/local/bin/fish  \n"
	if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
	if got, want := etcShells(file), []string{"/bin/sh", "/usr/local/bin/fish"}; !slices.Equal(got, want) {
		t.Fatalf("read %q, want %q", got, want)
	}
	if got := etcShells(filepath.Join(t.TempDir(), "none")); got != nil {
		t.Fatalf("a missing file gave %q", got)
	}
}

func TestATypedLineWaitsInTheShellUnrun(t *testing.T) {
	m := newTestManager(t, Options{Shell: func() string { return "/bin/sh" }})
	for _, bad := range []OpenRequest{
		{Typed: "gh auth login\n"},
		{Typed: "echo \x1b[201~"},
		{Typed: "ls", Command: []string{"/bin/sh"}},
		{Typed: strings.Repeat("x", MaxTyped+1)},
	} {
		if _, err := m.Open(bad); err == nil {
			t.Errorf("%q opened", bad.Typed)
		}
	}
	marker := filepath.Join(shortDir(t), "ran")
	s := open(t, m, OpenRequest{Typed: "touch " + marker})
	p, _ := attach(t, s, -1)
	_ = s.Resize(100, 30) // as a page does that shows it
	p.waitFor("touch " + marker)
	time.Sleep(300 * time.Millisecond)
	if _, err := os.Stat(marker); !os.IsNotExist(err) {
		t.Fatalf("the typed line ran: %v", err)
	}
	typeIn(t, s, "\n") // the user presses Enter
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if _, err := os.Stat(marker); err == nil {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("Enter did not run the typed line")
}

// TestALineIsTypedOnceItsShellIsAtThePrompt: before, the terminal shows it by itself, and the shell once more after its prompt.
func TestALineIsTypedOnceItsShellIsAtThePrompt(t *testing.T) {
	if _, err := os.Stat("/bin/bash"); err != nil {
		t.Skip("no bash here")
	}
	home := t.TempDir()
	for _, name := range []string{".bashrc", ".bash_profile"} { // it takes longer to start than a page to show it
		if err := os.WriteFile(filepath.Join(home, name), []byte("printf 'good morning\\n'; sleep 0.8; PS1='here> '\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	m := newTestManager(t, Options{Shell: func() string { return "/bin/bash" }})
	s := open(t, m, OpenRequest{Typed: "echo a line for later", Env: map[string]string{"HOME": home}})
	p, _ := attach(t, s, -1)
	_ = s.Resize(100, 30)
	p.waitFor("here> echo a line for later")
	if n := strings.Count(p.out.String(), "a line for later"); n != 1 {
		t.Errorf("it shows %d times:\n%s", n, p.out.String())
	}
}

// TestALineIsTypedOnceItsTerminalHasItsSize: a shell that hears of another size after draws it again over what stands above it.
func TestALineIsTypedOnceItsTerminalHasItsSize(t *testing.T) {
	typedMost = 1200 * time.Millisecond
	t.Cleanup(func() { typedMost = 6 * time.Second })
	m := newTestManager(t, Options{Shell: func() string { return "/bin/sh" }})
	typed := func(s *Session) time.Duration {
		p, _ := attach(t, s, -1)
		p.waitFor("echo later")
		return time.Since(s.started)
	}
	s := open(t, m, OpenRequest{Typed: "echo later", Cols: 100, Rows: 30})
	for i := range 6 { // its panel opens with a movement
		time.AfterFunc(time.Duration(i)*100*time.Millisecond, func() { _ = s.Resize(100, 10+i) })
	}
	if took := typed(s); took < 500*time.Millisecond+typedStill || took > typedMost {
		t.Errorf("it was typed after %v, before the last size had stood for a moment", took)
	}
	if took := typed(open(t, m, OpenRequest{Typed: "echo later"})); took < typedMost {
		t.Errorf("it was typed after %v into a terminal that no page shows, want after %v", took, typedMost)
	}
}

// A harness session's first message (Prompt) and a line typed later (Type) wait in the program unsent.
func TestAPromptAndATypedLineWaitInTheProgramUnsent(t *testing.T) {
	promptDelay = 100 * time.Millisecond
	t.Cleanup(func() { promptDelay = 2 * time.Second })
	m := newTestManager(t, Options{})
	if _, err := m.Open(OpenRequest{Command: []string{"/bin/sh"}, Prompt: "two\nlines"}); err == nil {
		t.Fatal("a prompt of two lines opened")
	}
	marker := filepath.Join(shortDir(t), "ran")
	s := open(t, m, OpenRequest{Command: []string{"/bin/sh"}, Prompt: "touch " + marker})
	p, _ := attach(t, s, -1)
	p.waitFor("touch " + marker)
	if err := m.Type(s.Info().ID, " && echo typed-too"); err != nil {
		t.Fatal(err)
	}
	p.waitFor("typed-too")
	time.Sleep(300 * time.Millisecond)
	if _, err := os.Stat(marker); !os.IsNotExist(err) {
		t.Fatalf("the prompt ran: %v", err)
	}
	for text, want := range map[string]error{"ls\n": ErrNotTyped, "": ErrNotTyped} {
		if err := m.Type(s.Info().ID, text); !errors.Is(err, want) {
			t.Errorf("Type %q: %v", text, err)
		}
	}
	if err := m.Type("nope", "ls"); !errors.Is(err, ErrNotFound) {
		t.Errorf("Type into no session: %v", err)
	}
}

// shortDir is a folder of its own with a short path: a long one (macOS's temp folder) wraps on the
// terminal's line, and the page then never shows the typed line whole.
func shortDir(t *testing.T) string {
	t.Helper()
	dir, err := os.MkdirTemp("/tmp", "ft")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	return dir
}
