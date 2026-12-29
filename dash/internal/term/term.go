// Package term runs the app's terminals: shells and programs on a pseudo-terminal (a PTY on Unix,
// ConPTY on Windows) that live in the app's process, so a page that reloads finds them still running.
//
// A session keeps its newest output (the scrollback) and any number of pages may show it, each
// through an Attachment. An attachment sends a page what it has not seen, never more than Window
// bytes ahead of what the page says it has drawn. While a page shows a session, the session reads
// its program's output no faster than that page draws it, so fast output slows the program, as in
// any terminal, and nothing is lost; a page that hides the session does not hold it back, and when
// it falls behind the scrollback it starts again from what is kept (a reset). What the program had set
// in its terminal before that (its modes, a colour) comes first, so the terminal is as the program left
// it (follower).
//
// A session reads along: the title its program gives its terminal, whose turn that says it is (turn.go),
// the command a shell runs and the folder it is in (inside.go). What it has to say while no page shows it
// to the person is told once (News).
//
// Closing a session, and stopping the app, ends every process the session started: see Hangup.
package term

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	// DefaultMax is how many sessions may be open at once, ended ones included.
	DefaultMax = 16
	// DefaultScrollback is how many bytes of output a session keeps.
	DefaultScrollback = 2 << 20
	// DefaultGrace is how long a closed session's processes get to exit before they are killed.
	DefaultGrace = 2 * time.Second
	// Window is how far ahead of what a page has drawn an attachment may send.
	Window = 256 << 10
	// MaxFrame is the most output one Output event carries, and the most input one write should.
	MaxFrame = 32 << 10
	// MaxInput is how much input may wait for a program that does not read it.
	MaxInput = 4 << 20
)

var (
	ErrReadOnly  = errors.New("the app is read-only: it opens no terminal")
	ErrTooMany   = fmt.Errorf("%d terminals are running, the most there can be: end one first", DefaultMax)
	ErrClosing   = errors.New("the app is stopping")
	ErrEnded     = errors.New("the terminal's program has ended")
	ErrInputFull = errors.New("the program is not reading its input: the input was dropped")
)

// Options configure a Manager.
type Options struct {
	ReadOnly bool // open nothing: the launch flag
	// Locked, when set, is the read-only setting, which can change while the app runs: while it
	// says so, nothing opens either.
	Locked func() bool
	// Shell, when set, is the shell setting: the path of the shell a session runs when its request
	// names no command (one of Shells). Empty, or a shell that is gone: the user's own shell.
	Shell      func() string
	Max        int           // 0 is DefaultMax
	Scrollback int           // bytes; 0 is DefaultScrollback
	Grace      time.Duration // 0 is DefaultGrace
	Env        []string      // the environment sessions start from; nil is os.Environ()
	Home       string        // the folder a session opens in when the request names none
	Version    string        // the app's version, for TERM_PROGRAM_VERSION
	// OnChange, when set, is told the session list after each change: a session opened, ended,
	// closed, or a page attached or left. It is never called under a lock of this package, and
	// calls do not overlap.
	OnChange func([]Info)
	// OnNews, when set, is told what a session has to say that no page shows to the person: its program
	// waits for them, a long command ended. OnSeen: they look at the session now, or its program went
	// on, so what was told of it is old. Neither is called under a lock of this package.
	OnNews func(News)
	OnSeen func(id string)
	// Harness names the agent harness a program is, from the path it was found at: a session that
	// runs one uses it (an update of that harness waits for it to end). Nil: none is named.
	Harness func(path string) string
}

// OpenRequest is what a session runs, and where.
type OpenRequest struct {
	Command []string          `json:"command,omitempty"` // empty: the user's shell
	Dir     string            `json:"dir,omitempty"`     // an absolute folder; empty: the home folder
	Title   string            `json:"title,omitempty"`   // empty: the program's name
	Env     map[string]string `json:"env,omitempty"`     // added to the app's environment
	Cols    int               `json:"cols,omitempty"`
	Rows    int               `json:"rows,omitempty"`
	// Typed is a line typed into the user's shell once it started, and not run: no Enter, no control
	// character (an extension's terminal.open). Only with no Command.
	Typed string `json:"typed,omitempty"`
	// Prompt is a line typed into the program once it had time to start, and not sent: the first
	// message of a harness session the app opens for a task (New extension), for the user to send.
	// Set by the caller only, never from a request.
	Prompt string `json:"-"`
	Opener string `json:"-"` // who opened it: "you" for the page; set by the caller
}

