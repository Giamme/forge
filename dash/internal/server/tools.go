package server

// Extensions' tools for AIs (X26): what `forge dash mcp` and `forge dash ext call` reach.
//
//	GET  /app/extensions/tools?project=ROOT  the tools of the extensions that are on for the project
//	POST /app/extensions/tool                {name, project, fields}: call one
//	POST /app/extensions/tool/answer         {id, command}: the page's answer to a change it asked about
//
// A tool that reads runs at once and is logged like a trigger's read. A tool that changes something
// asks the user first: the page that runs the background pages opens the confirm dialog with the exact
// line, and the call waits for it (ToolWait at most). The user's confirm runs it as the app's command,
// which the call then waits for and answers with what it printed. Read-only mode refuses every change.

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/extensions"
)

// ToolAskTopic carries a tool's change to the page that asks the user about it.
const ToolAskTopic = "extension-tool-ask"

// ToolWait is how long a change waits for the user to answer the dialog, and then for its command to end.
var ToolWait = 10 * time.Minute

// toolPoll is how often a confirmed change's command is looked at until it ended.
var toolPoll = 200 * time.Millisecond

// ToolAsk is what the page is sent to ask the user about a tool's change.
type ToolAsk struct {
	ID        string `json:"id"`
	Key       string `json:"key"` // the extension's key
	Extension string `json:"extension"`
	Tool      string `json:"tool"`
	Title     string `json:"title"`
	Project   string `json:"project"`
	Action    string `json:"action"`
	// ActionTitle and Destructive are the action's, for the dialog's question and its red key.
	ActionTitle string         `json:"action_title"`
	Destructive bool           `json:"destructive,omitempty"`
	Fields      map[string]any `json:"fields"`
	Line        string         `json:"line"`
}

// ToolAnswer is a call's answer: the result, or that the user declined, or a refusal.
type ToolAnswer struct {
	Tool     string                `json:"tool"`
	Changes  bool                  `json:"changes"`
	Result   *extensions.ActResult `json:"result,omitempty"`
	Declined bool                  `json:"declined,omitempty"`
	Command  string                `json:"command,omitempty"` // the app's command that ran it (a change)
	State    string                `json:"state,omitempty"`   // that command's end
	Error    *extensions.CallError `json:"error,omitempty"`
}

// toolAsks are the changes waiting for the page's answer, by id.
type toolAsks struct {
	mu      sync.Mutex
	waiting map[string]chan string
}

func (t *toolAsks) open(id string) chan string {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.waiting == nil {
		t.waiting = map[string]chan string{}
	}
	ch := make(chan string, 1)
	t.waiting[id] = ch
	return ch
}

func (t *toolAsks) close(id string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	delete(t.waiting, id)
}

// answer hands the page's answer to the waiting call; false when none waits under id.
func (t *toolAsks) answer(id, commandID string) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	ch, ok := t.waiting[id]
	if !ok {
		return false
	}
	delete(t.waiting, id)
	ch <- commandID
	return true
}

func (s *Server) listTools(w http.ResponseWriter, r *http.Request) {
	project, ok := extensionProject(w, r.URL.Query().Get("project"))
	if !ok {
		return
	}
	tools := s.opts.Extensions.Tools(project)
	if tools == nil {
		tools = []extensions.ToolInfo{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"project": project, "read_only": s.readOnly(), "tools": tools})
}

