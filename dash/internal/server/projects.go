package server

import (
	"context"
	"encoding/json"
	"net/http"
)

// Projects makes a folder a project before any run was in it, and takes such a one off the list again.
type Projects interface {
	Open(ctx context.Context, folder string) (OpenedProject, error)
	Close(root string) error
}

// OpenedProject is a project as the list has it: a folder inside a repository opens the repository.
type OpenedProject struct {
	ID   string `json:"id"`
	Root string `json:"root"`
	Name string `json:"name"`
}

// openProject serves POST /app/projects/open {"path": <absolute folder>}. It is the app's own list, so a read-only app
// has it too: nothing of forge's or in the folder changes.
func (s *Server) openProject(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path string `json:"path"`
	}
	if !readPath(w, r, &body, `send {"path": folder}`) {
		return
	}
	project, err := s.opts.Projects.Open(r.Context(), body.Path)
	if err != nil {
		commandError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, project)
}

// closeProject serves POST /app/projects/close {"root": <its folder>}. One that runs worked in stays a project by them.
func (s *Server) closeProject(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Root string `json:"root"`
	}
	if !readPath(w, r, &body, `send {"root": folder}`) {
		return
	}
	if err := s.opts.Projects.Close(body.Root); err != nil {
		commandError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"closed": true})
}

func readPath(w http.ResponseWriter, r *http.Request, into any, how string) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(into); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": how})
		return false
	}
	return true
}