// Info describes a session.
type Info struct {
	ID       string     `json:"id"`
	Title    string     `json:"title"`
	Command  []string   `json:"command"`
	Dir      string     `json:"dir"`
	Opener   string     `json:"opener"`
	Cols     int        `json:"cols"`
	Rows     int        `json:"rows"`
	Pid      int        `json:"pid"`
	Started  time.Time  `json:"started"`
	Running  bool       `json:"running"`
	Ended    *time.Time `json:"ended,omitempty"`
	ExitCode *int       `json:"exit_code,omitempty"`
	Attached int        `json:"attached"` // pages showing it
	// Harness is the agent harness the session runs: its program, or the command its shell runs now.
	Harness string `json:"harness,omitempty"`
	// Name is the name the person gave the session.
	Name string `json:"name,omitempty"`
	// Nth tells it from the others with its title: 2, 3 and so on. None is the first.
	Nth int `json:"nth,omitempty"`
	// Said is the title the program gave its terminal, without the sign in front of it.
	Said string `json:"said,omitempty"`
	// Turn is whose turn it is, when the program says so or a command runs, and TurnSince since when.
	Turn      Turn       `json:"turn,omitempty"`
	TurnSince *time.Time `json:"turn_since,omitempty"`
	// Unseen: it has had something to say since the person was last in it.
	Unseen bool `json:"unseen,omitempty"`
	// Runs is the command that runs in the session's shell now, "npm run dev"; none when its own program is a
	// harness.
	Runs string `json:"runs,omitempty"`
	// Folder is where the program is now, when it went elsewhere than Dir.
	Folder string `json:"folder,omitempty"`
}

// program is a process on a pseudo-terminal: pty_unix.go and pty_windows.go.
type program interface {
	Read(p []byte) (int, error) // the terminal's output; io.EOF once nothing can write to it any more
	Write(p []byte) (int, error)
	Resize(cols, rows int) error
	Pid() int
	// Foreground is the process group in front: Pid when it is the program itself, 0 when unknown.
	Foreground() int
	// Wait waits for the program's own process to exit and returns its code (128 + the signal for
	// a process a signal ended).
	Wait() int
	// Exited is called once Wait has returned: Windows closes the console there, so the output ends.
	Exited()
	// Redraw asks a full-screen program to draw its screen again: a page that missed its start does
	// not have what it drew then.
	Redraw()
	// Hangup ends every process the session started: politely first, by force after grace.
	Hangup(grace time.Duration)
}

// Manager owns the sessions.
type Manager struct {
	opts Options
	env  []string

	mu       sync.Mutex
	sessions map[string]*Session
	order    []*Session // oldest first
	starting int        // sessions being started, counted against the cap
	closed   bool
	telling  bool           // a change is about to be told (soon)
	sweeps   sync.WaitGroup // closed sessions still ending their processes

	publishing sync.Mutex
}

// NewManager returns a manager with no session.
func NewManager(opts Options) *Manager {
	if opts.Max <= 0 {
		opts.Max = DefaultMax
	}
	if opts.Scrollback <= 0 {
		opts.Scrollback = DefaultScrollback
	}
	opts.Scrollback = max(opts.Scrollback, 2*MaxFrame)
	if opts.Grace <= 0 {
		opts.Grace = DefaultGrace
	}
	env := opts.Env
	if env == nil {
		env = os.Environ()
	}
	return &Manager{opts: opts, env: env, sessions: map[string]*Session{}}
}

// ReadOnly says whether the manager refuses every session now.
func (m *Manager) ReadOnly() bool {
	return m.opts.ReadOnly || (m.opts.Locked != nil && m.opts.Locked())
}

// Shells lists the shells a session can run, the user's own first (Shells).
func (m *Manager) Shells() []Shell { return Shells(m.env) }

// Max is how many sessions may be open at once.
func (m *Manager) Max() int { return m.opts.Max }

// Blind says whether nobody can tell here what a session's shell runs: any of them may have something at work.
func (m *Manager) Blind() bool { return !seesCommands }

