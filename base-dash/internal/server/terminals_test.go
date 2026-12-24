package server

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/Giamme/forge/dash/internal/term"
)

func terminalFixture(t *testing.T, readOnly bool) (*fixture, *term.Manager) {
	t.Helper()
	manager := term.NewManager(term.Options{ReadOnly: readOnly, Env: append(os.Environ(), "PS1=$ ", "ENV="), Grace: 500 * time.Millisecond})
	t.Cleanup(manager.CloseAll)
	f := newFixture(t, nil, func(opts *Options) {
		opts.Terminals = manager
		opts.ReadOnly = readOnly
	})
	return f, manager
}

// testShell is an interactive shell, and a line for it that prints word with something the shell
// adds (the echo of the typed line alone does not match), and what it prints.
func testShell(word string) ([]string, string, string) {
	if runtime.GOOS == "windows" {
		return []string{"cmd.exe", "/d", "/q"}, "echo " + word + "-%OS%\r\n", word + "-Windows_NT"
	}
	return []string{"/bin/sh"}, "echo " + word + "-$((40+2))\n", word + "-42"
}

func (f *fixture) json(t *testing.T, method, path string, body any, want int, into any) {
	t.Helper()
	text := ""
	if body != nil {
		raw, _ := json.Marshal(body)
		text = string(raw)
	}
	response := f.do(t, method, path, map[string]string{"Cookie": f.cookie(), "Content-Type": "application/json"}, text)
	if response.StatusCode != want {
		t.Fatalf("%s %s: %d, want %d", method, path, response.StatusCode, want)
	}
	if into != nil {
		if err := json.NewDecoder(response.Body).Decode(into); err != nil {
			t.Fatalf("%s %s: %v", method, path, err)
		}
	}
}

// stream is a page's end of a terminal's stream.
type stream struct {
	t      *testing.T
	conn   *websocket.Conn
	hello  streamMessage
	out    bytes.Buffer
	offset int64 // the page has drawn everything before this
	last   streamMessage
}

func (f *fixture) stream(t *testing.T, id, query string) *stream {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	self := "http://127.0.0.1:" + strconv.Itoa(f.port)
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(self, "http")+"/app/terminals/"+id+"/stream"+query,
		&websocket.DialOptions{HTTPHeader: http.Header{"Cookie": {f.cookie()}, "Origin": {self}}})
	if err != nil {
		t.Fatalf("dial the stream: %v", err)
	}
	conn.SetReadLimit(1 << 20)
	t.Cleanup(func() { _ = conn.CloseNow() })
	s := &stream{t: t, conn: conn}
	if !s.next(10*time.Second) || s.last.Type != "hello" || s.last.Offset == nil || s.last.Session == nil {
		t.Fatalf("the stream did not start with hello: %+v", s.last)
	}
	s.hello = s.last
	s.offset = *s.hello.Offset
	return s
}

// next reads one message, drawing output and acknowledging it as a page does.
func (s *stream) next(timeout time.Duration) bool {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	kind, data, err := s.conn.Read(ctx)
	if err != nil {
		s.last = streamMessage{Type: "gone"}
		return false
	}
	if kind == websocket.MessageBinary {
		s.out.Write(data)
		s.offset += int64(len(data))
		s.send(streamMessage{Type: "ack", Offset: &s.offset})
		s.last = streamMessage{Type: "output"}
		return true
	}
	s.last = streamMessage{}
	if err := json.Unmarshal(data, &s.last); err != nil {
		s.t.Fatalf("not JSON: %q", data)
	}
	return true
}

func (s *stream) send(message streamMessage) {
	raw, _ := json.Marshal(message)
	_ = s.conn.Write(context.Background(), websocket.MessageText, raw)
}

func (s *stream) input(text string) {
	if err := s.conn.Write(context.Background(), websocket.MessageBinary, []byte(text)); err != nil {
		s.t.Fatalf("input: %v", err)
	}
}

func (s *stream) until(what string, done func() bool) {
	s.t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for !done() {
		if time.Now().After(deadline) || (!s.next(time.Until(deadline)) && s.last.Type == "gone" && !done()) {
			s.t.Fatalf("no %s; the page has %q", what, s.out.String())
		}
	}
}

