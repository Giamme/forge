package server

import (
	"encoding/json"
	"io"
	"net/http"
)

// The notifications (internal/notify) over HTTP:
//
//	GET  /app/notifications        {notes, unread, kinds}: the list, newest first
//	POST /app/notifications/read   {ids: [...]} or {all: true}: marks notes read; answers the list
//	POST /app/notifications/clear  forgets every note, but not those of {keep: [ids]}; answers the list
//
// Every change goes out on the "notifications" topic, so another tab's bell follows. Like the settings,
// they are the app's own: read-only mode does not refuse them.
func (s *Server) listNotifications(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.opts.Notes.List())
}

func (s *Server) readNotifications(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	var sent struct {
		IDs []string `json:"ids"`
		All bool     `json:"all"`
	}
	if err == nil {
		err = json.Unmarshal(body, &sent)
	}
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "nothing was marked read", "detail": "the body is {ids: [...]} or {all: true}"})
		return
	}
	writeJSON(w, http.StatusOK, s.opts.Notes.MarkRead(sent.IDs, sent.All))
}

func (s *Server) clearNotifications(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	var sent struct {
		Keep []string `json:"keep"`
	}
	if err == nil && len(body) > 0 {
		err = json.Unmarshal(body, &sent)
	}
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "nothing was cleared", "detail": "the body is empty or {keep: [...]}"})
		return
	}
	writeJSON(w, http.StatusOK, s.opts.Notes.Clear(sent.Keep))
}
