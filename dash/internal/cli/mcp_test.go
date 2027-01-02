package cli

// X26: a harness session calls an extension's tools through `forge dash mcp`, against the real server,
// broker and command runner. The harness is this test, speaking MCP over a pipe; the page is a websocket
// client that answers the confirm dialog, as the user would.

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/fstest"
	"time"

	"github.com/coder/websocket"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/launcher"
	"github.com/Giamme/forge/dash/internal/paths"
	"github.com/Giamme/forge/dash/internal/prefs"
	"github.com/Giamme/forge/dash/internal/server"
)

const toolToken = "tool-test-token-0123456789"

const taggerManifest = `{
  "forge_dash_extension": 1, "id": "tagger", "name": "Tagger",
  "permissions": {"programs": ["git"]},
  "actions": {
    "version": {"title": "Git's version", "run": ["git", "version"]},
    "tag": {"title": "Tag the commit", "run": ["git", "tag", "{name}"], "cwd": "project", "changes": true,
            "fields": {"name": {"pattern": "^v[0-9.]{1,20}$"}}}
  },
  "tools": {
    "version": {"action": "version", "description": "Which git this machine has."},
    "tag": {"action": "tag", "description": "Tag the project's HEAD.", "fields": {"name": "The tag, such as v1.2.3"}}
  }
}`

// The drawer's tools are live: its background page answers them, so it asks nobody.
const drawerManifest = `{
  "forge_dash_extension": 1, "id": "drawer", "name": "Drawer", "background": "index.html",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "agents": {"designer": {"title": "Designer", "about": "Draws shapes", "file": "designer.md"}},
  "chats": [{"id": "draw", "title": "Draw with AI", "agent": "designer"}],
  "tools": {
    "look": {"handler": "page", "description": "A picture of the drawing.", "input": {"type": "object", "properties": {"zoom": {"type": "number"}}}},
    "draw": {"handler": "page", "description": "Draw a shape.", "changes": "document",
             "input": {"type": "object", "properties": {"shape": {"type": "string"}, "size": {"type": "integer"}}, "required": ["shape"]}}
  }
}`

// acts hands the runner the extensions' changes, as the app's extensionActs does.
type acts struct{ m *extensions.Manager }

func (a acts) PrepareAct(key, project string, params json.RawMessage) (command.ExtensionAct, error) {
	act, cerr := a.m.PrepareAct(key, project, params)
	if cerr != nil {
		return command.ExtensionAct{}, &command.Invalid{Detail: cerr.Message}
	}
	if !act.Changes {
		return command.ExtensionAct{}, &command.Invalid{Detail: "a read"}
	}
	return command.ExtensionAct{Extension: act.Extension, Argv: act.Argv, Shown: act.Shown, Dir: act.Dir, Env: act.Env,
		Stdin: act.Stdin, Timeout: act.Timeout, Destructive: act.Destructive}, nil
}

func (acts) AllowControl(string, string) (string, error) { return "", errors.New("no controls here") }

func (acts) Skills(string, string) (command.BroughtSkills, error) {
	return command.BroughtSkills{}, errors.New("no skills here")
}

// toolLab is a running app with the tagger extension allowed, and a project with one commit.
type toolLab struct {
	t        *testing.T
	port     int
	project  string
	log      *command.Log
	readOnly atomic.Bool
}

func git(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-c", "user.name=t", "-c", "user.email=t@example.com"}, args...)...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v %s", args, err, out)
	}
	return string(out)
}

