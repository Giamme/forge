package server

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/plans"
)

// New run's plans (internal/plans) over HTTP:
//
//	GET /app/plans                       the plans the app started, newest first, each as `forge run show`
//	                                     says with no log, plus key and app; the "plans" topic says when to
//	                                     read it again
//	GET /app/plans/{key}?log=N&events=N  one plan, one the app started or a run forge lists: its state,
//	                                     the last N lines of plan.log and the planner's last N events
//
// Planning, starting and discarding are commands (POST /app/commands with kind run.plan, run.start or
// run.discard): the page shows each line first, as for every change.
func (s *Server) listPlans(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"plans": s.opts.Plans.List(r.Context())})
}

func (s *Server) showPlan(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	if !planKey(key) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found", "detail": plans.ErrUnknown.Error()})
		return
	}
	logLines, events := count(r, "log", 40, 400), count(r, "events", 30, 300)
	body, err := s.opts.Plans.Show(r.Context(), key, logLines, events)
	switch {
	case errors.Is(err, command.ErrNoRun):
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found", "detail": err.Error()})
	case errors.Is(err, command.ErrNoData):
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "unavailable", "detail": err.Error()})
	case err != nil:
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "bad gateway", "detail": err.Error()})
	default:
		writeRaw(w, http.StatusOK, body)
	}
}

// planKey: a run key as forge-ui makes one (12 hex digits), or any key the command runner accepts.
func planKey(key string) bool {
	if key == "" || len(key) > 64 {
		return false
	}
	for _, r := range key {
		if !(r >= '0' && r <= '9' || r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r == '_' || r == '-') {
			return false
		}
	}
	return true
}

// count is a query value from 0 to most, def when it is missing or not a number.
func count(r *http.Request, name string, def, most int) int {
	n, err := strconv.Atoi(r.URL.Query().Get(name))
	switch {
	case err != nil:
		return def
	case n < 0:
		return 0
	case n > most:
		return most
	}
	return n
}

func writeRaw(w http.ResponseWriter, status int, body []byte) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(body)
}
