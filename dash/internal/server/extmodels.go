package server

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/Giamme/forge/dash/internal/extensions"
)

// The extensions' models and large files over HTTP:
//
//	GET  /app/extensions/models      {models, unused: {files, bytes}, read_only}: the models of the
//	                                 extensions that are on, with what of them is here, and what the
//	                                 store keeps that no extension names any more
//	POST /app/extensions/models      {key, model, do}: get, pause or remove one; {do: "clean"} deletes
//	                                 what no extension names
//	POST /app/extensions/file?key=&project=&folder=&path=&tool=
//	                                 the body is a file a frame writes (files.put), as it is; tool=1 for
//	                                 one it writes to answer a live tool
//
// Read-only mode fetches, writes and deletes nothing.

// ModelsTopic carries {models}: the state of every model, again at each change.
const ModelsTopic = "extension-models"

func (s *Server) listModels(w http.ResponseWriter, _ *http.Request) {
	files, bytes := s.opts.Extensions.UnusedModels()
	writeJSON(w, http.StatusOK, map[string]any{"models": s.opts.Extensions.Models(),
		"unused": map[string]int64{"files": int64(files), "bytes": bytes}, "read_only": s.readOnly()})
}

func (s *Server) changeModel(w http.ResponseWriter, r *http.Request) {
	if s.refuseReadOnly(w) {
		return
	}
	var sent struct {
		Key   string `json:"key"`
		Model string `json:"model"`
		Do    string `json:"do"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {key, model, do}"})
		return
	}
	switch sent.Do {
	case "get":
		err = s.opts.Extensions.GetModel(sent.Key, sent.Model)
	case "pause":
		err = s.opts.Extensions.PauseModel(sent.Key, sent.Model)
	case "remove":
		err = s.opts.Extensions.RemoveModel(sent.Key, sent.Model)
	case "clean":
		err = s.opts.Extensions.RemoveUnusedModels()
	default:
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "do is get, pause, remove or clean"})
		return
	}
	if err != nil {
		status := http.StatusConflict
		if errors.Is(err, extensions.ErrNoModel) {
			status = http.StatusNotFound
		}
		writeJSON(w, status, map[string]string{"error": "the model was not changed", "detail": err.Error()})
		return
	}
	s.listModels(w, r)
}

func (s *Server) putExtensionFile(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	project, ok := extensionProject(w, q.Get("project"))
	if !ok {
		return
	}
	body := http.MaxBytesReader(w, r.Body, extensions.LargeFileMax+1)
	result, cerr := s.opts.Extensions.PutFile(q.Get("key"), project, q.Get("folder"), q.Get("path"), body, s.readOnly(), q.Get("tool") == "1")
	if cerr != nil {
		writeJSON(w, http.StatusOK, map[string]any{"error": cerr})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"result": result})
}