// Open starts a session.
func (m *Manager) Open(req OpenRequest) (Info, error) {
	if m.ReadOnly() {
		return Info{}, ErrReadOnly
	}
	shell := ""
	if m.opts.Shell != nil {
		shell = m.opts.Shell()
	}
	if req.Typed != "" {
		if len(req.Command) > 0 {
			return Info{}, badRequest("a line is typed only into the user's shell, not into a command")
		}
		if !TypedLine(req.Typed) {
			return Info{}, badRequest("the typed line is one line of %d characters at most, with no control character", MaxTyped)
		}
	}
	if req.Prompt != "" && !TypedLine(req.Prompt) {
		return Info{}, badRequest("the prompt is one line of %d characters at most, with no control character", MaxTyped)
	}
	spec, err := prepare(req, m.env, m.opts.Home, m.opts.Version, shell)
	if err != nil {
		return Info{}, err
	}
	if m.opts.Harness != nil {
		spec.harness = m.opts.Harness(spec.path)
	}

	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return Info{}, ErrClosing
	}
	var dropped *Session
	if len(m.sessions)+m.starting >= m.opts.Max {
		// At the cap, the oldest session whose program has ended makes room.
		for _, s := range m.order {
			if s.hasEnded() {
				dropped = s
				break
			}
		}
		if dropped == nil {
			m.mu.Unlock()
			return Info{}, ErrTooMany
		}
		m.remove(dropped)
	}
	m.starting++
	m.mu.Unlock()
	if dropped != nil {
		m.sweep(dropped)
	}

	prog, err := start(spec)

	m.mu.Lock()
	m.starting--
	if err == nil && m.closed {
		m.mu.Unlock()
		prog.Hangup(0)
		go prog.Wait()
		return Info{}, ErrClosing
	}
	if err != nil {
		m.mu.Unlock()
		return Info{}, err
	}
	s := newSession(m, spec, prog, m.opts.Scrollback)
	s.nth = m.nth(s.title)
	m.sessions[s.id] = s
	m.order = append(m.order, s)
	m.mu.Unlock()

	s.run()
	m.changed()
	if req.Typed != "" {
		go s.typeAtPrompt([]byte(req.Typed)) // nothing presses Enter
	}
	if req.Prompt != "" {
		prompt := []byte(req.Prompt)
		time.AfterFunc(promptDelay, func() { _ = s.Write(prompt) })
	}
	return s.Info(), nil
}

// nth is the lowest number that no session with the title has: 0 for the first of them, else 2 and on. A session
// keeps its number when others end. Called with m.mu held.
func (m *Manager) nth(title string) int {
	taken := map[int]bool{}
	for _, s := range m.order {
		if s.title == title {
			taken[max(s.nth, 1)] = true
		}
	}
	n := 1
	for taken[n] {
		n++
	}
	if n == 1 {
		return 0
	}
	return n
}

// ErrNotTyped says a line to type is not one line of printable characters.
var ErrNotTyped = errors.New("a typed line is one line of 1000 characters at most, with no control character")

// ErrNotFound says no session has the id.
var ErrNotFound = errors.New("no such terminal")

// Type types text into the session with id, and sends nothing: no Enter. The user reads it in the
// terminal and sends it, or not.
func (m *Manager) Type(id, text string) error {
	if m.ReadOnly() {
		return ErrReadOnly
	}
	if !TypedLine(text) {
		return ErrNotTyped
	}
	s, ok := m.Get(id)
	if !ok {
		return ErrNotFound
	}
	return s.Write([]byte(text))
}

// MaxTyped is the longest line Typed may hold.
const MaxTyped = 1000

// Typed waits until the shell is at its prompt, on a terminal that has the size of its tile. Typed before, the line stands above
// the prompt too, and a shell that hears of another size after draws it again over what stands there.
const (
	typedStill = 150 * time.Millisecond // that the size has not changed
	typedQuiet = 400 * time.Millisecond // that a shell has been silent of which nobody can tell when it reads a line
	typedLook  = 25 * time.Millisecond
)

// typedMost is how long it waits at most, also where no page shows the terminal.
var typedMost = 6 * time.Second

// noEditor are the shells that have the terminal take a line for them.
var noEditor = []string{"sh", "dash", "ash"}

// promptDelay is how long Prompt waits for a harness to draw its input.
var promptDelay = 2 * time.Second

// typeAtPrompt types a line into a shell that has just been started.
func (s *Session) typeAtPrompt(line []byte) {
	most := time.NewTimer(typedMost)
	defer most.Stop()
	look := time.NewTicker(typedLook)
	defer look.Stop()
	for waits := true; waits && !s.atPrompt(); {
		select {
		case <-look.C:
		case <-most.C:
			waits = false
		case <-s.done:
			return
		}
	}
	_ = s.Write(line)
}

// atPrompt says whether the shell reads a line, on a terminal whose size a page has given it and left alone for a moment.
func (s *Session) atPrompt() bool {
	s.mu.Lock()
	fitted, printed := s.fitted, s.printed
	s.mu.Unlock()
	if fitted.IsZero() || time.Since(fitted) < typedStill {
		return false
	}
	prog, says := s.prog.(interface{ readsKeys() bool })
	if says && prog.readsKeys() {
		return true
	}
	quiet := !printed.IsZero() && time.Since(printed) >= typedQuiet
	return quiet && (!says || slices.Contains(noEditor, programName(s.command[0])))
}

