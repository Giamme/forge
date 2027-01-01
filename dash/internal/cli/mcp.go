package cli

// `forge dash mcp` (X26): the extensions' tools for a harness session, as an MCP server on the standard
// input and output. A harness starts it (claude mcp add forge-dash -- forge dash mcp) in the project it
// works in; each tools/list and tools/call goes to the running app, which checks the call against the
// manifest and the user's consent, runs a read at once, and asks the user before a change. This
// program holds nothing: no token of its own beyond the app's state file, no extension code.
//
// It speaks MCP 2026-07-28, where each request carries its protocol version and there is no
// handshake (server/discover tells what it takes), and the versions before it, which start with
// initialize. Messages are JSON-RPC 2.0, one per line.

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
	"sync"

	"github.com/Giamme/forge/dash/internal/buildinfo"
	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/launcher"
	"github.com/Giamme/forge/dash/internal/server"
)

// mcpVersions are the protocol versions it speaks, newest first.
var mcpVersions = []string{"2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"}

// mcpStateless is the first version with no initialize: each request names its version in _meta.
const mcpStateless = "2026-07-28"

const (
	rpcParseError    = -32700
	rpcNoMethod      = -32601
	rpcInvalidParams = -32602
	// rpcUnsupportedVersion is MCP's UnsupportedProtocolVersionError (2026-07-28).
	rpcUnsupportedVersion = -32022
)

const mcpInstructions = "Tools of the forge dashboard app's extensions, for the project this session works in. " +
	"A tool that reads answers at once. A tool that changes an extension's own document (a design, a drawing) does it " +
	"at once too, and the user can undo it there. Any other tool that changes something runs only once the user " +
	"confirms its exact command line in the app, and waits for that; when the user declines, nothing ran. The app " +
	"must be running (forge dash open)."

type rpcMessage struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data,omitempty"`
}

// mcpServer answers one harness session.
type mcpServer struct {
	project string
	// extension and tools narrow what is offered: a chat of an extension gets that extension's tools,
	// and of those the ones the chat names. by is who calls, when the command line says it, and talk the
	// key of the chat it is in.
	extension string
	tools     []string
	by        string
	talk      string
	app       func() *launcher.State
	out       io.Writer
	outMu     sync.Mutex
	mu        sync.Mutex
	calls     map[string]context.CancelFunc // calls in flight, by their id, for notifications/cancelled
	wg        sync.WaitGroup
}

// mcp is `forge dash mcp [--project DIR] [--extension ID] [--tools NAME,…] [--by NAME] [--talk CHAT]`.
func mcp(ctx context.Context, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	flags, positional, err := options(args, map[string]bool{"project": true, "extension": true, "tools": true, "by": true, "talk": true}, map[string]bool{})
	if err != nil {
		return usageError(stderr, "%v", err)
	}
	if len(positional) > 0 {
		return usageError(stderr, "mcp takes no argument")
	}
	project, err := projectOf(flags["project"])
	if err != nil {
		fmt.Fprintf(stderr, "forge dash mcp: %v\n", err)
		return launcher.ExitUsage
	}
	s := &mcpServer{project: project, extension: flags["extension"], by: flags["by"], talk: flags["talk"], app: running, out: stdout, calls: map[string]context.CancelFunc{}}
	for _, name := range strings.Split(flags["tools"], ",") {
		if name = strings.TrimSpace(name); name != "" {
			s.tools = append(s.tools, name)
		}
	}
	s.serve(ctx, stdin)
	return launcher.ExitOK
}

// serve reads messages until the input ends, answering each request on its own, so a change that
// waits for the user holds up nothing else.
func (s *mcpServer) serve(ctx context.Context, in io.Reader) {
	scanner := bufio.NewScanner(in)
	scanner.Buffer(make([]byte, 0, 64<<10), 4<<20)
	for scanner.Scan() {
		line := scanner.Bytes()
		if len(line) == 0 {
			continue
		}
		var m rpcMessage
		if err := json.Unmarshal(line, &m); err != nil {
			s.reply(json.RawMessage("null"), nil, &rpcError{Code: rpcParseError, Message: "a message is one JSON-RPC object per line"})
			continue
		}
		if m.Method == "" {
			continue // an answer to nothing we asked
		}
		if len(m.ID) == 0 {
			s.notified(m)
			continue
		}
		callCtx, cancel := context.WithCancel(ctx)
		s.mu.Lock()
		s.calls[string(m.ID)] = cancel
		s.mu.Unlock()
		s.wg.Add(1)
		go func() {
			defer s.wg.Done()
			defer func() {
				s.mu.Lock()
				delete(s.calls, string(m.ID))
				s.mu.Unlock()
				cancel()
			}()
			result, rerr := s.handle(callCtx, m)
			s.reply(m.ID, result, rerr)
		}()
	}
	s.wg.Wait()
}

