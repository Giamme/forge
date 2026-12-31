package server

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/harness"
	"github.com/Giamme/forge/dash/internal/term"
)

// The agent harnesses on this machine (internal/harness) over HTTP:
//
//	GET  /app/harnesses                the last look at them: found where, which version, how installed,
//	                                   forge linked or not, their newest versions, and what each key runs.
//	                                   The "harnesses" topic carries the same
//	POST /app/harnesses/scan           looks again, in the background → 202
//	POST /app/harnesses/check          asks each installed harness's channel for its newest version now,
//	                                   even with daily checks off → 202
//	GET  /app/harnesses/catalogue      what the app knows about each harness, every claim with its source
//	GET  /app/harnesses/usage          the terminal sessions and forge agents using a harness now
//	GET  /app/harnesses/history        what the app did to them, newest first; the "harness-history"
//	                                   topic carries the same
//	POST /app/harnesses/{id}/sessions  {"dir","model","cols","rows"} → 201, a terminal running the
//	                                   harness, with the model a registry alias names (F4). With "session" it goes on
//	                                   with that one, kept in the harness's folder "home" when that is not the usual one
//
// Installs, updates and forge install are commands (POST /app/commands with kind harness.install,
// harness.update or harness.link): the page shows each line first, as for every change.
func (s *Server) harnessReport(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.opts.Harnesses.Report())
}

func (s *Server) scanHarnesses(w http.ResponseWriter, r *http.Request) {
	s.opts.Harnesses.ScanSoon()
	writeJSON(w, http.StatusAccepted, map[string]bool{"scanning": true})
}

func (s *Server) checkHarnesses(w http.ResponseWriter, r *http.Request) {
	s.opts.Harnesses.CheckSoon()
	writeJSON(w, http.StatusAccepted, map[string]bool{"checking": true})
}

func (s *Server) harnessCatalogue(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.opts.Harnesses.Catalogue())
}

func (s *Server) harnessUsage(w http.ResponseWriter, r *http.Request) {
	uses, err := s.opts.Harnesses.Usage(r.Context())
	answer := map[string]any{"uses": uses}
	if err != nil {
		answer["detail"] = "forge's agents could not be read: " + err.Error()
	}
	writeJSON(w, http.StatusOK, answer)
}

func (s *Server) harnessHistory(w http.ResponseWriter, r *http.Request) {
	n, err := strconv.Atoi(r.URL.Query().Get("n"))
	if err != nil || n <= 0 || n > harness.HistoryKept {
		n = 50
	}
	writeJSON(w, http.StatusOK, map[string]any{"records": s.opts.Harnesses.History(n)})
}

func (s *Server) openHarness(w http.ResponseWriter, r *http.Request) {
	if s.readOnly() || s.opts.Terminals.ReadOnly() {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "read-only", "detail": term.ErrReadOnly.Error()})
		return
	}
	var req struct {
		Dir   string `json:"dir"`
		Model string `json:"model"` // a registry alias; empty: the harness's own default
		Cols  int    `json:"cols"`
		Rows  int    `json:"rows"`
		// Typed is a first message typed into the session once it started, for the user to send.
		Typed string `json:"typed"`
		// Session is the id of a session to go on with, and Home the folder of its harness that it is kept in, when that is
		// not the usual one.
		Session string `json:"session"`
		Home    string `json:"home"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err == nil && len(body) > 0 {
		err = json.Unmarshal(body, &req)
	}
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "the request is not a harness session's JSON"})
		return
	}
	var argv []string
	var title string
	var env map[string]string
	if req.Session == "" {
		argv, title, err = s.opts.Harnesses.Launch(r.PathValue("id"), req.Model, req.Dir)
	} else {
		argv, title, env, err = s.opts.Harnesses.Resume(r.PathValue("id"), req.Session, req.Dir, req.Home)
	}
	if err != nil {
		var bad *command.Invalid
		status := http.StatusInternalServerError
		if errors.As(err, &bad) {
			status = http.StatusBadRequest
		}
		writeJSON(w, status, map[string]string{"error": "the terminal did not open", "detail": err.Error()})
		return
	}
	s.open(w, term.OpenRequest{Command: argv, Dir: req.Dir, Title: title, Env: env, Cols: req.Cols, Rows: req.Rows, Prompt: req.Typed})
}