// TypedLine says whether text can be typed into a shell without running anything: one line of
// printable characters.
func TypedLine(text string) bool {
	if text == "" || utf8.RuneCountInString(text) > MaxTyped || !utf8.ValidString(text) {
		return false
	}
	for _, r := range text {
		if unicode.IsControl(r) || r == 0x2028 || r == 0x2029 {
			return false
		}
	}
	return true
}

// ErrName says a name is not one a session can have.
var ErrName = errors.New("a terminal's name is one line of 80 characters at most")

// Rename gives a session a name of the person's own; none takes it back.
func (m *Manager) Rename(id, name string) (Info, error) {
	s, ok := m.Get(id)
	if !ok {
		return Info{}, ErrNotFound
	}
	if clean := cleanTitle(name); clean != strings.TrimSpace(name) {
		return Info{}, ErrName
	}
	s.mu.Lock()
	s.name = strings.TrimSpace(name)
	s.mu.Unlock()
	m.changed()
	return s.Info(), nil
}

// Get finds a session by its id.
func (m *Manager) Get(id string) (*Session, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	s, ok := m.sessions[id]
	return s, ok
}

// List describes every session, oldest first.
func (m *Manager) List() []Info {
	m.mu.Lock()
	order := slices.Clone(m.order)
	m.mu.Unlock()
	list := make([]Info, 0, len(order))
	for _, s := range order {
		list = append(list, s.Info())
	}
	return list
}

// Close ends a session and every process it started, and forgets it. It returns at once; the
// processes get Options.Grace to exit.
func (m *Manager) Close(id string) bool {
	m.mu.Lock()
	s, ok := m.sessions[id]
	if ok {
		m.remove(s)
	}
	m.mu.Unlock()
	if !ok {
		return false
	}
	s.mu.Lock()
	noted := s.noted
	s.noted = false
	s.mu.Unlock()
	m.sweep(s)
	m.changed()
	if noted && m.opts.OnSeen != nil { // whoever ends it knows what it had to say
		m.opts.OnSeen(id)
	}
	return true
}

// CloseAll ends every session, for the app's exit, and waits until their processes are gone.
// The manager opens nothing after it.
func (m *Manager) CloseAll() {
	m.mu.Lock()
	m.closed = true
	all := m.order
	m.order = nil
	m.sessions = map[string]*Session{}
	m.mu.Unlock()
	for _, s := range all {
		m.sweep(s)
	}
	m.sweeps.Wait()
	if len(all) > 0 {
		m.changed()
	}
}

// remove forgets s; called with m.mu held.
func (m *Manager) remove(s *Session) {
	delete(m.sessions, s.id)
	m.order = slices.DeleteFunc(m.order, func(other *Session) bool { return other == s })
}

// sweep ends s's processes in the background; CloseAll waits for it.
func (m *Manager) sweep(s *Session) {
	m.sweeps.Add(1)
	go func() {
		defer m.sweeps.Done()
		s.close(m.opts.Grace)
	}()
}

// changed tells OnChange the list as it is now. Calls do not overlap, and the list is read inside
// the same lock, so the last call always has the newest list.
func (m *Manager) changed() {
	if m.opts.OnChange == nil {
		return
	}
	m.publishing.Lock()
	defer m.publishing.Unlock()
	m.opts.OnChange(m.List())
}

// soon tells OnChange in a moment, once for all that changes until then: a program can change its title many
// times a second.
func (m *Manager) soon() {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.telling || m.closed {
		return
	}
	m.telling = true
	time.AfterFunc(soonDelay, func() {
		m.mu.Lock()
		m.telling = false
		m.mu.Unlock()
		m.changed()
	})
}