func newToolLab(t *testing.T) *toolLab {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	sandbox(t)
	project, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	git(t, project, "init", "-q")
	git(t, project, "commit", "-q", "--allow-empty", "-m", "first")

	config := t.TempDir()
	prefsPath := filepath.Join(config, "prefs.json")
	for id, manifest := range map[string]string{"tagger": taggerManifest, "drawer": drawerManifest} {
		dir := filepath.Join(extensions.Dir(prefsPath), id)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, extensions.ManifestName), []byte(manifest), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html>"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "designer.md"), []byte("You draw shapes."), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	m, _ := extensions.Open(extensions.Options{Dir: extensions.Dir(prefsPath), Consent: extensions.ConsentPath(prefsPath),
		Data: filepath.Join(config, "data")})
	for _, key := range []string{"user:tagger", "user:drawer"} {
		e, ok := m.Find(key, project)
		if !ok || len(e.Problems) > 0 {
			t.Fatalf("the extension: %v %+v", ok, e.Problems)
		}
		if _, err := m.Allow(e.Key, project, e.Digest); err != nil {
			t.Fatal(err)
		}
	}

	l := &toolLab{t: t, project: project, log: command.OpenLog("")}
	hub := server.NewHub()
	hub.PageAway = 200 * time.Millisecond // a page that goes does not come back here
	runner := command.New(command.Options{Publish: hub.Publish, Forget: hub.Forget, Log: l.log, Extensions: acts{m},
		Locked: func() bool { return l.readOnly.Load() }})
	t.Cleanup(runner.Close)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	l.port = listener.Addr().(*net.TCPAddr).Port
	settings, _ := prefs.Open(filepath.Join(config, "prefs.json"))
	srv := server.New(server.Options{
		Token: toolToken, Port: l.port, Hub: hub, Prefs: settings,
		Static:     fstest.MapFS{"index.html": {Data: []byte("<!doctype html><title>app</title>")}},
		Health:     func() any { return map[string]any{"app": "forge-dash", "pid": os.Getpid()} },
		Status:     func() any { return map[string]string{} },
		Data:       func() (int, bool) { return 0, false },
		Locked:     func() bool { return l.readOnly.Load() },
		Extensions: m, Commands: runner, CommandLog: l.log,
	})
	httpServer := &http.Server{Handler: srv}
	go func() { _ = httpServer.Serve(listener) }()
	t.Cleanup(func() { _ = httpServer.Close(); hub.Close() })
	state, err := paths.StateDir()
	if err == nil {
		err = os.MkdirAll(state, 0o700)
	}
	if err == nil {
		err = launcher.WriteState(state, &launcher.State{PID: os.Getpid(), Port: l.port, Token: toolToken})
	}
	if err != nil {
		t.Fatal(err)
	}
	return l
}

func (l *toolLab) post(path string, body any, into any) int {
	l.t.Helper()
	status, err := launcher.Request(&launcher.State{Port: l.port, Token: toolToken}, http.MethodPost, path, body, into)
	if err != nil {
		l.t.Fatal(err)
	}
	return status
}

// page is a page of the app with its user, who answers each question of an AI with the next of answers (true: Run,
// false: Cancel); it runs the background pages too.
type page struct {
	conn  *websocket.Conn
	asked chan server.ToolAsk
	// live answers a live tool's call, as the extension's background page would.
	live atomic.Pointer[func(server.ToolCall) map[string]any]
}

// connect opens a window's socket and subscribes it to topics.
func (l *toolLab) connect(topics ...string) *websocket.Conn {
	l.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	self := "http://127.0.0.1:" + strconv.Itoa(l.port)
	conn, _, err := websocket.Dial(ctx, "ws://127.0.0.1:"+strconv.Itoa(l.port)+"/app/ws?page="+rand.Text(), &websocket.DialOptions{
		HTTPHeader: http.Header{"Origin": {self}, server.TokenHeader: {toolToken}}})
	if err != nil {
		l.t.Fatal(err)
	}
	conn.SetReadLimit(4 << 20) // a browser has none, and this library 32 KB
	subscribe, _ := json.Marshal(map[string]any{"type": "subscribe", "topics": topics})
	if err := conn.Write(ctx, websocket.MessageText, subscribe); err != nil {
		l.t.Fatal(err)
	}
	return conn
}