func (s *Server) callTool(w http.ResponseWriter, r *http.Request) {
	var sent struct {
		Name    string         `json:"name"`
		Project string         `json:"project"`
		Fields  map[string]any `json:"fields"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxCall))
	if err != nil || json.Unmarshal(body, &sent) != nil || sent.Name == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {name, project, fields}"})
		return
	}
	project, ok := extensionProject(w, sent.Project)
	if !ok {
		return
	}
	tool, act, cerr := s.opts.Extensions.PrepareTool(sent.Name, project, sent.Fields)
	if cerr != nil {
		writeJSON(w, http.StatusOK, ToolAnswer{Tool: sent.Name, Error: cerr})
		return
	}
	if !act.Changes {
		writeJSON(w, http.StatusOK, s.readTool(r.Context(), tool, act))
		return
	}
	answer := ToolAnswer{Tool: tool.Name, Changes: true}
	if s.readOnly() {
		answer.Error = &extensions.CallError{Kind: extensions.KindPermission, Message: "the app is read-only: it runs no change, and asks about none"}
		writeJSON(w, http.StatusOK, answer)
		return
	}
	if s.opts.Commands == nil || s.opts.Hub == nil {
		answer.Error = &extensions.CallError{Kind: extensions.KindUnavailable, Message: "this app runs no extension's change"}
		writeJSON(w, http.StatusOK, answer)
		return
	}
	id := toolCallID()
	waiting := s.tools.open(id)
	defer s.tools.close(id)
	ask := ToolAsk{ID: id, Key: tool.Key, Extension: tool.ExtensionName, Tool: tool.Name, Title: tool.Title, Project: project,
		Action: tool.Action, ActionTitle: act.Title, Destructive: act.Destructive, Fields: sent.Fields, Line: command.Line(act.Shown)}
	if ask.Fields == nil {
		ask.Fields = map[string]any{}
	}
	if !s.opts.Hub.SendRunner(ToolAskTopic, ask) {
		answer.Error = &extensions.CallError{Kind: extensions.KindUnavailable,
			Message: "no window of the app is open to ask the user: open it (forge dash open) and call again"}
		writeJSON(w, http.StatusOK, answer)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), ToolWait)
	defer cancel()
	var commandID string
	select {
	case commandID = <-waiting:
	case <-ctx.Done():
		answer.Error = &extensions.CallError{Kind: extensions.KindTimeout, Message: "the user did not answer the dialog in time; nothing ran"}
		writeJSON(w, http.StatusOK, answer)
		return
	}
	if commandID == "" {
		answer.Declined = true
		writeJSON(w, http.StatusOK, answer)
		return
	}
	state, err := s.waitCommand(ctx, commandID, tool)
	if err != nil {
		answer.Error = &extensions.CallError{Kind: extensions.KindUnavailable, Message: err.Error()}
		writeJSON(w, http.StatusOK, answer)
		return
	}
	answer.Command, answer.State = state.ID, state.State
	answer.Result = resultOf(state)
	writeJSON(w, http.StatusOK, answer)
}

// readTool runs a read, and logs it as the app's other commands are.
func (s *Server) readTool(ctx context.Context, tool extensions.ToolInfo, act extensions.Act) ToolAnswer {
	started := time.Now()
	result, cerr := s.opts.Extensions.ReadTool(ctx, act)
	entry := command.Entry{At: started.UnixMilli(), ID: toolCallID(), Kind: command.ExtensionKind, Line: command.Line(act.Shown),
		Millis: time.Since(started).Milliseconds(), Extension: tool.Extension, Tool: tool.Name}
	answer := ToolAnswer{Tool: tool.Name}
	switch {
	case cerr != nil:
		entry.State = command.Failed
		answer.Error = cerr
	case result.Code != 0:
		entry.State, entry.Exit = command.Failed, &result.Code
		answer.Result = &result
	default:
		entry.State, entry.Exit = command.Done, &result.Code
		answer.Result = &result
	}
	if s.opts.CommandLog != nil {
		s.opts.CommandLog.Add(entry)
		if s.opts.Hub != nil {
			s.opts.Hub.Publish(command.RecentTopic, s.opts.CommandLog.Recent())
		}
	}
	return answer
}

// waitCommand waits for the command the user confirmed to end. It must be the tool's own: an extension's
// action of that extension, asked for by that tool.
func (s *Server) waitCommand(ctx context.Context, id string, tool extensions.ToolInfo) (command.State, error) {
	for {
		state, ok := s.opts.Commands.Get(id)
		if !ok {
			return command.State{}, errors.New("the app no longer has the command the user confirmed")
		}
		if state.Kind != command.ExtensionKind || state.Extension != tool.Extension || state.Tool != tool.Name {
			return command.State{}, errors.New("the page answered with another command than the tool's")
		}
		switch state.State {
		case command.Done, command.Failed, command.Timeout, command.Stopped, command.Error:
			return state, nil
		}
		select {
		case <-ctx.Done():
			return command.State{}, errors.New("the change did not end in time; the command log will have how it ended")
		case <-time.After(toolPoll):
		}
	}
}

// resultOf is an ended command's answer, as a read's.
func resultOf(state command.State) *extensions.ActResult {
	var out, errText strings.Builder
	for _, seg := range state.Output {
		switch seg.Stream {
		case "out":
			out.WriteString(seg.Text)
		case "err":
			errText.WriteString(seg.Text)
		}
	}
	code := -1
	if state.Exit != nil {
		code = *state.Exit
	}
	if state.State == command.Error && errText.Len() == 0 {
		errText.WriteString(state.Detail)
	}
	return &extensions.ActResult{Stdout: out.String(), Stderr: errText.String(), Code: code, Truncated: state.Dropped > 0}
}

func (s *Server) answerTool(w http.ResponseWriter, r *http.Request) {
	var sent struct {
		ID      string `json:"id"`
		Command string `json:"command"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil || sent.ID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {id, command}"})
		return
	}
	if !s.tools.answer(sent.ID, sent.Command) {
		writeJSON(w, http.StatusGone, map[string]string{"error": "gone", "detail": "the AI's call no longer waits for this answer"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"told": true})
}

func toolCallID() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}