// Session is one program on a terminal.
type Session struct {
	m       *Manager
	id      string
	title   string
	command []string
	dir     string
	real    string // dir with its links followed, as the system names it
	nth     int    // its number among those of its title (Info.Nth)
	opener  string
	harness string
	started time.Time
	prog    program

	mu       sync.Mutex
	changed  chan struct{} // closed and replaced at each change: waiters select on it
	ring     *ring
	lost     follower // the output the ring forgot: where a terminal is before the oldest output kept
	all      follower // all of it: where the program's terminal is now
	attached map[*Attachment]struct{}
	seq      uint64 // attachments so far
	// A program asks its terminal things (its colours, where the cursor is) and reads the answer as
	// input. One page answers: the one typed in last, else the one that attached first of those
	// there. answered is the furthest output a page has drawn: a page that attaches later draws it
	// again without answering, or the program would read the answers as typing.
	answerer *Attachment
	answered int64
	exited   bool // the program's process is gone and its last output is in the ring
	code     int
	ended    time.Time
	eof      bool // nothing can write to the terminal any more
	closing  bool

	name   string    // the person's own name for it
	said   string    // the words of the program's title
	sign   Turn      // what the title says of whose turn it is
	titler int       // the process group in front when it was given, 0 when unknown
	busy   bool      // the program shows a progress
	worked bool      // it was at work before: a still sign means it did its part, not that it just started
	turn   Turn      // whose turn it is
	turned time.Time // since when
	turns  int       // how often that changed
	unseen bool      // it had something to say since the person was last in it
	noted  bool      // OnNews was told of it, and OnSeen was not since
	spoke  int       // the turn in which its program last sent the person a message that was told
	told   time.Time // when a message or the bell was last told

	looking *time.Timer // a look at what runs that is on its way, and when it is due
	lookAt  time.Time
	again   int // how many looks since the last output or input found the shell itself in front
	front   int // the process group in front, and since when
	fronted time.Time
	runs    string    // the command it is, once it has run a moment
	folder  string    // where the program is
	printed time.Time // when it last printed something

	resizing   sync.Mutex
	cols, rows int         // guarded by mu; changed under resizing
	sizeCheck  *time.Timer // guarded by mu
	fitted     time.Time   // when a page last gave it another size, or its first; guarded by mu
	redrawing  bool        // the program has another size for a moment (redraw); guarded by mu

	input     chan []byte
	inputSize atomic.Int64
	done      chan struct{} // closed when the session closes
	readDone  chan struct{} // closed when the output has ended
	waitDone  chan struct{} // closed when the program's process is gone
}

func newSession(m *Manager, spec spec, prog program, scrollback int) *Session {
	return &Session{
		front:    prog.Pid(),
		m:        m,
		id:       newID(),
		title:    spec.title,
		command:  spec.argv,
		dir:      spec.dir,
		real:     sameFile(spec.dir),
		opener:   spec.opener,
		harness:  spec.harness,
		started:  time.Now(),
		prog:     prog,
		changed:  make(chan struct{}),
		ring:     newRing(scrollback),
		attached: map[*Attachment]struct{}{},
		cols:     spec.cols,
		rows:     spec.rows,
		input:    make(chan []byte, 1024),
		done:     make(chan struct{}),
		readDone: make(chan struct{}),
		waitDone: make(chan struct{}),
	}
}

func newID() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

// ID is the session's id.
func (s *Session) ID() string { return s.id }

func (s *Session) run() {
	go s.readOutput()
	go s.writeInput()
	go s.wait()
}

// notify wakes everything waiting on the session; called with mu held.
func (s *Session) notify() {
	close(s.changed)
	s.changed = make(chan struct{})
}

func (s *Session) readOutput() {
	defer close(s.readDone)
	buf := make([]byte, MaxFrame)
	for {
		n, err := s.prog.Read(buf)
		if n > 0 {
			s.append(buf[:n])
		}
		if err != nil {
			break
		}
	}
	s.mu.Lock()
	s.eof = true
	s.notify()
	s.mu.Unlock()
}

// append keeps p in the scrollback. When that would drop output a page that shows the session has
// not been sent yet, it waits for the page: the program then waits too, as it would for a slow
// terminal.
func (s *Session) append(p []byte) {
	s.mu.Lock()
	for {
		cut := s.ring.cutFor(len(p))
		if s.closing || !s.holdsBack(cut) {
			s.ring.each(cut, func(old []byte) { s.lost.write(old) })
			s.ring.drop(cut)
			s.ring.write(p)
			s.printed = time.Now()
			changed := s.hear(s.all.write(p))
			s.stir()
			s.notify()
			s.mu.Unlock()
			if changed {
				s.m.soon()
			}
			return
		}
		wait := s.changed
		s.mu.Unlock()
		<-wait
		s.mu.Lock()
	}
}

// holdsBack says whether a shown page has yet to be sent output before cut; called with mu held.
func (s *Session) holdsBack(cut int64) bool {
	for a := range s.attached {
		if !a.hidden && a.sent < cut {
			return true
		}
	}
	return false
}

func (s *Session) writeInput() {
	for {
		select {
		case p := <-s.input:
			_, err := s.prog.Write(p)
			s.inputSize.Add(-int64(len(p)))
			if err != nil {
				// The terminal is gone: what is still queued goes nowhere.
				for {
					select {
					case p := <-s.input:
						s.inputSize.Add(-int64(len(p)))
					default:
						return
					}
				}
			}
		case <-s.done:
			return
		}
	}
}