func TestATerminalOpensOverTheAPIAndStreams(t *testing.T) {
	f, _ := terminalFixture(t, false)
	command, line, printed := testShell("over-the-socket")
	var info term.Info
	f.json(t, "POST", "/app/terminals", map[string]any{"command": command, "cols": 100, "rows": 30, "title": "a shell"}, http.StatusCreated, &info)
	if info.ID == "" || info.Opener != "you" || info.Cols != 100 || info.Title != "a shell" || !info.Running {
		t.Fatalf("opened %+v", info)
	}
	var list TerminalList
	f.json(t, "GET", "/app/terminals", nil, http.StatusOK, &list)
	if len(list.Sessions) != 1 || list.Sessions[0].ID != info.ID || list.Max != term.DefaultMax || list.ReadOnly {
		t.Fatalf("list %+v", list)
	}

	page := f.stream(t, info.ID, "")
	if page.hello.Session.ID != info.ID || *page.hello.Offset != 0 || !*page.hello.Answer || *page.hello.Answered != 0 {
		t.Fatalf("hello %+v", page.hello)
	}
	page.input(line)
	page.until(printed, func() bool { return strings.Contains(page.out.String(), printed) })

	page.send(streamMessage{Type: "resize", Cols: 120, Rows: 40})
	deadline := time.Now().Add(10 * time.Second)
	for {
		f.json(t, "GET", "/app/terminals", nil, http.StatusOK, &list)
		if list.Sessions[0].Cols == 120 && list.Sessions[0].Rows == 40 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("the resize did not arrive: %+v", list.Sessions[0])
		}
		time.Sleep(20 * time.Millisecond)
	}

	// The page reloads: a new stream replays the output; one that says where it stopped does not.
	drawn := page.offset
	_ = page.conn.Close(websocket.StatusNormalClosure, "")
	// The server lets go of a page a moment after its socket closed, and until then that page answers.
	for deadline := time.Now().Add(10 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		f.json(t, "GET", "/app/terminals", nil, http.StatusOK, &list)
		if list.Sessions[0].Attached == 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("the page that left still shows it: %+v", list.Sessions[0])
		}
	}
	again := f.stream(t, info.ID, "")
	again.until("the replay", func() bool { return strings.Contains(again.out.String(), printed) })
	resumed := f.stream(t, info.ID, "?from="+strconv.FormatInt(drawn, 10))
	if *resumed.hello.Offset != drawn {
		t.Fatalf("a page that drew %d resumes at %d", drawn, *resumed.hello.Offset)
	}
	// The reloaded page draws the old output without answering what the program asked in it, and
	// answers from then on; the third page leaves the answers to it until someone types there.
	if !*again.hello.Answer || *again.hello.Answered <= 0 || *again.hello.Answered > drawn {
		t.Fatalf("the reloaded page's hello: answer %v, answered %d (drawn %d)", *again.hello.Answer, *again.hello.Answered, drawn)
	}
	if *resumed.hello.Answer {
		t.Fatal("a second page answers too")
	}
	_, line2, printed2 := testShell("typed-in-the-third")
	resumed.input(line2)
	resumed.until("its turn to answer", func() bool { return resumed.last.Type == "answer" })
	again.until("the end of its turn", func() bool { return again.last.Type == "answer" })
	if !*resumed.last.On || *again.last.On {
		t.Fatalf("answer: third %v, reloaded %v", *resumed.last.On, *again.last.On)
	}
	resumed.until(printed2, func() bool { return strings.Contains(resumed.out.String(), printed2) })

	f.json(t, "DELETE", "/app/terminals/"+info.ID, nil, http.StatusOK, nil)
	again.until("closed", func() bool { return again.last.Type == "closed" })
	f.json(t, "DELETE", "/app/terminals/"+info.ID, nil, http.StatusNotFound, nil)
	f.json(t, "GET", "/app/terminals", nil, http.StatusOK, &list)
	if len(list.Sessions) != 0 {
		t.Fatalf("a closed terminal is listed: %+v", list)
	}
	if response := f.do(t, "GET", "/app/terminals/"+info.ID+"/stream", map[string]string{"Cookie": f.cookie()}, ""); response.StatusCode != http.StatusNotFound {
		t.Fatalf("the stream of a closed terminal: %d", response.StatusCode)
	}
}

func TestTheStreamTellsThePageTheProgramExited(t *testing.T) {
	f, _ := terminalFixture(t, false)
	command := []string{"/bin/sh", "-c", "printf bye; exit 7"}
	if runtime.GOOS == "windows" {
		command = []string{"cmd.exe", "/d", "/c", "echo bye& exit /b 7"}
	}
	var info term.Info
	f.json(t, "POST", "/app/terminals", map[string]any{"command": command}, http.StatusCreated, &info)
	page := f.stream(t, info.ID, "")
	page.until("the exit", func() bool { return page.last.Type == "exit" })
	if *page.last.Code != 7 || !strings.Contains(page.out.String(), "bye") {
		t.Fatalf("exit %d after %q", *page.last.Code, page.out.String())
	}
}

