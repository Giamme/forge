package server

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/Giamme/forge/dash/internal/layouts"
)

// The user's own layouts (internal/layouts) over HTTP:
//
//	GET    /app/layouts       {layouts: [...], read_only}: every saved layout, oldest first
//	PUT    /app/layouts/{id}  {name, panels, arrangement}: saves a new layout or a new version of one;
//	                          answers the saved layout
//	DELETE /app/layouts/{id}  removes one
//
// Every change goes out on the "layouts" topic, as GET answers, so another tab's menu follows.
// Layouts are the page's own arrangement, like its settings: read-only mode does not refuse them.
func (s *Server) listLayouts(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.layoutsBody())
}

func (s *Server) layoutsBody() map[string]any {
	return map[string]any{"layouts": s.opts.Layouts.List(), "read_only": s.opts.Layouts.ReadOnly()}
}

func (s *Server) putLayout(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, layouts.MaxBytes))
	if err != nil {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "too large", "detail": layouts.ErrTooLarge.Error()})
		return
	}
	var sent struct {
		Name        string          `json:"name"`
		Panels      int             `json:"panels"`
		Arrangement json.RawMessage `json:"arrangement"`
	}
	if err := json.Unmarshal(body, &sent); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "the layout was not saved", "detail": "the body is not a layout: " + err.Error()})
		return
	}
	saved, err := s.opts.Layouts.Put(layouts.Layout{
		ID: r.PathValue("id"), Name: sent.Name, Panels: sent.Panels, Arrangement: sent.Arrangement,
	}, time.Now())
	if err != nil {
		writeJSON(w, layoutStatus(err), map[string]string{"error": "the layout was not saved", "detail": sentence(err)})
		return
	}
	s.publishLayouts()
	writeJSON(w, http.StatusOK, saved)
}

func (s *Server) deleteLayout(w http.ResponseWriter, r *http.Request) {
	if err := s.opts.Layouts.Delete(r.PathValue("id")); err != nil {
		writeJSON(w, layoutStatus(err), map[string]string{"error": "the layout was not deleted", "detail": sentence(err)})
		return
	}
	s.publishLayouts()
	writeJSON(w, http.StatusOK, s.layoutsBody())
}

func (s *Server) publishLayouts() {
	if s.opts.Hub != nil {
		s.opts.Hub.Publish("layouts", s.layoutsBody())
	}
}

// layoutStatus is the status that answers one of the store's refusals.
func layoutStatus(err error) int {
	switch {
	case errors.Is(err, layouts.ErrNotFound):
		return http.StatusNotFound
	case errors.Is(err, layouts.ErrTaken), errors.Is(err, layouts.ErrNewer):
		return http.StatusConflict
	case errors.Is(err, layouts.ErrTooLarge):
		return http.StatusRequestEntityTooLarge
	case errors.Is(err, layouts.ErrID), errors.Is(err, layouts.ErrName), errors.Is(err, layouts.ErrNotJSON),
		errors.Is(err, layouts.ErrTooMany), errors.Is(err, layouts.ErrPanels):
		return http.StatusBadRequest
	}
	return http.StatusInternalServerError
}