func (l *toolLab) openPage(answers ...bool) *page {
	l.t.Helper()
	conn := l.connect("background-runner", server.ToolAskTopic, server.ToolCallTopic)
	p := &page{conn: conn, asked: make(chan server.ToolAsk, 8)}
	runner, gone := make(chan struct{}), make(chan struct{})
	// The page goes before the app does, once it is done with what it was in the middle of: the AI has an answer
	// before the page hears that it arrived.
	l.t.Cleanup(func() {
		_ = conn.CloseNow()
		<-gone
	})
	go func() {
		defer close(gone)
		var once sync.Once
		next, seen := 0, map[string]bool{}
		for {
			_, data, err := conn.Read(context.Background())
			if err != nil {
				return
			}
			var m struct {
				Type  string          `json:"type"`
				Topic string          `json:"topic"`
				Data  json.RawMessage `json:"data"`
			}
			if json.Unmarshal(data, &m) != nil || m.Type != "event" {
				continue
			}
			if m.Topic == "background-runner" && strings.Contains(string(m.Data), "true") {
				once.Do(func() { close(runner) })
			}
			if m.Topic == server.ToolCallTopic {
				var call server.ToolCall
				_ = json.Unmarshal(m.Data, &call)
				if answer := p.live.Load(); answer != nil {
					body := (*answer)(call)
					body["id"] = call.ID
					l.post("/app/extensions/tool/result", body, nil)
				}
				continue
			}
			if m.Topic != server.ToolAskTopic {
				continue
			}
			var open struct {
				Asks []server.ToolAsk `json:"asks"`
			}
			_ = json.Unmarshal(m.Data, &open)
			for _, ask := range open.Asks {
				if seen[ask.ID] {
					continue
				}
				seen[ask.ID] = true
				p.asked <- ask
				confirm := next < len(answers) && answers[next]
				next++
				commandID, want := "", 200
				if confirm {
					var state command.State
					request := map[string]any{"kind": command.ExtensionKind, "extension": ask.Key, "project": ask.Project,
						"action": ask.Action, "fields": ask.Fields, "tool": ask.Tool}
					if l.post("/app/commands", request, &state) != 200 {
						l.t.Errorf("the page could not prepare the change")
					}
					commandID, want = state.ID, http.StatusAccepted
				}
				if got := l.post("/app/extensions/tool/answer", map[string]string{"id": ask.ID, "command": commandID}, nil); got != want {
					l.t.Errorf("the user's answer %v: %d, want %d", confirm, got, want)
				}
			}
		}
	}()
	select {
	case <-runner:
	case <-time.After(5 * time.Second):
		l.t.Fatal("the page was not made the runner")
	}
	return p
}

// harness speaks MCP to forge dash mcp over a pipe, as a harness session does.
type harness struct {
	t      *testing.T
	in     *io.PipeWriter
	out    *bufio.Scanner
	nextID int
}

func startHarness(t *testing.T, project string, args ...string) *harness {
	t.Helper()
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	done := make(chan struct{})
	go func() {
		defer close(done)
		code := mcp(context.Background(), append([]string{"--project", project}, args...), inR, outW, io.Discard)
		_ = outW.Close()
		if code != 0 {
			t.Errorf("mcp exited %d", code)
		}
	}()
	t.Cleanup(func() { _ = inW.Close(); <-done })
	scanner := bufio.NewScanner(outR)
	scanner.Buffer(make([]byte, 0, 64<<10), 4<<20)
	return &harness{t: t, in: inW, out: scanner}
}

type rpcAnswer struct {
	ID     int             `json:"id"`
	Result json.RawMessage `json:"result"`
	Error  *rpcError       `json:"error"`
}

func (h *harness) ask(method string, params any) rpcAnswer {
	h.t.Helper()
	h.nextID++
	message, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": h.nextID, "method": method, "params": params})
	if _, err := h.in.Write(append(message, '\n')); err != nil {
		h.t.Fatal(err)
	}
	if !h.out.Scan() {
		h.t.Fatalf("%s: no answer", method)
	}
	var answer rpcAnswer
	if err := json.Unmarshal(h.out.Bytes(), &answer); err != nil || answer.ID != h.nextID {
		h.t.Fatalf("%s: answered %s", method, h.out.Bytes())
	}
	return answer
}

type callResult struct {
	Content []struct {
		Type string `json:"type"`
		Text string `json:"text"`
		Data string `json:"data"`
		Mime string `json:"mimeType"`
	} `json:"content"`
	IsError bool `json:"isError"`
}

func (h *harness) call(name string, arguments map[string]any) callResult {
	h.t.Helper()
	answer := h.ask("tools/call", map[string]any{"name": name, "arguments": arguments})
	var r callResult
	if answer.Error != nil || json.Unmarshal(answer.Result, &r) != nil || len(r.Content) == 0 {
		h.t.Fatalf("tools/call %s: %+v %s", name, answer.Error, answer.Result)
	}
	return r
}