func (s *Session) wait() {
	code := s.prog.Wait()
	close(s.waitDone)
	s.prog.Exited()
	// The program's last output may still be on its way: wait for the output to end, which it does
	// unless something the program started still holds the terminal.
	select {
	case <-s.readDone:
	case <-time.After(time.Second):
	}
	s.mu.Lock()
	s.exited = true
	s.code = code
	s.ended = time.Now()
	s.sign, s.busy, s.runs = "", false, ""
	s.takeTurn()
	if !s.closing {
		s.tellNow(News{Kind: NewsEnded})
	}
	s.notify()
	s.mu.Unlock()
	s.m.changed()
}

func (s *Session) hasEnded() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.exited
}

// close ends the session's processes and wakes its attachments, which then report Closed.
func (s *Session) close(grace time.Duration) {
	s.mu.Lock()
	if s.closing {
		s.mu.Unlock()
		return
	}
	s.closing = true
	s.notify()
	s.mu.Unlock()
	close(s.done)
	s.prog.Hangup(grace)
	select {
	case <-s.waitDone:
	case <-time.After(2 * time.Second):
	}
}

// Info describes the session.
func (s *Session) Info() Info {
	s.mu.Lock()
	defer s.mu.Unlock()
	info := Info{
		ID: s.id, Title: s.title, Command: slices.Clone(s.command), Dir: s.dir, Opener: s.opener,
		Cols: s.cols, Rows: s.rows, Pid: s.prog.Pid(), Started: s.started, Running: !s.exited,
		Attached: len(s.attached), Harness: s.harness, Name: s.name, Nth: s.nth, Said: s.said, Turn: s.turn, Unseen: s.unseen, Runs: s.runs,
	}
	if s.turn != "" {
		since := s.turned
		info.TurnSince = &since
	}
	if s.folder != "" && s.folder != s.dir && s.folder != s.real {
		info.Folder = s.folder
	}
	if info.Harness == "" && s.runs != "" && s.m.opts.Harness != nil {
		name, _, _ := strings.Cut(s.runs, " ")
		info.Harness = s.m.opts.Harness(name)
	}
	if s.exited {
		code, ended := s.code, s.ended
		info.ExitCode, info.Ended = &code, &ended
	}
	return info
}

// Write sends input to the program. It never waits: input queues for a program that is busy, up
// to MaxInput, and past that it is dropped (ErrInputFull).
func (s *Session) Write(p []byte) error {
	if len(p) == 0 {
		return nil
	}
	s.mu.Lock()
	gone := s.exited || s.closing
	s.mu.Unlock()
	if gone {
		return ErrEnded
	}
	size := int64(len(p))
	if s.inputSize.Add(size) > MaxInput {
		s.inputSize.Add(-size)
		return ErrInputFull
	}
	select {
	case s.input <- slices.Clone(p):
		s.mu.Lock()
		s.stir()
		s.mu.Unlock()
		return nil
	default:
		s.inputSize.Add(-size)
		return ErrInputFull
	}
}

// sizeAgain is how long after a resize the terminal's size is looked at again.
const sizeAgain = 250 * time.Millisecond

// Resize sets the terminal's size; the program is told when it changes.
func (s *Session) Resize(cols, rows int) error {
	cols, rows = clampSize(cols, rows)
	s.resizing.Lock()
	defer s.resizing.Unlock()
	s.mu.Lock()
	same := s.closing || (cols == s.cols && rows == s.rows)
	if !same || s.fitted.IsZero() {
		s.fitted = time.Now()
	}
	if !same {
		s.cols, s.rows = cols, rows
		if s.sizeCheck == nil {
			s.sizeCheck = time.AfterFunc(sizeAgain, s.keepSize)
		} else {
			s.sizeCheck.Reset(sizeAgain)
		}
	}
	s.mu.Unlock()
	if same {
		return nil
	}
	return s.prog.Resize(cols, rows)
}

// keepSize sets the terminal's size again where the program undid it: a shell reads the size and writes it back as it
// draws its prompt (readline does), and a resize that came between the two was lost.
func (s *Session) keepSize() {
	prog, says := s.prog.(interface {
		size() (cols, rows int, err error)
	})
	if !says {
		return // Windows does not say it
	}
	s.resizing.Lock()
	defer s.resizing.Unlock()
	s.mu.Lock()
	cols, rows, gone := s.cols, s.rows, s.exited || s.closing
	if s.redrawing && !gone {
		s.sizeCheck.Reset(sizeAgain) // it has another size on purpose
		gone = true
	}
	s.mu.Unlock()
	if gone {
		return
	}
	if hasCols, hasRows, err := prog.size(); err == nil && (hasCols != cols || hasRows != rows) {
		_ = s.prog.Resize(cols, rows)
	}
}

