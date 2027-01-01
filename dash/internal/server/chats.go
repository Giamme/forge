package server

import (
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/chats"
	"github.com/Giamme/forge/dash/internal/extensions"
)

// The planning chat (internal/chats) over HTTP:
//
//	GET    /app/chats                 every chat forge keeps, newest first, without their messages
//	GET    /app/chats/{key}?events=N  one chat, with the last N events of the answer on its way
//	GET    /app/chats/{key}/picture?name=N  a picture of one of its messages
//	POST   /app/chats                 {repo, also?, model, text?, …}: a new chat, and its first message
//	POST   /app/chats/{key}/say       {text, model?, repo?, also?, …}: the user's message; the model answers in the background
//	POST   /app/chats/{key}/goal      {model?, repo?, also?}: the model drafts the run's goal from the talk
//	POST   /app/chats/{key}/retry     {model?, repo?, also?, …}: what failed or was stopped last, again
//	POST   /app/chats/{key}/hand      {repo, extension?}: who answers from now on, forge itself without extension
//	POST   /app/chats/{key}/stop      stops the answer on its way
//	DELETE /app/chats/{key}           removes the chat
//
// A message is a read-only model call in the repository, not a change: it does not go through the
// confirm dialog, and the page shows its forge command under the composer. Read-only mode refuses it
// all the same (a model call costs), as it refuses making and removing a chat; stopping one is allowed.
// Changes go out on the "chats" topic.
//
// also are the further repositories of a talk about a run that changes several, beside repo, which the model is started
// in: with it the talk is about those from then on ([] for repo alone), and without it about what it was.
//
// A message may say what it is about (context: [{title, text, icon}]) and carry pictures (pictures:
// [{data}], in base64). An extension's chat sends extension: {key, chat} with each message: the app looks
// the chat up in the manifest the user accepted, and hands forge that chat's agent, its skills and the
// tools it lists, as a server the harness starts (forge dash mcp). The page never names any of those.
// A message that forge answers itself goes with what it is told of the extensions: what each is for, so that it can suggest one,
// and the tools that read for it (planning in the manifest). declined: ["design"] are those the user does not want there.
// Any chat can be handed to an extension, and back to forge: whoever answers next has read all that was said, and each
// answer says whose it is (by, the about of who gave it; none is forge).

const maxChatBody = chats.MaxText*4 + chats.MaxContext*8 + chats.MaxPictures*(chats.MaxPicture*4/3+1<<10) + 64<<10

// extensionAnswer is how long an extension's agent may work on one answer: it does the work itself,
// a tool at a time, where the planning chat only talks.
const extensionAnswer = time.Hour

// toolServer is the name of the tools server an extension's chat gets.
const toolServer = "forge"

type chatBody struct {
	Repo      string          `json:"repo"`
	Also      *[]string       `json:"also"`
	Model     string          `json:"model"`
	Text      string          `json:"text"`
	Context   []chats.Item    `json:"context"`
	Pictures  []chats.Picture `json:"pictures"`
	Reads     []chats.Read    `json:"reads"`
	Declined  []string        `json:"declined"`
	Extension *struct {
		Key  string `json:"key"`
		Chat string `json:"chat"`
	} `json:"extension"`
}

// message is what the page sent, with who answers it when the chat is an extension's.
func (s *Server) message(body chatBody) (chats.Message, error) {
	m := chats.Message{Text: body.Text, Model: body.Model, Context: body.Context, Pictures: body.Pictures, Reads: body.Reads}
	if body.Also != nil {
		m.Repos = append([]string{body.Repo}, *body.Also...)
	}
	if body.Extension == nil {
		m.Knows = s.chatKnows(body)
		return m, nil
	}
	if s.opts.Extensions == nil || s.opts.Program == "" {
		return m, &chats.Invalid{Detail: "this app has no extension's chat"}
	}
	agent, err := s.opts.Extensions.ChatAgent(body.Extension.Key, body.Repo, body.Extension.Chat)
	if err != nil {
		return m, &chats.Invalid{Detail: err.Error()}
	}
	m.Setup, m.Timeout = s.chatSetup(agent, body.Repo), extensionAnswer
	return m, nil
}

// chatKnows is what forge is told of the extensions while it answers in a chat itself. nil where there is nobody to ask about
// them, or the page named no project.
func (s *Server) chatKnows(body chatBody) *chats.Knows {
	if s.opts.Extensions == nil || s.opts.Program == "" || body.Repo == "" {
		return nil
	}
	useful := s.opts.Extensions.Useful(body.Repo)
	knows := &chats.Knows{Text: extensions.ChatKnows(useful, body.Declined)}
	reads := map[string]bool{}
	for _, u := range useful {
		for _, name := range u.Reads {
			reads[name] = true
		}
	}
	var tools []extensions.ToolInfo
	for _, t := range s.opts.Extensions.Tools(body.Repo) {
		if reads[t.Name] {
			tools = append(tools, t)
		}
	}
	if len(tools) > 0 {
		knows.Servers = []chats.Server{s.toolsServer(tools, "", body.Repo, "Forge")}
	}
	return knows
}

