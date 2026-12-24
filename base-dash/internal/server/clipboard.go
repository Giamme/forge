package server

import (
	"encoding/json"
	"net/http"

	"github.com/Giamme/forge/dash/internal/clipboard"
)

// copyText serves POST /app/clipboard: {"text": ...} goes on the system clipboard. The desktop
// window's webview can refuse the page's own clipboard (navigator.clipboard), so the page falls back on
// this; the app runs the system's tool (pbcopy, wl-copy, xclip, xsel, PowerShell's Set-Clipboard).
func (s *Server) copyText(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Text *string `json:"text"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, clipboard.MaxText+1024)).Decode(&body); err != nil || body.Text == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": `send {"text": text}`})
		return
	}
	if len(*body.Text) > clipboard.MaxText {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "too long", "detail": "at most 1 MiB"})
		return
	}
	if err := s.opts.Clipboard(*body.Text); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "not copied", "detail": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"copied": true})
}
