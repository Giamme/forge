package server

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/Giamme/forge/dash/internal/chats"
)

// The planning chat (internal/chats) over HTTP:
//
//	GET    /app/chats                 every chat forge keeps, newest first, without their messages
//	GET    /app/chats/{key}?events=N  one chat, with the last N events of the answer on its way
//	POST   /app/chats                 {repo, model, text?}: a new chat, and its first message
//	POST   /app/chats/{key}/say       {text, model?}: the user's message; the model answers in the background
//	POST   /app/chats/{key}/goal      {model?}: the model drafts the run's goal from the talk
//	POST   /app/chats/{key}/stop      stops the answer on its way
//	DELETE /app/chats/{key}           removes the chat
//
// A message is a read-only model call in the repository, not a change: it does not go through the
// confirm dialog, and the page shows its forge command under the composer. Read-only mode refuses it
// all the same (a model call costs), as it refuses making and removing a chat; stopping one is allowed.
// Changes go out on the "chats" topic.

const maxChatBody = chats.MaxText*4 + 8<<10

type chatBody struct {
	Repo  string `json:"repo"`
	Model string `json:"model"`
	Text  string `json:"text"`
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
		if verb == "new" || verb == "say" || verb == "goal" {
			if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxChatBody)).Decode(&body); err != nil {
				chatError(w, &chats.Invalid{Detail: "the request must be a JSON object"})
				return
			}
		}
		ctx := r.Context()
		var out json.RawMessage
		var err error
		switch verb {
		case "new":
			out, err = s.opts.Chats.New(ctx, body.Repo, body.Model, body.Text)
		case "say":
			out, err = s.opts.Chats.Say(ctx, key, body.Text, body.Model)
		case "goal":
			out, err = s.opts.Chats.Goal(ctx, key, body.Model)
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
