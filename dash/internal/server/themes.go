package server

import (
	"net/http"

	"github.com/Giamme/forge/dash/internal/themes"
)

// themeFiles serves GET /app/themes/files: the themes folder's path and its theme files, each with its
// text when it passes the check, else what is wrong with it.
func (s *Server) themeFiles(w http.ResponseWriter, r *http.Request) {
	schema, err := themes.Load()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	files, err := schema.List(s.opts.ThemesDir)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "the themes folder cannot be read: " + err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"dir": s.opts.ThemesDir, "files": files})
}
