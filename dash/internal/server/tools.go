package server

// Extensions' tools for AIs (X26): what `forge dash mcp` and `forge dash ext call` reach.
//
//	GET  /app/extensions/tools?project=ROOT  the tools of the extensions that are on for the project
//	POST /app/extensions/tool                {name, project, fields, by}: call one; by names who calls
//	POST /app/extensions/tool/answer         {id, command}: the user's answer to a change a page asked about:
//	                                         the command they confirmed, which this starts, or "" for no
//	POST /app/extensions/tool/result         {id, content, error}: what the extension's background page
//	                                         answered to a live tool (Contract 9)
//	GET  /app/extensions/activity?key=KEY    the live tools an extension answered lately, newest first
//
// A tool that reads runs at once and is logged like a trigger's read. A tool that changes something
// asks the user first: every page opens the confirm dialog with the exact line, and the call waits for it
// (ToolWait at most). The first page where the user answers counts: its confirm runs the change as the app's
// command, which the call then waits for and answers with what it printed. Read-only mode refuses every change.
//
// A live tool (handler: page) is answered by the extension's own background page, in the window that
// runs the background pages: the call goes there, checked against the tool's input schema, and waits for
// the page's answer as long as the tool says. What it changes is the extension's own document, through
// the broker's rules for its folders and its store, so it asks nothing; read-only mode refuses it.

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/extensions"
)

// ToolAskTopic carries {asks: [ToolAsk]}: the changes that AIs wait for the user to confirm, the oldest first.
// Every page gets them: the user finds the question in the window they look at, also after a reload, and once
// it is answered in one window it goes from the others.
const ToolAskTopic = "extension-tool-asks"

// ToolWait is how long a change waits for the user to answer the dialog, and then for its command to end.
var ToolWait = 10 * time.Minute

// toolPoll is how often a confirmed change's command is looked at until it ended.
var toolPoll = 200 * time.Millisecond

// ToolAsk is what the pages are sent to ask the user about a tool's change.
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

	extension string // the extension's id, which its command carries
}

// ToolCallTopic carries a live tool's call to the page that runs the background pages.
const ToolCallTopic = "extension-tool-call"

// ToolCall is what that page is sent: the call its extension's background page answers.
type ToolCall struct {
	ID      string         `json:"id"`
	Key     string         `json:"key"` // the extension's key
	Tool    string         `json:"tool"`
	Title   string         `json:"title"`
	Project string         `json:"project"`
	Input   map[string]any `json:"input"`
	Seconds int            `json:"seconds"`
	By      string         `json:"by,omitempty"`   // who calls, as it names itself: a harness, a chat's agent
	Talk    string         `json:"talk,omitempty"` // the key of that chat, when it is one of the app's
	Changes bool           `json:"changes,omitempty"`
}

// ToolContent is one block of a live tool's answer: a text, or a picture for the AI to look at.
type ToolContent struct {
	Type string `json:"type"` // text or image
	Text string `json:"text,omitempty"`
	Data string `json:"data,omitempty"` // an image's bytes, in base64
	Mime string `json:"mime,omitempty"`
}

// The most a live tool's answer may hold.
const (
	MaxToolText   = 64 << 10
	MaxToolImage  = 2 << 20
	MaxToolBlocks = 8
	maxToolAnswer = MaxToolBlocks*(MaxToolImage*4/3+1<<10) + 1<<20
)

// ToolAnswer is a call's answer: the result, or that the user declined, or a refusal.
type ToolAnswer struct {
	Tool     string                `json:"tool"`
	Changes  bool                  `json:"changes"`
	Result   *extensions.ActResult `json:"result,omitempty"`
	Content  []ToolContent         `json:"content,omitempty"` // a live tool's answer, in place of result
	Declined bool                  `json:"declined,omitempty"`
	Command  string                `json:"command,omitempty"` // the app's command that ran it (a change)
	State    string                `json:"state,omitempty"`   // that command's end
	Error    *extensions.CallError `json:"error,omitempty"`
}

// toolReply is what the page sends back for a waiting call: the command the user confirmed ("" when
// they declined), or a live tool's answer.
type toolReply struct {
	command string
	content []ToolContent
	err     *extensions.CallError
}

// toolWait is a call that waits for a page's answer.
type toolWait struct {
	reply    chan toolReply
	ask      *ToolAsk // the question it puts to the user; nil for a live tool's call
	starting bool     // the user confirmed: no other page's answer counts, unless the change does not start
}