func TestAHarnessCallsAnExtensionsToolsUnderItsRules(t *testing.T) {
	l := newToolLab(t)
	h := startHarness(t, l.project)

	// The handshake of the versions before 2026-07-28, and server/discover for that one.
	var init struct {
		ProtocolVersion string         `json:"protocolVersion"`
		Capabilities    map[string]any `json:"capabilities"`
	}
	if a := h.ask("initialize", map[string]any{"protocolVersion": "2025-06-18", "capabilities": map[string]any{},
		"clientInfo": map[string]string{"name": "fake", "version": "1"}}); a.Error != nil || json.Unmarshal(a.Result, &init) != nil ||
		init.ProtocolVersion != "2025-06-18" || init.Capabilities["tools"] == nil {
		t.Fatalf("initialize: %+v %s", a.Error, a.Result)
	}
	var discover struct {
		SupportedVersions []string `json:"supportedVersions"`
		ResultType        string   `json:"resultType"`
	}
	if a := h.ask("server/discover", map[string]any{}); a.Error != nil || json.Unmarshal(a.Result, &discover) != nil ||
		discover.SupportedVersions[0] != "2026-07-28" || discover.ResultType != "complete" {
		t.Fatalf("server/discover: %+v %s", a.Error, a.Result)
	}
	if a := h.ask("tools/list", map[string]any{"_meta": map[string]any{"io.modelcontextprotocol/protocolVersion": "2099-01-01"}}); a.Error == nil ||
		a.Error.Code != rpcUnsupportedVersion {
		t.Fatalf("an unknown version: %+v", a)
	}

	// The tools, as the manifest describes them and the action declares them.
	var list struct {
		Tools []mcpTool `json:"tools"`
	}
	a := h.ask("tools/list", map[string]any{"_meta": map[string]any{"io.modelcontextprotocol/protocolVersion": "2026-07-28",
		"io.modelcontextprotocol/clientCapabilities": map[string]any{}}})
	if a.Error != nil || json.Unmarshal(a.Result, &list) != nil || len(list.Tools) != 4 {
		t.Fatalf("tools/list: %+v %s", a.Error, a.Result)
	}
	tag, version := list.Tools[2], list.Tools[3]
	if tag.Name != "tagger__tag" || version.Name != "tagger__version" || tag.Annotations["readOnlyHint"] != false ||
		version.Annotations["readOnlyHint"] != true || !strings.Contains(tag.Description, "git tag {name}") ||
		!strings.Contains(tag.Description, "confirms") || fmt.Sprint(tag.InputSchema["required"]) != "[name]" {
		t.Fatalf("the tools: %+v", list.Tools)
	}

	// A read runs at once, and is logged with its tool.
	if r := h.call("tagger__version", nil); r.IsError || !strings.Contains(r.Content[0].Text, "git version") {
		t.Fatalf("a read: %+v", r)
	}
	if entries := l.log.Recent(); len(entries) != 1 || entries[0].Tool != "tagger__version" || entries[0].Extension != "tagger" {
		t.Fatalf("the log after a read: %+v", entries)
	}

	// A change with no window to ask in runs nothing.
	if r := h.call("tagger__tag", map[string]any{"name": "v1.0.0"}); !r.IsError || !strings.Contains(r.Content[0].Text, "no window") {
		t.Fatalf("a change with no page: %+v", r)
	}

	// The user declines, then confirms: the change runs only then, with the exact line shown first.
	p := l.openPage(false, true)
	if r := h.call("tagger__tag", map[string]any{"name": "v1.0.0"}); !r.IsError || !strings.Contains(r.Content[0].Text, "declined") {
		t.Fatalf("declined: %+v", r)
	}
	if ask := <-p.asked; ask.Line != "git tag v1.0.0" || ask.Extension != "Tagger" || ask.ActionTitle != "Tag the commit" {
		t.Fatalf("the dialog was asked %+v", ask)
	}
	if tags := git(t, l.project, "tag", "--list"); tags != "" {
		t.Fatalf("a declined change ran: %q", tags)
	}
	if r := h.call("tagger__tag", map[string]any{"name": "v1.0.0"}); r.IsError {
		t.Fatalf("confirmed: %+v", r)
	}
	<-p.asked
	if tags := git(t, l.project, "tag", "--list"); strings.TrimSpace(tags) != "v1.0.0" {
		t.Fatalf("the confirmed change: tags %q", tags)
	}
	if entries := l.log.Recent(); len(entries) != 2 || entries[0].Tool != "tagger__tag" || entries[0].Line != "git tag v1.0.0" { // newest first
		t.Fatalf("the log after the change: %+v", entries)
	}

	// The field's pattern holds, and read-only mode refuses a change before anyone is asked.
	if r := h.call("tagger__tag", map[string]any{"name": "--delete"}); !r.IsError || !strings.Contains(r.Content[0].Text, "Refused") {
		t.Fatalf("a field off its pattern: %+v", r)
	}
	l.readOnly.Store(true)
	if r := h.call("tagger__tag", map[string]any{"name": "v2.0.0"}); !r.IsError || !strings.Contains(r.Content[0].Text, "read-only") {
		t.Fatalf("read-only: %+v", r)
	}
	if r := h.call("tagger__version", nil); r.IsError {
		t.Fatalf("a read in read-only mode: %+v", r)
	}
	if r := h.call("nobody__nothing", nil); !r.IsError {
		t.Fatalf("an unknown tool: %+v", r)
	}
	select {
	case ask := <-p.asked:
		t.Fatalf("asked again: %+v", ask)
	default:
	}
	l.readOnly.Store(false)

	// The same through ext tools and ext call.
	if code, out, _ := runCLI("ext", "tools", "--project", l.project); code != 0 || !strings.Contains(out, "tagger__tag") || !strings.Contains(out, "asks you first") {
		t.Fatalf("ext tools: %d %q", code, out)
	}
	if code, out, _ := runCLI("ext", "call", "tagger__version", "--project", l.project); code != 0 || !strings.Contains(out, "git version") {
		t.Fatalf("ext call: %d %q", code, out)
	}
	if code, _, errOut := runCLI("ext", "call", "tagger__tag", "name=-x", "--project", l.project); code != exitRefused || errOut == "" {
		t.Fatalf("ext call off the pattern: %d %q", code, errOut)
	}
}

