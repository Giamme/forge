package cli

// X26: a harness session calls an extension's tools through `forge dash mcp`, against the real server,
// broker and command runner. The harness is this test, speaking MCP over a pipe; the page is a websocket
// client that answers the confirm dialog, as the user would.

import (
	"bufio"
	"context"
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
	dir := filepath.Join(extensions.Dir(prefsPath), "tagger")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, extensions.ManifestName), []byte(taggerManifest), 0o644); err != nil {
		t.Fatal(err)
	}
	m, _ := extensions.Open(extensions.Options{Dir: extensions.Dir(prefsPath), Consent: extensions.ConsentPath(prefsPath),
		Data: filepath.Join(config, "data")})
	e, ok := m.Find("user:tagger", project)
	if !ok || len(e.Problems) > 0 {
		t.Fatalf("the extension: %v %+v", ok, e.Problems)
	}
	if _, err := m.Allow(e.Key, project, e.Digest); err != nil {
		t.Fatal(err)
	}

	l := &toolLab{t: t, project: project, log: command.OpenLog("")}
	hub := server.NewHub()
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

// page is the app's page as the user's: it runs the background pages, so it is the one asked, and
// answers each ask with the next of answers (true: Run, false: Cancel).
type page struct {
	conn  *websocket.Conn
	asked chan server.ToolAsk
}

func (l *toolLab) openPage(answers ...bool) *page {
	l.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	self := "http://127.0.0.1:" + strconv.Itoa(l.port)
	conn, _, err := websocket.Dial(ctx, "ws://127.0.0.1:"+strconv.Itoa(l.port)+"/app/ws", &websocket.DialOptions{
		HTTPHeader: http.Header{"Origin": {self}, "Cookie": {server.CookieName(l.port) + "=" + toolToken}}})
	if err != nil {
		l.t.Fatal(err)
	}
	subscribe, _ := json.Marshal(map[string]any{"type": "subscribe", "topics": []string{"background-runner", server.ToolAskTopic}})
	if err := conn.Write(ctx, websocket.MessageText, subscribe); err != nil {
		l.t.Fatal(err)
	}
	p := &page{conn: conn, asked: make(chan server.ToolAsk, 8)}
	runner := make(chan struct{})
	go func() {
		var once sync.Once
		next := 0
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
			if m.Topic != server.ToolAskTopic {
				continue
			}
			var ask server.ToolAsk
			_ = json.Unmarshal(m.Data, &ask)
			p.asked <- ask
			confirm := next < len(answers) && answers[next]
			next++
			commandID := ""
			if confirm {
				var state command.State
				request := map[string]any{"kind": command.ExtensionKind, "extension": ask.Key, "project": ask.Project,
					"action": ask.Action, "fields": ask.Fields, "tool": ask.Tool}
				if l.post("/app/commands", request, &state) != 200 || l.post("/app/commands/"+state.ID+"/run", map[string]any{}, nil) != http.StatusAccepted {
					l.t.Errorf("the page could not run the confirmed change")
				}
				commandID = state.ID
			}
			l.post("/app/extensions/tool/answer", map[string]string{"id": ask.ID, "command": commandID}, nil)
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

func startHarness(t *testing.T, project string) *harness {
	t.Helper()
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	done := make(chan struct{})
	go func() {
		defer close(done)
		code := mcp(context.Background(), []string{"--project", project}, inR, outW, io.Discard)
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
	} `json:"content"`
	IsError bool `json:"isError"`
}

func (h *harness) call(name string, arguments map[string]any) callResult {
	h.t.Helper()
	answer := h.ask("tools/call", map[string]any{"name": name, "arguments": arguments})
	var r callResult
	if answer.Error != nil || json.Unmarshal(answer.Result, &r) != nil || len(r.Content) != 1 {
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
	if a.Error != nil || json.Unmarshal(a.Result, &list) != nil || len(list.Tools) != 2 {
		t.Fatalf("tools/list: %+v %s", a.Error, a.Result)
	}
	tag, version := list.Tools[0], list.Tools[1]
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
	_ = p.conn.CloseNow()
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