func TestARequestForATerminalIsChecked(t *testing.T) {
	f, _ := terminalFixture(t, false)
	f.json(t, "POST", "/app/terminals", map[string]any{"command": []string{"forge-dash-no-such-program"}}, http.StatusBadRequest, nil)
	f.json(t, "POST", "/app/terminals", map[string]any{"dir": "not/absolute"}, http.StatusBadRequest, nil)
	if response := f.do(t, "POST", "/app/terminals", map[string]string{"Cookie": f.cookie(), "Content-Type": "application/json"}, "not json"); response.StatusCode != http.StatusBadRequest {
		t.Fatalf("a body that is not JSON: %d", response.StatusCode)
	}
	// The server's own guards apply: the token, JSON only, the page's origin.
	if response := f.do(t, "POST", "/app/terminals", map[string]string{"Content-Type": "application/json"}, "{}"); response.StatusCode != http.StatusUnauthorized {
		t.Fatalf("without the token: %d", response.StatusCode)
	}
	if response := f.do(t, "POST", "/app/terminals", map[string]string{"Cookie": f.cookie(), "Content-Type": "text/plain"}, "{}"); response.StatusCode != http.StatusUnsupportedMediaType {
		t.Fatalf("not JSON: %d", response.StatusCode)
	}
	if response := f.do(t, "POST", "/app/terminals", map[string]string{"Cookie": f.cookie(), "Content-Type": "application/json", "Origin": "https://evil.example"}, "{}"); response.StatusCode != http.StatusForbidden {
		t.Fatalf("from another page: %d", response.StatusCode)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	self := "http://127.0.0.1:" + strconv.Itoa(f.port)
	for _, headers := range []http.Header{{"Origin": {self}}, {"Origin": {"https://evil.example"}, "Cookie": {f.cookie()}}} {
		if conn, _, err := websocket.Dial(ctx, "ws://127.0.0.1:"+strconv.Itoa(f.port)+"/app/terminals/x/stream", &websocket.DialOptions{HTTPHeader: headers}); err == nil {
			conn.CloseNow()
			t.Fatalf("a stream opened with %v", headers)
		}
	}
}

func TestReadOnlyOpensNoTerminal(t *testing.T) {
	f, _ := terminalFixture(t, true)
	f.json(t, "POST", "/app/terminals", map[string]any{}, http.StatusForbidden, nil)
	var list TerminalList
	f.json(t, "GET", "/app/terminals", nil, http.StatusOK, &list)
	if !list.ReadOnly || len(list.Sessions) != 0 || list.Sessions == nil {
		t.Fatalf("list %+v", list)
	}
}

// A terminal open before the read-only setting was turned on keeps showing its output, but what is
// typed goes nowhere while the setting is on, and the page is told once.
func TestTheReadOnlySettingStopsTheInputOfAnOpenTerminal(t *testing.T) {
	var locked atomic.Bool
	manager := term.NewManager(term.Options{Locked: locked.Load, Env: append(os.Environ(), "PS1=$ ", "ENV="), Grace: 500 * time.Millisecond})
	t.Cleanup(manager.CloseAll)
	f := newFixture(t, nil, func(opts *Options) {
		opts.Terminals = manager
		opts.Locked = locked.Load
	})
	command, line, printed := testShell("before")
	var info term.Info
	f.json(t, "POST", "/app/terminals", map[string]any{"command": command}, http.StatusCreated, &info)
	s := f.stream(t, info.ID, "")
	s.input(line)
	s.until("the output before", func() bool { return strings.Contains(s.out.String(), printed) })

	locked.Store(true)
	_, line, printed = testShell("while-locked")
	s.input(line)
	s.until("the notice", func() bool { return s.last.Type == "notice" })
	s.input(" ") // harmless, whether it comes before the setting is turned off or after
	if s.last.Detail != ErrTerminalReadOnly.Error() {
		t.Fatalf("the notice says %q", s.last.Detail)
	}
	s.last = streamMessage{}
	locked.Store(false)
	_, line, after := testShell("after")
	s.input(line)
	notices := 0
	s.until("the output after", func() bool {
		if s.last.Type == "notice" {
			notices++
			s.last = streamMessage{}
		}
		return strings.Contains(s.out.String(), after)
	})
	if strings.Contains(s.out.String(), printed) || notices > 0 {
		t.Fatalf("the input typed while read-only reached the program, or was told twice (%d): %q", notices, s.out.String())
	}
}

// A page opened long after a program started is told what the program had set in its terminal, though the
// output that set it is gone; and one that shows the terminal to the person says so.
func TestAPageIsToldWhatTheProgramHadSet(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("a program of Windows' console sets its modes through ConPTY")
	}
	told := make(chan string, 8)
	seen := make(chan string, 8)
	manager := term.NewManager(term.Options{Scrollback: 32 << 10, Env: append(os.Environ(), "PS1=$ ", "ENV="), Grace: 500 * time.Millisecond,
		OnNews: func(news term.News) { told <- string(news.Kind) + " " + news.Text }, OnSeen: func(id string) { seen <- id }})
	t.Cleanup(manager.CloseAll)
	f := newFixture(t, nil, func(opts *Options) { opts.Terminals = manager })
	var info term.Info
	f.json(t, "POST", "/app/terminals", map[string]any{"command": []string{"/bin/sh", "-c",
		`read go; printf '\033[?1004h'; seq 1 20000; echo over; read go; printf '\033]9;Come and see\007'; read go`}}, http.StatusCreated, &info)
	first := f.stream(t, info.ID, "")
	if first.hello.State != "" {
		t.Fatalf("a page that has it all is told %q", first.hello.State)
	}
	first.input("\n") // it prints only now: on a slow computer its start was gone before the page came
	first.until("the end", func() bool { return strings.Contains(first.out.String(), "over") })
	late := f.stream(t, info.ID, "?from=0")
	if *late.hello.Offset == 0 || late.hello.State != "\x1b[?1004h" {
		t.Fatalf("a page that starts at %d is told %q", *late.hello.Offset, late.hello.State)
	}
	first.input("\n")
	if got := <-told; got != "says Come and see" {
		t.Fatalf("told %q", got)
	}
	shown := false
	late.send(streamMessage{Type: "visibility", Hidden: &shown, Looked: true})
	if got := <-seen; got != info.ID {
		t.Fatalf("seen %q", got)
	}
}