// Every window has the question, one opened meanwhile too. The first answer counts, and takes it from the others.
func TestAnAIsQuestionIsInEveryWindow(t *testing.T) {
	l := newToolLab(t)
	h := startHarness(t, l.project)
	open := func(conn *websocket.Conn) (asks []server.ToolAsk) {
		t.Helper()
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		for {
			_, data, err := conn.Read(ctx)
			if err != nil {
				t.Fatal(err)
			}
			var m struct {
				Topic string `json:"topic"`
				Data  struct {
					Asks []server.ToolAsk `json:"asks"`
				} `json:"data"`
			}
			if json.Unmarshal(data, &m) == nil && m.Topic == server.ToolAskTopic {
				return m.Data.Asks
			}
		}
	}
	oldest := l.connect(server.ToolAskTopic)
	defer oldest.CloseNow()
	if asks := open(oldest); len(asks) != 0 {
		t.Fatalf("a window with no AI that waits: %+v", asks)
	}
	answered := make(chan callResult, 1)
	go func() { answered <- h.call("tagger__tag", map[string]any{"name": "v1.0.0"}) }()
	asks := open(oldest)
	if len(asks) != 1 || asks[0].Line != "git tag v1.0.0" {
		t.Fatalf("the oldest window has %+v", asks)
	}
	later := l.connect(server.ToolAskTopic)
	defer later.CloseNow()
	if got := open(later); len(got) != 1 || got[0].ID != asks[0].ID {
		t.Fatalf("a window opened meanwhile has %+v", got)
	}
	// What the user confirms must be there, and be the change that the AI asked for.
	answer := func(commandID string) int {
		t.Helper()
		return l.post("/app/extensions/tool/answer", map[string]string{"id": asks[0].ID, "command": commandID}, nil)
	}
	prepare := func(tool string) string {
		t.Helper()
		var state command.State
		if status := l.post("/app/commands", map[string]any{"kind": command.ExtensionKind, "extension": asks[0].Key, "project": l.project,
			"action": "tag", "fields": map[string]any{"name": "v1.0.0"}, "tool": tool}, &state); status != http.StatusOK {
			t.Fatalf("prepare: %d", status)
		}
		return state.ID
	}
	if none, other := answer("nothing"), answer(prepare("tagger__other")); none != http.StatusNotFound || other != http.StatusBadRequest {
		t.Fatalf("a command that is gone: %d, one of another tool: %d", none, other)
	}
	if status := answer(prepare("tagger__tag")); status != http.StatusAccepted {
		t.Fatalf("confirmed in the window opened meanwhile: %d", status)
	}
	if status := answer(""); status != http.StatusGone {
		t.Fatalf("declined in the other window after that: %d", status)
	}
	for _, window := range []*websocket.Conn{oldest, later} {
		if asks := open(window); len(asks) != 0 {
			t.Fatalf("a window still has %+v", asks)
		}
	}
	if r := <-answered; r.IsError {
		t.Fatalf("the AI was answered %+v", r)
	}
	if tags := git(t, l.project, "tag", "--list"); strings.TrimSpace(tags) != "v1.0.0" {
		t.Fatalf("the confirmed change: tags %q", tags)
	}
}