// Attach starts sending the session's output to a page, from offset from when the session still
// has it, else from the oldest output it kept. It returns the offset the output starts at: when that
// is not from, the page clears its screen first, and draws state before the output.
func (s *Session) Attach(from int64, hidden bool) (a *Attachment, offset int64, state string) {
	s.mu.Lock()
	offset = s.ring.start
	if from >= s.ring.start && from <= s.ring.end {
		offset = from
	}
	missed := offset == s.ring.start && s.ring.start > 0 && from != offset
	if missed {
		state = s.lost.state()
	}
	running := !s.exited && !s.closing
	s.seq++
	a = &Attachment{s: s, seq: s.seq, sent: offset, acked: offset, hidden: hidden, answered: s.answered}
	s.attached[a] = struct{}{}
	if s.answerer == nil {
		s.answerer = a
	}
	a.answering = s.answerer == a
	s.notify()
	s.mu.Unlock()
	if missed && running {
		s.redraw()
	}
	s.m.changed()
	return a, offset, state
}

// The other size that a program on the full screen gets when it is asked to draw again lasts until the program has
// written something, as one does that draws for it: redrawFor at least, and redrawMost for one that says nothing. One
// that is busy, or on a busy computer, looks at its size late: when it had its own back by then, it drew nothing.
const (
	redrawFor  = 80 * time.Millisecond
	redrawMost = 2 * time.Second
)

// redraw asks the program to draw its screen again, for a page that has not all of its output. One on the
// full screen gets another size for a moment: many (each that runs on Node, say) do not draw for a size
// they have.
func (s *Session) redraw() {
	s.mu.Lock()
	full, asked, from := s.all.fullScreen(), s.redrawing, s.ring.end
	s.redrawing = asked || full
	s.mu.Unlock()
	if !full {
		s.prog.Redraw()
		return
	}
	if asked {
		return // it draws once more when it gets its size back, for this page too
	}
	s.sized(func(cols, rows int) (int, int) {
		if rows > 2 {
			return cols, rows - 1
		}
		return cols, rows + 1
	})
	s.sizeBack(from, redrawMost)
}

// sizeBack gives the program its size back once it has written something since from, or when no time is left.
func (s *Session) sizeBack(from int64, left time.Duration) {
	time.AfterFunc(redrawFor, func() {
		left -= redrawFor
		s.mu.Lock()
		silent := s.ring.end == from && !s.exited && !s.closing
		if silent && left > 0 {
			s.mu.Unlock()
			s.sizeBack(from, left)
			return
		}
		s.redrawing = false
		s.mu.Unlock()
		s.sized(func(cols, rows int) (int, int) { return cols, rows })
	})
}

// sized gives the program a size made of the one the pages see.
func (s *Session) sized(size func(cols, rows int) (int, int)) {
	s.resizing.Lock()
	defer s.resizing.Unlock()
	s.mu.Lock()
	cols, rows := size(s.cols, s.rows)
	gone := s.exited || s.closing
	s.mu.Unlock()
	if !gone {
		_ = s.prog.Resize(cols, rows)
	}
}

// Attachment is one page showing a session.
type Attachment struct {
	s        *Session
	seq      uint64
	answered int64 // the session's answered when the page attached
	// guarded by s.mu
	sent      int64 // the offset of the next byte to send
	acked     int64 // the page has drawn everything before this offset
	hidden    bool
	looked    bool // the person sees it: it is on screen, in the window in front
	held      bool // and it has their keys
	answering bool // as the page was last told
	exitSent  bool
	gone      bool
}

// EventKind says what an Event is.
type EventKind int

const (
	// Output: Data holds the output from Offset on.
	Output EventKind = iota
	// Reset: the output before Offset is gone; the page clears its screen, and output from Offset
	// on follows.
	Reset
	// Exit: the program ended with Code, after the output sent before.
	Exit
	// Closed: the session was closed; nothing follows.
	Closed
	// Answer: from the output sent before on, the page answers the program's queries (On), or
	// leaves them to another page.
	Answer
)

// Event is what Next has for the page.
type Event struct {
	Kind   EventKind
	Offset int64
	State  string // Reset only: what puts a cleared terminal where the program left it
	Data   []byte // Output only: a part of the buffer Next was given
	Code   int    // Exit only
	On     bool   // Answer only
}