// notified takes a notification: only a cancellation does anything.
func (s *mcpServer) notified(m rpcMessage) {
	if m.Method != "notifications/cancelled" {
		return
	}
	var p struct {
		RequestID json.RawMessage `json:"requestId"`
	}
	if json.Unmarshal(m.Params, &p) != nil {
		return
	}
	s.mu.Lock()
	cancel := s.calls[string(p.RequestID)]
	s.mu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (s *mcpServer) reply(id json.RawMessage, result any, rerr *rpcError) {
	answer := map[string]any{"jsonrpc": "2.0", "id": id}
	if rerr != nil {
		answer["error"] = rerr
	} else {
		answer["result"] = result
	}
	body, _ := json.Marshal(answer)
	s.outMu.Lock()
	defer s.outMu.Unlock()
	_, _ = s.out.Write(append(body, '\n'))
}

// requestMeta is what a 2026-07-28 request says of itself.
type requestMeta struct {
	Version string     `json:"io.modelcontextprotocol/protocolVersion"`
	Client  clientInfo `json:"io.modelcontextprotocol/clientInfo"`
}

// clientInfo is a harness's own name, as MCP gives it.
type clientInfo struct {
	Name  string `json:"name"`
	Title string `json:"title"`
}

// called keeps who calls, for the app to show, unless the command line named them.
func (s *mcpServer) called(c clientInfo) {
	name := c.Title
	if name == "" {
		name = c.Name
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.by == "" {
		s.by = name
	}
}

// offered says whether this server offers the tool.
func (s *mcpServer) offered(t extensions.ToolInfo) bool {
	if s.extension != "" && t.Extension != s.extension && t.Key != s.extension {
		return false
	}
	return len(s.tools) == 0 || slices.Contains(s.tools, t.Tool) || slices.Contains(s.tools, t.Name)
}

func (s *mcpServer) handle(ctx context.Context, m rpcMessage) (any, *rpcError) {
	var p struct {
		Meta *requestMeta `json:"_meta"`
	}
	_ = json.Unmarshal(m.Params, &p)
	if p.Meta != nil && p.Meta.Version != "" && !slices.Contains(mcpVersions, p.Meta.Version) {
		return nil, &rpcError{Code: rpcUnsupportedVersion, Message: "unsupported protocol version",
			Data: map[string]any{"supported": mcpVersions, "requested": p.Meta.Version}}
	}
	if p.Meta != nil {
		s.called(p.Meta.Client)
	}
	switch m.Method {
	case "initialize":
		return s.initialize(m.Params), nil
	case "server/discover":
		return s.complete(map[string]any{
			"supportedVersions": mcpVersions, "capabilities": s.capabilities(), "instructions": mcpInstructions,
			"ttlMs": 0, "cacheScope": "private",
		}), nil
	case "ping":
		return map[string]any{}, nil
	case "tools/list":
		return s.list(ctx)
	case "tools/call":
		return s.call(ctx, m.Params)
	case "resources/list", "prompts/list":
		return nil, &rpcError{Code: rpcNoMethod, Message: "only tools are offered"}
	}
	return nil, &rpcError{Code: rpcNoMethod, Message: "no method " + m.Method}
}

func (s *mcpServer) capabilities() map[string]any {
	return map[string]any{"tools": map[string]any{"listChanged": false}}
}

func (s *mcpServer) info() map[string]any {
	return map[string]any{"name": "forge-dash", "title": "forge dashboard extensions", "version": buildinfo.Describe()}
}

// complete marks a result as 2026-07-28 wants (resultType, the server's name); older clients ignore both.
func (s *mcpServer) complete(result map[string]any) map[string]any {
	result["resultType"] = "complete"
	result["_meta"] = map[string]any{"io.modelcontextprotocol/serverInfo": s.info()}
	return result
}

// initialize answers the handshake of the versions before 2026-07-28: the client's version when it is
// one of them, else the newest of them.
func (s *mcpServer) initialize(raw json.RawMessage) map[string]any {
	var p struct {
		Version string     `json:"protocolVersion"`
		Client  clientInfo `json:"clientInfo"`
	}
	_ = json.Unmarshal(raw, &p)
	s.called(p.Client)
	version := mcpVersions[1]
	if p.Version != mcpStateless && slices.Contains(mcpVersions, p.Version) {
		version = p.Version
	}
	return map[string]any{"protocolVersion": version, "capabilities": s.capabilities(), "serverInfo": s.info(),
		"instructions": mcpInstructions}
}

// mcpTool is a tool as tools/list gives it.
type mcpTool struct {
	Name        string         `json:"name"`
	Title       string         `json:"title,omitempty"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
	Annotations map[string]any `json:"annotations"`
}

func (s *mcpServer) list(ctx context.Context) (any, *rpcError) {
	tools := []mcpTool{}
	if app := s.app(); app != nil {
		list, err := listToolsOf(ctx, app, s.project)
		if err != nil {
			return nil, &rpcError{Code: -32000, Message: err.Error()}
		}
		for _, t := range list.Tools {
			if !s.offered(t) {
				continue
			}
			annotations := map[string]any{"title": t.Title, "readOnlyHint": !t.Changes, "openWorldHint": !t.Page}
			if t.Changes {
				annotations["destructiveHint"] = t.Destructive
			}
			tools = append(tools, mcpTool{Name: t.Name, Title: t.Title, Description: t.Description, InputSchema: t.Input, Annotations: annotations})
		}
	}
	return s.complete(map[string]any{"tools": tools, "ttlMs": 0, "cacheScope": "private"}), nil
}

// text is a tool's answer as MCP content: one text block; isError when it did not run or failed.
func (s *mcpServer) text(message string, failed bool) map[string]any {
	return s.complete(map[string]any{"content": []map[string]any{{"type": "text", "text": message}}, "isError": failed})
}

func (s *mcpServer) call(ctx context.Context, raw json.RawMessage) (any, *rpcError) {
	var p struct {
		Name      string         `json:"name"`
		Arguments map[string]any `json:"arguments"`
	}
	if err := json.Unmarshal(raw, &p); err != nil || p.Name == "" {
		return nil, &rpcError{Code: rpcInvalidParams, Message: "tools/call takes {name, arguments}"}
	}
	app := s.app()
	if app == nil {
		return s.text("The forge dashboard app is not running, so its extensions' tools cannot run. Ask the user to start it (forge dash open).", true), nil
	}
	ctx, cancel := context.WithTimeout(ctx, toolCallWait)
	defer cancel()
	if s.extension != "" || len(s.tools) > 0 {
		// Only what tools/list offered: the rest is another extension's, or not for this session.
		list, err := listToolsOf(ctx, app, s.project)
		if err != nil {
			return s.text(err.Error(), true), nil
		}
		if !slices.ContainsFunc(list.Tools, func(t extensions.ToolInfo) bool { return t.Name == p.Name && s.offered(t) }) {
			return s.text("There is no tool "+p.Name+" here.", true), nil
		}
	}
	s.mu.Lock()
	by := s.by
	s.mu.Unlock()
	answer, err := callToolOf(ctx, app, p.Name, p.Arguments, toolCall{project: s.project, by: by, talk: s.talk})
	if err != nil {
		if ctx.Err() != nil {
			return s.text("The call was cancelled or ran out of time; a change the user confirmed may still have run: the app's command log says.", true), nil
		}
		return s.text(err.Error(), true), nil
	}
	switch {
	case answer.Error != nil:
		return s.text(fmt.Sprintf("Refused (%s): %s", answer.Error.Kind, answer.Error.Message), true), nil
	case answer.Declined:
		return s.text("The user declined in the app: nothing ran. Do not ask again unless the user wants it.", true), nil
	case len(answer.Content) > 0:
		return s.complete(map[string]any{"content": blocks(answer.Content), "isError": false}), nil
	case answer.Result == nil && answer.Error == nil && answer.State == "":
		return s.text("Done.", false), nil
	case answer.Result == nil:
		return s.text("The app gave no result.", true), nil
	}
	r := answer.Result
	text := r.Stdout
	if r.Stderr != "" {
		if text != "" && text[len(text)-1] != '\n' {
			text += "\n"
		}
		text += "[stderr]\n" + r.Stderr
	}
	if r.Truncated {
		text += "\n[the output was cut at the app's limit]"
	}
	if r.Code != 0 {
		text += fmt.Sprintf("\n[exit code %d]", r.Code)
	}
	if text == "" {
		text = "(it printed nothing)"
	}
	return s.text(text, r.Code != 0), nil
}

// blocks are a live tool's answer as MCP content.
func blocks(content []server.ToolContent) []map[string]any {
	out := make([]map[string]any, 0, len(content))
	for _, c := range content {
		if c.Type == "image" {
			out = append(out, map[string]any{"type": "image", "data": c.Data, "mimeType": c.Mime})
			continue
		}
		out = append(out, map[string]any{"type": "text", "text": c.Text})
	}
	return out
}

// mcpMain runs mcp on the process's own input and output.
func mcpMain(args []string, stdout, stderr io.Writer) int {
	return mcp(context.Background(), args, os.Stdin, stdout, stderr)
}