// toolsServer is the server that gives a chat these tools, in the name of who calls them. extension narrows it to one's.
func (s *Server) toolsServer(tools []extensions.ToolInfo, extension, project, by string) chats.Server {
	server := chats.Server{Name: toolServer, Env: s.opts.ProgramEnv}
	names := make([]string, len(tools))
	for i, t := range tools {
		names[i] = t.Name
		if extension != "" {
			names[i] = t.Tool
		}
		server.Tools = append(server.Tools, chats.ServerTool{Name: t.Name, Title: t.Title, Description: t.Description, Input: t.Input})
	}
	of := []string{"--project", project, "--by", by, "--talk", "{chat}"}
	server.Command = []string{s.opts.Program, "mcp"}
	if extension != "" {
		server.Command = append(server.Command, "--extension", extension)
	}
	server.Command = append(append(server.Command, "--tools", strings.Join(names, ",")), of...)
	server.Call = append([]string{s.opts.Program, "ext", "call", "{tool}", "--fields", "-"}, of...)
	return server
}

// chatSetup is an extension's chat as forge takes it.
func (s *Server) chatSetup(c extensions.ChatAgent, project string) *chats.Setup {
	setup := &chats.Setup{
		Brief: c.Brief(project),
		Agent: &chats.Agent{Name: c.Agent.Title, Instructions: c.Instructions, Mode: "isolated", Fallback: "additive"},
		// The extension's author wrote what this agent is told, and nobody is asked before a command of its runs.
		Commands: chats.CommandsRead,
		About:    map[string]any{"extension": c.Extension.ID, "key": c.Extension.Key, "chat": c.Chat.ID, "title": c.Chat.Title, "name": c.Name()},
	}
	for _, skill := range c.Skills {
		setup.Agent.Skills = append(setup.Agent.Skills, chats.Skill{Path: skill.Path, Name: skill.Name})
	}
	if len(c.Tools) > 0 {
		setup.Servers = []chats.Server{s.toolsServer(c.Tools, c.Extension.ID, project, c.Agent.Title)}
	}
	return setup
}

// chatPicture serves a picture the user sent, for the message that carries it.
func (s *Server) chatPicture(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	if !planKey(key) {
		chatError(w, chats.ErrUnknown)
		return
	}
	file, err := s.opts.Chats.Picture(r.Context(), key, r.URL.Query().Get("name"))
	if err != nil {
		chatError(w, err)
		return
	}
	types := map[string]string{".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif"}
	w.Header().Set("Content-Type", types[filepath.Ext(file)])
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=86400, immutable")
	http.ServeFile(w, r, file)
}

func (s *Server) listChats(w http.ResponseWriter, r *http.Request) {
	list, err := s.opts.Chats.List(r.Context())
	if err != nil {
		chatError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"chats": list})
}

func (s *Server) showChat(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	if !planKey(key) {
		chatError(w, chats.ErrUnknown)
		return
	}
	body, err := s.opts.Chats.Show(r.Context(), key, count(r, "events", 30, 300))
	if err != nil {
		chatError(w, err)
		return
	}
	writeRaw(w, http.StatusOK, body)
}

func (s *Server) chatAction(verb string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		key := r.PathValue("key")
		if verb != "new" && !planKey(key) {
			chatError(w, chats.ErrUnknown)
			return
		}
		if verb != "stop" && s.readOnly() {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "read-only",
				"detail": "the app is read-only: turn read-only off in Settings to chat"})
			return
		}
		var body chatBody
		if verb == "new" || verb == "say" || verb == "goal" || verb == "retry" || verb == "hand" {
			if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxChatBody)).Decode(&body); err != nil {
				chatError(w, &chats.Invalid{Detail: "the request must be a JSON object"})
				return
			}
		}
		ctx := r.Context()
		message, err := s.message(body)
		if err != nil {
			chatError(w, err)
			return
		}
		var out json.RawMessage
		switch verb {
		case "new":
			repos := message.Repos
			if repos == nil {
				repos = []string{body.Repo}
			}
			message.Model, message.Repos = "", nil // the chat is made with them
			out, err = s.opts.Chats.New(ctx, repos, body.Model, message)
		case "say":
			out, err = s.opts.Chats.Say(ctx, key, message)
		case "goal":
			out, err = s.opts.Chats.Goal(ctx, key, message)
		case "retry":
			out, err = s.opts.Chats.Retry(ctx, key, message)
		case "hand":
			out, err = s.opts.Chats.Hand(ctx, key, message.Setup)
		case "stop":
			out, err = s.opts.Chats.Stop(ctx, key)
		case "rm":
			err = s.opts.Chats.Remove(ctx, key)
			out = json.RawMessage(`{"removed":true}`)
		}
		if err != nil {
			chatError(w, err)
			return
		}
		writeRaw(w, http.StatusOK, out)
	}
}

func chatError(w http.ResponseWriter, err error) {
	var bad *chats.Invalid
	var refused *chats.Refused
	switch {
	case errors.As(err, &bad):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid", "detail": err.Error()})
	case errors.As(err, &refused):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "refused", "detail": err.Error(), "chat": refused.Chat})
	case errors.Is(err, chats.ErrUnknown):
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found", "detail": err.Error()})
	case errors.Is(err, chats.ErrUnavailable):
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "unavailable", "detail": err.Error()})
	default:
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "bad gateway", "detail": err.Error()})
	}
}
