package server

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"

	"github.com/Giamme/forge/dash/internal/extensions"
)

// The extensions (internal/extensions) over HTTP:
//
//	GET  /app/extensions[?project=DIR]  {dir, project, extensions, read_only}: every extension found,
//	                                    with the picked project's own when DIR (its absolute root) is given
//	POST /app/extensions/allow          {key, project, digest}: the user accepted the card whose digest
//	                                    was shown; the extension is on
//	POST /app/extensions/enable         {key, project}: turns an allowed extension on again
//	POST /app/extensions/disable        {key, project}: turns it off
//
// Each answers the extension as it is now; changes go out on the "extensions" topic. Read-only mode
// refuses every change.
func (s *Server) listExtensions(w http.ResponseWriter, r *http.Request) {
	project, ok := extensionProject(w, r.URL.Query().Get("project"))
	if !ok {
		return
	}
	list := s.opts.Extensions.List(project)
	writeJSON(w, http.StatusOK, map[string]any{"dir": list.Dir, "project": list.Project, "extensions": list.Extensions, "read_only": s.readOnly()})
}

// extensionProject checks a project's root as the page sends it: absolute, clean, and a folder.
func extensionProject(w http.ResponseWriter, project string) (string, bool) {
	if project == "" {
		return "", true
	}
	if !filepath.IsAbs(project) || filepath.Clean(project) != project {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad project", "detail": "the project is its root folder's absolute path"})
		return "", false
	}
	if info, err := os.Stat(project); err != nil || !info.IsDir() {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad project", "detail": project + " is not a folder"})
		return "", false
	}
	return project, true
}

func (s *Server) changeExtension(verb string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.readOnly() {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "read-only",
				"detail": "the app is read-only: turn read-only off in Settings to change extensions"})
			return
		}
		var sent struct {
			Key     string `json:"key"`
			Project string `json:"project"`
			Digest  string `json:"digest"`
		}
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
		if err != nil || json.Unmarshal(body, &sent) != nil || sent.Key == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {key, project" + map[bool]string{true: ", digest"}[verb == "allow"] + "}"})
			return
		}
		project, ok := extensionProject(w, sent.Project)
		if !ok {
			return
		}
		var e extensions.Extension
		switch verb {
		case "allow":
			e, err = s.opts.Extensions.Allow(sent.Key, project, sent.Digest)
		case "enable":
			e, err = s.opts.Extensions.SetOn(sent.Key, project, true)
		default:
			e, err = s.opts.Extensions.SetOn(sent.Key, project, false)
		}
		if err != nil {
			status := http.StatusInternalServerError
			switch {
			case errors.Is(err, extensions.ErrNotFound):
				status = http.StatusNotFound
			case errors.Is(err, extensions.ErrProblems), errors.Is(err, extensions.ErrStale), errors.Is(err, extensions.ErrNoConsent):
				status = http.StatusConflict
			}
			writeJSON(w, status, map[string]any{"error": "the extension was not changed", "detail": err.Error(), "extension": e})
			return
		}
		writeJSON(w, http.StatusOK, e)
	}
}