// Next waits for what the page should get next: output (at most len(buf) bytes, read into buf),
// a reset, the program's exit, or the session's close. It returns ctx's error when ctx ends first.
func (a *Attachment) Next(ctx context.Context, buf []byte) (Event, error) {
	s := a.s
	s.mu.Lock()
	for {
		if a.gone || s.closing {
			s.mu.Unlock()
			return Event{Kind: Closed}, nil
		}
		if on := s.answerer == a; on != a.answering {
			a.answering = on
			s.mu.Unlock()
			return Event{Kind: Answer, Offset: a.sent, On: on}, nil
		}
		behind := a.sent < s.ring.start
		if behind && a.acked == a.sent {
			// A hidden page fell behind what the session keeps: it starts again from there, once it has drawn what it
			// was sent. Each start gives it a Window more, and a program that prints without end would fill the page.
			a.sent, a.acked = s.ring.start, s.ring.start
			event := Event{Kind: Reset, Offset: a.sent, State: s.lost.state()}
			running := !s.exited
			s.mu.Unlock()
			if running {
				s.redraw()
			}
			return event, nil
		}
		if !behind && a.sent < s.ring.end {
			if room := Window - (a.sent - a.acked); room > 0 {
				n := s.ring.read(a.sent, buf[:min(int64(len(buf)), room)])
				event := Event{Kind: Output, Offset: a.sent, Data: buf[:n]}
				a.sent += int64(n)
				s.notify() // the reader may be waiting for this page
				s.mu.Unlock()
				return event, nil
			}
		} else if !behind && s.exited && !a.exitSent {
			a.exitSent = true
			event := Event{Kind: Exit, Offset: a.sent, Code: s.code}
			s.mu.Unlock()
			return event, nil
		}
		wait := s.changed
		s.mu.Unlock()
		select {
		case <-wait:
		case <-ctx.Done():
			return Event{}, ctx.Err()
		}
		s.mu.Lock()
	}
}

// Ack says the page has drawn the output before offset.
func (a *Attachment) Ack(offset int64) {
	s := a.s
	s.mu.Lock()
	defer s.mu.Unlock()
	if offset > a.acked && offset <= a.sent {
		a.acked = offset
		s.answered = max(s.answered, offset)
		s.notify()
	}
}

// Answered is how far pages had drawn the output when this one attached: they answered the
// program's queries in it, and this page draws it without answering.
func (a *Attachment) Answered() int64 { return a.answered }

// Answering says whether the page answers the program's queries, as it was last told (Answer).
func (a *Attachment) Answering() bool {
	a.s.mu.Lock()
	defer a.s.mu.Unlock()
	return a.answering
}

// Write sends the page's input to the program (Session.Write). The page that types answers the
// program's queries from now on.
func (a *Attachment) Write(p []byte) error {
	s := a.s
	s.mu.Lock()
	if !a.gone && s.answerer != a {
		s.answerer = a
		s.notify()
	}
	s.mu.Unlock()
	return s.Write(p)
}

// Sight is how a page shows a session.
type Sight struct {
	Hidden bool // not at all: such a page never holds the program back
	Looked bool // the person sees it: its window is the one in front
	Held   bool // and it has their keys
}

// See says how the page shows the session now.
func (a *Attachment) See(sight Sight) {
	s := a.s
	s.mu.Lock()
	if a.hidden != sight.Hidden {
		a.hidden = sight.Hidden
		s.notify()
	}
	a.looked = sight.Looked && !sight.Hidden
	a.held = sight.Held && a.looked
	been, old := a.held && s.unseen, a.looked && s.noted
	if been {
		s.unseen = false
	}
	if old {
		s.noted = false
	}
	s.mu.Unlock()
	if been {
		s.m.changed()
	}
	if old && s.m.opts.OnSeen != nil {
		s.m.opts.OnSeen(s.id)
	}
}

// looked says whether the person sees the session on a page, and held whether they are in it; called with mu
// held.
func (s *Session) looked() (looked, held bool) {
	for a := range s.attached {
		looked, held = looked || a.looked, held || a.held
	}
	return looked, held
}

// Detach stops the attachment.
func (a *Attachment) Detach() {
	s := a.s
	s.mu.Lock()
	gone := a.gone
	if !gone {
		a.gone = true
		delete(s.attached, a)
		if s.answerer == a {
			// The page that attached last answers now: it is likely the one in front.
			s.answerer = nil
			for other := range s.attached {
				if s.answerer == nil || other.seq > s.answerer.seq {
					s.answerer = other
				}
			}
		}
		s.notify()
	}
	s.mu.Unlock()
	if !gone {
		s.m.changed()
	}
}

// Session is the attachment's session.
func (a *Attachment) Session() *Session { return a.s }