func TestATerminalIsNamedOverTheAPI(t *testing.T) {
	f, manager := terminalFixture(t, false)
	command, _, _ := testShell("x")
	info, err := manager.Open(term.OpenRequest{Command: command})
	if err != nil {
		t.Fatal(err)
	}
	var named term.Info
	f.json(t, "POST", "/app/terminals/"+info.ID+"/name", map[string]string{"name": "Login work"}, http.StatusOK, &named)
	if named.Name != "Login work" || named.Title != info.Title {
		t.Fatalf("named %+v", named)
	}
	f.json(t, "POST", "/app/terminals/"+info.ID+"/name", map[string]string{"name": "two\nlines"}, http.StatusBadRequest, nil)
	f.json(t, "POST", "/app/terminals/nope/name", map[string]string{"name": "x"}, http.StatusNotFound, nil)
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	if got := f.do(t, "POST", "/app/terminals/"+info.ID+"/name", headers, `Login`).StatusCode; got != http.StatusBadRequest {
		t.Errorf("a body that is not JSON: %d", got)
	}
}

func TestTheShellsAreListedForTheSetting(t *testing.T) {
	f, _ := terminalFixture(t, false)
	var list struct {
		Shells []term.Shell `json:"shells"`
	}
	f.json(t, "GET", "/app/terminals/shells", nil, http.StatusOK, &list)
	if len(list.Shells) == 0 || !list.Shells[0].Default || list.Shells[0].Path == "" || len(list.Shells[0].Command) == 0 {
		t.Fatalf("listed %+v", list.Shells)
	}
}

func TestALineIsTypedIntoATerminalUnsent(t *testing.T) {
	f, manager := terminalFixture(t, false)
	command, _, _ := testShell("x")
	info, err := manager.Open(term.OpenRequest{Command: command})
	if err != nil {
		t.Fatal(err)
	}
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	for path, want := range map[string]int{
		"/app/terminals/" + info.ID + "/type": 200,
		"/app/terminals/nope/type":            404,
	} {
		if got := f.do(t, "POST", path, headers, `{"text": "echo typed"}`).StatusCode; got != want {
			t.Errorf("%s: %d, want %d", path, got, want)
		}
	}
	if got := f.do(t, "POST", "/app/terminals/"+info.ID+"/type", headers, `{"text": "ls\n"}`).StatusCode; got != 400 {
		t.Errorf("two lines: %d", got)
	}
	ro, _ := terminalFixture(t, true)
	if got := ro.do(t, "POST", "/app/terminals/x/type", headers, `{"text": "ls"}`).StatusCode; got != 403 {
		t.Errorf("read-only: %d", got)
	}
}