// toolAsks are the calls waiting for the page's answer, by id.
type toolAsks struct {
	mu      sync.Mutex
	waiting map[string]*toolWait
	order   []string             // the ids of those with a question, the oldest first
	tell    func(asks []ToolAsk) // sends the questions to the pages; called with mu held, so the last event is how they are
}

func (t *toolAsks) open(id string, ask *ToolAsk) chan toolReply {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.waiting == nil {
		t.waiting = map[string]*toolWait{}
	}
	w := &toolWait{reply: make(chan toolReply, 1), ask: ask}
	t.waiting[id] = w
	if ask != nil {
		t.order = append(t.order, id)
		t.told()
	}
	return w.reply
}

// told sends the questions that are open now. Called with mu held.
func (t *toolAsks) told() {
	asks := make([]ToolAsk, 0, len(t.order))
	for _, id := range t.order {
		asks = append(asks, *t.waiting[id].ask)
	}
	t.tell(asks)
}

func (t *toolAsks) close(id string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.drop(id)
}

// drop takes a call off the waiting ones, and its question from the pages. Called with mu held.
func (t *toolAsks) drop(id string) {
	delete(t.waiting, id)
	if at := slices.Index(t.order, id); at >= 0 {
		t.order = slices.Delete(t.order, at, at+1)
		t.told()
	}
}

// answer hands the page's answer to the waiting call; false when none waits under id.
func (t *toolAsks) answer(id string, reply toolReply) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	w, ok := t.waiting[id]
	if !ok || w.starting {
		return false
	}
	t.drop(id)
	w.reply <- reply
	return true
}