func TestAHarnessUsesALiveToolOfThePage(t *testing.T) {
	l := newToolLab(t)
	h := startHarness(t, l.project, "--extension", "drawer")
	h.ask("initialize", map[string]any{"protocolVersion": "2025-06-18", "capabilities": map[string]any{},
		"clientInfo": map[string]string{"name": "fake-code", "title": "Fake Code", "version": "1"}})
	var list struct {
		Tools []mcpTool `json:"tools"`
	}
	// Narrowed to one extension, with the schema the manifest gives each tool.
	if a := h.ask("tools/list", map[string]any{}); a.Error != nil || json.Unmarshal(a.Result, &list) != nil || len(list.Tools) != 2 ||
		list.Tools[0].Name != "drawer__draw" || fmt.Sprint(list.Tools[0].InputSchema["required"]) != "[shape]" || list.Tools[1].Annotations["readOnlyHint"] != true {
		t.Fatalf("tools/list: %+v %s", a.Error, a.Result)
	}
	if r := h.call("tagger__version", nil); !r.IsError || !strings.Contains(r.Content[0].Text, "no tool") {
		t.Fatalf("a tool that was not offered: %+v", r)
	}
	if r := h.call("drawer__look", nil); !r.IsError || !strings.Contains(r.Content[0].Text, "forge dash open") {
		t.Fatalf("with no window: %+v", r)
	}

	p := l.openPage()
	calls := make(chan server.ToolCall, 4)
	answer := func(c server.ToolCall) map[string]any {
		calls <- c
		if c.Tool == "look" {
			return map[string]any{"content": []map[string]string{{"type": "text", "text": "one circle"}, {"type": "image", "mime": "image/png", "data": "iVBORw0="}}}
		}
		if c.Input["shape"] == "hexagon" {
			return map[string]any{"error": map[string]string{"kind": "invalid", "message": "a shape is circle or square"}}
		}
		return map[string]any{"content": []map[string]string{{"type": "text", "text": "drawn"}}}
	}
	p.live.Store(&answer)
	if r := h.call("drawer__look", map[string]any{"zoom": 2}); r.IsError || len(r.Content) != 2 || r.Content[1].Type != "image" || r.Content[1].Mime != "image/png" || r.Content[1].Data != "iVBORw0=" {
		t.Fatalf("a picture: %+v", r)
	}
	if c := <-calls; c.Project != filepath.ToSlash(l.project) || c.Key != "user:drawer" || c.By != "Fake Code" || c.Changes || fmt.Sprint(c.Input["zoom"]) != "2" {
		t.Fatalf("the page was asked %+v", c)
	}
	// A change to the extension's own document asks nobody.
	if r := h.call("drawer__draw", map[string]any{"shape": "circle", "size": 40}); r.IsError || r.Content[0].Text != "drawn" {
		t.Fatalf("a change: %+v", r)
	}
	if c := <-calls; !c.Changes || c.Talk != "" {
		t.Fatalf("the page was asked %+v", c)
	}
	// The agent of a chat of the app's says which chat it is in.
	if r := startHarness(t, l.project, "--extension", "drawer", "--by", "Designer", "--talk", "0a1b2c3d4e5f").call("drawer__look", nil); r.IsError {
		t.Fatalf("a look from a chat: %+v", r)
	}
	if c := <-calls; c.By != "Designer" || c.Talk != "0a1b2c3d4e5f" {
		t.Fatalf("the page was asked %+v", c)
	}
	if r := h.call("drawer__draw", map[string]any{"shape": "hexagon"}); !r.IsError || !strings.Contains(r.Content[0].Text, "circle or square") {
		t.Fatalf("the page's refusal: %+v", r)
	}
	<-calls
	// An answer that is none is told at once: the AI does not wait until the tool's time is over.
	odd := func(call server.ToolCall) map[string]any {
		calls <- call
		return map[string]any{"content": []any{map[string]any{"type": "text", "text": map[string]any{}}}}
	}
	p.live.Store(&odd)
	if r := h.call("drawer__look", nil); !r.IsError || !strings.Contains(r.Content[0].Text, "texts and pictures only") {
		t.Fatalf("an answer that is none: %+v", r)
	}
	<-calls
	p.live.Store(&answer)
	// One that is too large to take says so, for the page to tell the AI.
	huge := map[string]any{"id": "x", "content": []any{map[string]any{"type": "text", "text": strings.Repeat("x", 23<<20)}}}
	if status := l.post("/app/extensions/tool/result", huge, nil); status != http.StatusRequestEntityTooLarge {
		t.Fatalf("an answer of 23 MB: %d", status)
	}
	// The input is held to the schema before the page hears of it.
	for _, input := range []map[string]any{{}, {"shape": 3}, {"shape": "circle", "colour": "red"}} {
		if r := h.call("drawer__draw", input); !r.IsError {
			t.Fatalf("%v: %+v", input, r)
		}
	}
	// Forge itself may look from a chat that it answers, and hands over what the extension's own AI makes.
	t.Setenv(planningVariable, "1")
	if code, _, errOut := runCLI("ext", "call", "drawer__draw", "shape=circle", "--project", l.project); code != exitRefused || !strings.Contains(errOut, "nothing was changed: Drawer makes this itself") || !strings.Contains(errOut, "forge-suggest block for `drawer`") {
		t.Fatalf("forge drew by itself: %d %q", code, errOut)
	}
	if code, _, errOut := runCLI("ext", "call", "drawer__look", "--project", l.project); code != 0 {
		t.Fatalf("forge may not look: %d %q", code, errOut)
	}
	if c := <-calls; c.Tool != "look" {
		t.Fatalf("the page was asked %+v", c)
	}
	t.Setenv(planningVariable, "")
	// From the command line, with the values typed by the schema.
	if code, out, errOut := runCLI("ext", "call", "drawer__draw", "shape=circle", "size=12", "--project", l.project); code != 0 || !strings.Contains(out, "drawn") {
		t.Fatalf("ext call: %d %q %q", code, out, errOut)
	}
	if c := <-calls; fmt.Sprint(c.Input["size"]) != "12" || c.By != "forge dash ext call" {
		t.Fatalf("the page was asked %+v", c)
	}
	// As an agent whose harness takes no tools server calls it: the whole input on the standard input,
	// under the agent's name, and a picture in a file it can look at.
	withStdin(t, `{"shape": "square", "size": 7}`)
	if code, out, errOut := runCLI("ext", "call", "drawer__draw", "--fields", "-", "--by", "Designer", "--talk", "../0a1b", "--project", l.project); code != 0 || !strings.Contains(out, "drawn") {
		t.Fatalf("ext call --fields -: %d %q %q", code, out, errOut)
	}
	if c := <-calls; c.By != "Designer" || c.Talk != "" || c.Input["shape"] != "square" || fmt.Sprint(c.Input["size"]) != "7" { // no chat has such a key
		t.Fatalf("the page was asked %+v", c)
	}
	// A large one comes through whole, and one that is too large is told of as that.
	long := strings.Repeat("x", 300<<10)
	withStdin(t, `{"shape": "`+long+`"}`)
	if code, out, errOut := runCLI("ext", "call", "drawer__draw", "--fields", "-", "--project", l.project); code != 0 || !strings.Contains(out, "drawn") {
		t.Fatalf("ext call --fields - of 300 KB: %d %q %q", code, out, errOut)
	}
	if c := <-calls; c.Input["shape"] != long {
		t.Fatalf("the page was asked with %d bytes of %d", len(fmt.Sprint(c.Input["shape"])), len(long))
	}
	withStdin(t, `{"shape": "`+strings.Repeat("x", server.MaxFields)+`"}`)
	if code, _, errOut := runCLI("ext", "call", "drawer__draw", "--fields", "-", "--project", l.project); code == 0 || !strings.Contains(errOut, "more than 1024 KB") {
		t.Fatalf("ext call --fields - of more than a call takes: %d %q", code, errOut)
	}
	withStdin(t, "")
	code, out, errOut := runCLI("ext", "call", "drawer__look", "--fields", "-", "--project", l.project)
	<-calls
	_, picture, found := strings.Cut(out, "[a picture, image/png, 0 KB: ")
	picture = strings.TrimSuffix(strings.TrimSpace(picture), "]")
	if code != 0 || !found || !strings.HasSuffix(picture, ".png") {
		t.Fatalf("ext call of a picture: %d %q %q", code, out, errOut)
	}
	t.Cleanup(func() { _ = os.Remove(picture) })
	if data, err := os.ReadFile(picture); err != nil || string(data) != "\x89PNG\r" {
		t.Fatalf("the picture in its file: %q %v", data, err)
	}
	l.readOnly.Store(true)
	if r := h.call("drawer__draw", map[string]any{"shape": "circle"}); !r.IsError || !strings.Contains(r.Content[0].Text, "read-only") {
		t.Fatalf("read-only: %+v", r)
	}
	if r := h.call("drawer__look", nil); r.IsError {
		t.Fatalf("a look in read-only mode: %+v", r)
	}
	select {
	case ask := <-p.asked:
		t.Fatalf("the user was asked: %+v", ask)
	default:
	}
}

