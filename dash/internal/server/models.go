package server

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"sync"
)

// Model scans: what `forge models --json` prints. GET /app/models reads forge's registry and the
// answers kept from the last scan; POST /app/models/scan asks the harnesses here for their own model
// lists first ({"refresh": true} also has opencode update its list from models.dev).

// scanning lets one scan run at a time: a second is refused rather than queued behind a slow harness.
var scanning sync.Mutex

func (s *Server) models(w http.ResponseWriter, r *http.Request) {
	out, err := s.opts.Models(r.Context(), "")
	if err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "unavailable", "detail": err.Error()})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(out)
}

func (s *Server) scanModels(w http.ResponseWriter, r *http.Request) {
	if s.readOnly() {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "read-only",
			"detail": "the app is read-only: turn read-only off in Settings to scan"})
		return
	}
	var body struct {
		Refresh bool `json:"refresh"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": `send {} or {"refresh": true}`})
		return
	}
	if !scanning.TryLock() {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "busy", "detail": "a scan is running"})
		return
	}
	defer scanning.Unlock()
	how := "scan"
	if body.Refresh {
		how = "refresh"
	}
	out, err := s.opts.Models(r.Context(), how)
	if err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "unavailable", "detail": err.Error()})
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(out)
}
