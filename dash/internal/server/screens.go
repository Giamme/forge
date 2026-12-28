package server

import (
	"context"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

// ofProject answers what read says of the project that the request names (?project=ID).
func ofProject(read func(ctx context.Context, project string) (any, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		answer, err := read(r.Context(), r.URL.Query().Get("project"))
		if err != nil {
			commandError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, answer)
	}
}

var (
	lookProject = regexp.MustCompile(`^[0-9a-f]{8}$`)
	// lookFile is a picture as forge names it (forge_look.py), or look.log, what the project's server said.
	lookFile = regexp.MustCompile(`^(look\.log|[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}\.png)$`)
)

// look serves a file of the last look at a project's pages (the command screens.try): GET
// /app/screens/<project>/look/<file>. The next look uses the same names, so nothing keeps them.
func (s *Server) look(w http.ResponseWriter, r *http.Request) {
	project, name := r.PathValue("project"), r.PathValue("file")
	file, at, err := s.openLook(project, name)
	if err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found", "detail": "the last look at this project left no such file"})
		return
	}
	defer file.Close()
	kind := "image/png"
	if filepath.Ext(name) != ".png" {
		kind = "text/plain; charset=utf-8"
	}
	w.Header().Set("Content-Type", kind)
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	http.ServeContent(w, r, "", at, file)
}

// openLook opens a file of a project's look, and answers when it was written. A link that leads out of the folder is no
// file of it.
func (s *Server) openLook(project, name string) (*os.File, time.Time, error) {
	if s.opts.Looks == "" || !lookProject.MatchString(project) || !lookFile.MatchString(name) {
		return nil, time.Time{}, fs.ErrNotExist
	}
	file, err := os.OpenInRoot(filepath.Join(s.opts.Looks, project), name)
	if err != nil {
		return nil, time.Time{}, err
	}
	info, err := file.Stat()
	if err == nil && !info.Mode().IsRegular() {
		err = fs.ErrNotExist
	}
	if err != nil {
		_ = file.Close()
		return nil, time.Time{}, err
	}
	return file, info.ModTime(), nil
}