// withStdin gives the program text as its standard input.
func withStdin(t *testing.T, text string) {
	t.Helper()
	file, err := os.CreateTemp(t.TempDir(), "stdin")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.WriteString(text); err != nil {
		t.Fatal(err)
	}
	if _, err := file.Seek(0, 0); err != nil {
		t.Fatal(err)
	}
	was := os.Stdin
	os.Stdin = file
	t.Cleanup(func() { os.Stdin = was; _ = file.Close() })
}

// The window that is at an AI's call may be closed, or ended by the system: the AI does not wait until the tool's time is over.
func TestAnAIHearsThatTheWindowAtItsCallIsGone(t *testing.T) {
	l := newToolLab(t)
	p := l.openPage()
	over := make(chan struct{})
	ends := func(server.ToolCall) map[string]any {
		_ = p.conn.CloseNow()
		<-over
		return map[string]any{}
	}
	p.live.Store(&ends)
	code, out, errOut := runCLI("ext", "call", "drawer__look", "--project", l.project)
	close(over)
	if code == 0 || !strings.Contains(errOut, "the window in which Drawer was at this is gone") {
		t.Fatalf("%d %q %q", code, out, errOut)
	}
}

func TestWithNoAppTheHarnessIsToldSo(t *testing.T) {
	sandbox(t)
	h := startHarness(t, t.TempDir())
	var list struct {
		Tools []mcpTool `json:"tools"`
	}
	if a := h.ask("tools/list", map[string]any{}); a.Error != nil || json.Unmarshal(a.Result, &list) != nil || len(list.Tools) != 0 {
		t.Fatalf("tools/list: %+v %s", a.Error, a.Result)
	}
	if r := h.call("tagger__version", nil); !r.IsError || !strings.Contains(r.Content[0].Text, "not running") {
		t.Fatalf("a call: %+v", r)
	}
	if a := h.ask("no/such", map[string]any{}); a.Error == nil || a.Error.Code != rpcNoMethod {
		t.Fatalf("an unknown method: %+v", a)
	}
	if code, _, _ := runCLI("ext", "call", "tagger__version"); code != exitNoApp {
		t.Fatalf("ext call with no app: %d", code)
	}
}