// confirm starts the change that the user confirmed and hands its command to the waiting call: of two windows
// that confirm at once, one starts it. The question stays open when the change does not start. ok is false when
// no question waits under id.
func (t *toolAsks) confirm(id, commandID string, start func(ToolAsk) error) (ok bool, err error) {
	t.mu.Lock()
	w := t.waiting[id]
	if w == nil || w.ask == nil || w.starting {
		t.mu.Unlock()
		return false, nil
	}
	w.starting = true
	t.mu.Unlock()
	err = start(*w.ask)
	t.mu.Lock()
	defer t.mu.Unlock()
	w.starting = false
	if err != nil {
		return true, err
	}
	if t.waiting[id] == w {
		t.drop(id)
	}
	w.reply <- toolReply{command: commandID}
	return true, nil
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
		By      string         `json:"by"`
		Talk    string         `json:"talk"`
		// Planning says that forge itself calls, in a chat that it answers.
		Planning bool `json:"planning"`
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
	if refused := s.handsOver(sent.Planning, sent.Name, project); refused != nil {
		writeJSON(w, http.StatusOK, ToolAnswer{Tool: sent.Name, Changes: true, Error: refused})
		return
	}
	if tool, ok := s.opts.Extensions.FindTool(sent.Name, project); ok && tool.Page {
		writeJSON(w, http.StatusOK, s.callPage(r.Context(), tool, project, sent.Fields, caller{by: callerName(sent.By), talk: talkKey(sent.Talk)}))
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
	if s.opts.Hub.Subscribed()[ToolAskTopic] == 0 {
		answer.Error = &extensions.CallError{Kind: extensions.KindUnavailable,
			Message: "no window of the app is open to ask the user: open it (forge dash open) and call again"}
		writeJSON(w, http.StatusOK, answer)
		return
	}
	id := toolCallID()
	ask := ToolAsk{ID: id, Key: tool.Key, Extension: tool.ExtensionName, Tool: tool.Name, Title: tool.Title, Project: project,
		Action: tool.Action, ActionTitle: act.Title, Destructive: act.Destructive, Fields: sent.Fields, Line: command.Line(act.Shown),
		extension: tool.Extension}
	if ask.Fields == nil {
		ask.Fields = map[string]any{}
	}
	waiting := s.tools.open(id, &ask)
	defer s.tools.close(id)
	ctx, cancel := context.WithTimeout(r.Context(), ToolWait)
	defer cancel()
	var commandID string
	select {
	case reply := <-waiting:
		commandID = reply.command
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
	state, err := s.waitCommand(ctx, commandID)
	if err != nil {
		answer.Error = &extensions.CallError{Kind: extensions.KindUnavailable, Message: err.Error()}
		writeJSON(w, http.StatusOK, answer)
		return
	}
	answer.Command, answer.State = state.ID, state.State
	answer.Result = resultOf(state)
	writeJSON(w, http.StatusOK, answer)
}

// handsOver refuses forge a change that an extension's own AI would make. Forge can find such a tool by the skill that the person
// gave to their agents, and what it makes then grows out of sight, for the chat does not move to the extension's page.
func (s *Server) handsOver(planning bool, name, project string) *extensions.CallError {
	tool, ok := s.opts.Extensions.FindTool(name, project)
	if !planning || !ok || !tool.Changes && !tool.Document {
		return nil
	}
	for _, u := range s.opts.Extensions.Useful(project) {
		if u.ID == tool.Extension && u.Chat != "" {
			return &extensions.CallError{Kind: extensions.KindPermission, Message: fmt.Sprintf("nothing was changed: %s makes this itself, on its own page in the "+
				"user's sight, once it has this conversation. End your answer with a forge-suggest block for `%s`, and put all that it has to do into its ask", u.Name, u.ID)}
		}
	}
	return nil
}

// caller is who calls a tool: how it names itself, and the key of the chat of the app's that it is in, or "".
type caller struct{ by, talk string }

// talkKey is a chat's key as a call gives it, or "" for what is none.
func talkKey(key string) string {
	if !planKey(key) {
		return ""
	}
	return key
}

// callPage hands a live tool's call to the extension's background page and waits for its answer.
func (s *Server) callPage(ctx context.Context, tool extensions.ToolInfo, project string, input map[string]any, from caller) ToolAnswer {
	answer := ToolAnswer{Tool: tool.Name, Changes: tool.Changes}
	if answer.Error = s.opts.Extensions.PreparePageTool(tool, project, input, s.readOnly()); answer.Error != nil {
		return answer
	}
	started := time.Now()
	defer func() {
		call := extensions.ToolCallRecord{At: started.UnixMilli(), Tool: tool.Tool, Title: tool.Title, By: from.by, Changes: tool.Changes, Millis: time.Since(started).Milliseconds()}
		if answer.Error != nil {
			call.Problem = answer.Error.Message
		}
		s.opts.Extensions.Called(tool.Key, call)
	}()
	if s.opts.Hub == nil {
		answer.Error = &extensions.CallError{Kind: extensions.KindUnavailable, Message: "this app runs no extension's page"}
		return answer
	}
	id := toolCallID()
	waiting := s.tools.open(id, nil)
	defer s.tools.close(id)
	call := ToolCall{ID: id, Key: tool.Key, Tool: tool.Tool, Title: tool.Title, Project: project, Input: input, Seconds: tool.Seconds, By: from.by, Talk: from.talk, Changes: tool.Changes}
	if call.Input == nil {
		call.Input = map[string]any{}
	}
	page, sent := s.opts.Hub.SendRunner(ToolCallTopic, call)
	if !sent {
		answer.Error = &extensions.CallError{Kind: extensions.KindUnavailable,
			Message: tool.ExtensionName + " answers this in a window of the forge dashboard app, and none is open: open it (forge dash open) and call again"}
		return answer
	}
	// The page gives up at the tool's limit and says so; a moment more, for its answer to get here.
	ctx, cancel := context.WithTimeout(ctx, time.Duration(tool.Seconds)*time.Second+5*time.Second)
	defer cancel()
	select {
	case reply := <-waiting:
		answer.Content, answer.Error = reply.content, reply.err
	case <-s.opts.Hub.Gone(ctx, page):
		answer.Error = &extensions.CallError{Kind: extensions.KindUnavailable,
			Message: "the window in which " + tool.ExtensionName + " was at this is gone: it was closed, or the system ended it, as it does when memory runs short. With a window open (forge dash open), call again"}
	case <-ctx.Done():
		answer.Error = &extensions.CallError{Kind: extensions.KindTimeout, Message: fmt.Sprintf("%s did not answer in %d seconds", tool.ExtensionName, tool.Seconds)}
	}
	return answer
}

// callerName is who calls, as it names itself, short and plain enough to show.
func callerName(by string) string {
	by = strings.Map(func(r rune) rune {
		if unicode.IsPrint(r) {
			return r
		}
		return -1
	}, by)
	if runes := []rune(strings.TrimSpace(by)); len(runes) > 60 {
		return string(runes[:60])
	}
	return strings.TrimSpace(by)
}

// resultTool takes a live tool's answer from the page that runs the background pages. The AI waits for one: an answer
// that is not as it should be is told as a refusal, at once.
func (s *Server) resultTool(w http.ResponseWriter, r *http.Request) {
	var sent struct {
		ID      string                `json:"id"`
		Content json.RawMessage       `json:"content"`
		Error   *extensions.CallError `json:"error"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxToolAnswer))
	if err != nil {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "too large", "detail": fmt.Sprintf("the answer is over %d MB", maxToolAnswer>>20)})
		return
	}
	if json.Unmarshal(body, &sent) != nil || sent.ID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {id, content, error}"})
		return
	}
	reply := toolReply{err: sent.Error}
	if sent.Error == nil {
		problem := notContent
		if len(sent.Content) == 0 || json.Unmarshal(sent.Content, &reply.content) == nil {
			problem = contentProblem(reply.content)
		}
		if problem != "" {
			reply = toolReply{err: &extensions.CallError{Kind: extensions.KindTooLarge, Message: problem}}
		}
	}
	if !s.tools.answer(sent.ID, reply) {
		writeJSON(w, http.StatusGone, map[string]string{"error": "gone", "detail": "the AI's call no longer waits for this answer"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"told": true})
}

const notContent = "the answer holds texts and pictures only"

// contentProblem says what is wrong with a live tool's answer, or "".
func contentProblem(content []ToolContent) string {
	if len(content) > MaxToolBlocks {
		return fmt.Sprintf("the answer has %d blocks: %d at most", len(content), MaxToolBlocks)
	}
	for _, c := range content {
		switch c.Type {
		case "text":
			if len(c.Text) > MaxToolText {
				return fmt.Sprintf("the answer's text is %d KB: %d KB at most, so ask for a part of it", len(c.Text)>>10, MaxToolText>>10)
			}
		case "image":
			if len(c.Data) > MaxToolImage*4/3+4 {
				return "a picture in the answer is over 2 MB"
			}
			switch c.Mime {
			case "image/png", "image/jpeg", "image/webp", "image/gif":
			default:
				return "a picture in the answer is a PNG, JPEG, WebP or GIF"
			}
			if _, err := base64.StdEncoding.DecodeString(c.Data); err != nil {
				return "a picture in the answer does not read"
			}
		default:
			return notContent
		}
	}
	return ""
}

func (s *Server) toolActivity(w http.ResponseWriter, r *http.Request) {
	calls := s.opts.Extensions.Calls(r.URL.Query().Get("key"))
	writeJSON(w, http.StatusOK, map[string]any{"calls": calls})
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

// waitCommand waits for the command the user confirmed to end.
func (s *Server) waitCommand(ctx context.Context, id string) (command.State, error) {
	for {
		state, ok := s.opts.Commands.Get(id)
		if !ok {
			return command.State{}, errors.New("the app no longer has the command the user confirmed")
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
	gone := func() {
		writeJSON(w, http.StatusGone, map[string]string{"error": "gone", "detail": "the AI no longer waits for this answer: another window gave one, or it gave up"})
	}
	if sent.Command == "" {
		if !s.tools.answer(sent.ID, toolReply{}) {
			gone()
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"told": true})
		return
	}
	if s.readOnly() {
		commandError(w, command.ErrReadOnly)
		return
	}
	var state command.State
	waited, err := s.tools.confirm(sent.ID, sent.Command, func(ask ToolAsk) (err error) {
		// The command must be the tool's own: an extension's action of that extension, asked for by that tool.
		prepared, ok := s.opts.Commands.Get(sent.Command)
		if ok && (prepared.Kind != command.ExtensionKind || prepared.Extension != ask.extension || prepared.Tool != ask.Tool) {
			return errOtherCommand
		}
		state, err = s.opts.Commands.Start(sent.Command)
		return err
	})
	switch {
	case !waited:
		gone()
	case errors.Is(err, errOtherCommand):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": sentence(err)})
	case err != nil:
		commandError(w, err)
	default:
		writeJSON(w, http.StatusAccepted, state)
	}
}

var errOtherCommand = errors.New("this is another command than the one the AI asked for")

func toolCallID() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}
