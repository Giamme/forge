package server

import (
	"errors"
	"io"
	"net/http"

	"github.com/Giamme/forge/dash/internal/command"
)

// The command runner (internal/command) over HTTP. Every change the app makes goes through here:
//
//	POST /app/commands            {"kind":"control.drain","run":"<key>",...} → 200, the command, prepared:
//	                              its exact command line, and nothing run. Read-only mode prepares too,
//	                              so the line can be copied
//	POST /app/commands/{id}/run   runs it, once → 202 and its state; the "command:<id>" topic follows it.
//	                              ?when=idle: an update of a harness something uses waits for it to end
//	                              (state waiting) instead of being refused
//	POST /app/commands/{id}/cancel  a waiting command, before it ran → 200 and its state (stopped)
//	GET  /app/commands/{id}       its state
//	GET  /app/commands            the command log's newest entries; the "commands" topic carries the same
//
// The refusals: 400 invalid (the request's shape), 404 not found (forge does not list the run) or
// unknown (no such command), 403 read-only, 409 busy (another command changes the run), started (it
// ran already), dry run first (a delete before its dry run), in use (a harness something uses: the
// answer names them in "uses") or not waiting (a cancel of a command that does not wait), 503 when
// forge's data cannot be read.
func (s *Server) prepareCommand(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, command.MaxRequest))
	if err != nil {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "too large", "detail": "the request is over 64 KB"})
		return
	}
	state, err := s.opts.Commands.Prepare(r.Context(), body)
	if err != nil {
		commandError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, state)
}

func (s *Server) runCommand(w http.ResponseWriter, r *http.Request) {
	// The server, not only the page, refuses every run in read-only mode.
	if s.opts.ReadOnly {
		commandError(w, command.ErrReadOnly)
		return
	}
	start := s.opts.Commands.Start
	if r.URL.Query().Get("when") == "idle" {
		start = s.opts.Commands.StartWhenIdle
	}
	state, err := start(r.PathValue("id"))
	if err != nil {
		commandError(w, err)
		return
	}
	writeJSON(w, http.StatusAccepted, state)
}

func (s *Server) cancelCommand(w http.ResponseWriter, r *http.Request) {
	state, err := s.opts.Commands.Cancel(r.PathValue("id"))
	if err != nil {
		commandError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, state)
}

func (s *Server) getCommand(w http.ResponseWriter, r *http.Request) {
	state, ok := s.opts.Commands.Get(r.PathValue("id"))
	if !ok {
		commandError(w, command.ErrUnknown)
		return
	}
	writeJSON(w, http.StatusOK, state)
}

func (s *Server) listCommands(w http.ResponseWriter, r *http.Request) {
	entries := []command.Entry{}
	if s.opts.CommandLog != nil {
		entries = s.opts.CommandLog.Recent()
	}
	writeJSON(w, http.StatusOK, map[string]any{"commands": entries})
}

func commandError(w http.ResponseWriter, err error) {
	var bad *command.Invalid
	var missing *command.Unavailable
	var inUse *command.InUse
	status, word := http.StatusBadGateway, "bad gateway"
	switch {
	case errors.As(err, &inUse):
		writeJSON(w, http.StatusConflict, map[string]any{"error": "in use", "detail": err.Error(), "uses": inUse.Uses})
		return
	case errors.Is(err, command.ErrNotWaiting):
		status, word = http.StatusConflict, "not waiting"
	case errors.As(err, &bad):
		status, word = http.StatusBadRequest, "invalid"
	case errors.As(err, &missing):
		status, word = http.StatusServiceUnavailable, "unavailable"
	case errors.Is(err, command.ErrNoRun), errors.Is(err, command.ErrNoProject):
		status, word = http.StatusNotFound, "not found"
	case errors.Is(err, command.ErrUnknown):
		status, word = http.StatusNotFound, "unknown"
	case errors.Is(err, command.ErrReadOnly):
		status, word = http.StatusForbidden, "read-only"
	case errors.Is(err, command.ErrBusy):
		status, word = http.StatusConflict, "busy"
	case errors.Is(err, command.ErrStarted):
		status, word = http.StatusConflict, "started"
	case errors.Is(err, command.ErrDryRunFirst):
		status, word = http.StatusConflict, "dry run first"
	case errors.Is(err, command.ErrNoData):
		status, word = http.StatusServiceUnavailable, "unavailable"
	}
	writeJSON(w, status, map[string]string{"error": word, "detail": err.Error()})
}
