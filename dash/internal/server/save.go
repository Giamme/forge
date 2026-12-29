package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/Giamme/forge/dash/internal/dataserver"
)

// The most a saved file holds: the page's own text (a layout, the cloud's positions), a file an
// extension's page hands over (a picture), and a download of the data server's (a run's export, one HTML
// file with the run's texts in it).
const (
	maxSavedText     = 16 << 20
	maxSavedBytes    = 256 << 20
	maxSavedDownload = 512 << 20
)

// defaultSavedName names a file nothing named.
const defaultSavedName = "forge-download"

// saveFile serves POST /app/save-file: a file the app hands the user in its desktop window, where the
// webview has no downloads of its own to speak of. The app writes it in the user's Downloads folder
// under the name asked for, with a number when one by that name is there, readable by the user only (a
// run's export can hold the run's code and notes), and answers where it went. The body is
// {"name": ..., "text": ...}, the page's own text, or {"from": "/api/..."}, a download of the data
// server's, named as the data server names it unless a name is given. Read-only mode allows it: it is
// what a browser's download does, and changes nothing forge keeps.
func (s *Server) saveFile(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name string  `json:"name"`
		Text *string `json:"text"`
		From string  `json:"from"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxSavedText+64<<10)).Decode(&body); err != nil ||
		(body.Text == nil) == (body.From == "") {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request",
			"detail": `send {"name": file name, "text": text} or {"from": "/api/..."}`})
		return
	}
	content := io.Reader(nil)
	name := body.Name
	limit := int64(maxSavedText)
	if body.Text != nil {
		content = strings.NewReader(*body.Text)
	} else {
		download, status, err := s.fetchDownload(r, body.From)
		if err != nil {
			writeJSON(w, status, map[string]string{"error": "not saved", "detail": err.Error()})
			return
		}
		defer download.Body.Close()
		content = download.Body
		limit = maxSavedDownload
		if name == "" {
			if _, params, err := mime.ParseMediaType(download.Header.Get("Content-Disposition")); err == nil {
				name = params["filename"]
			}
		}
	}
	s.saveIn(w, name, content, limit)
}

// saveBytes serves POST /app/save-bytes?name=: a file whose bytes are the request's body, as an extension's
// page hands them to the user (ui.save), such as a picture. It is saved as saveFile saves a text.
func (s *Server) saveBytes(w http.ResponseWriter, r *http.Request) {
	s.saveIn(w, r.URL.Query().Get("name"), http.MaxBytesReader(w, r.Body, maxSavedBytes+1), maxSavedBytes)
}

// saveIn writes content in the Downloads folder under name, limit bytes at most, and answers where it went.
func (s *Server) saveIn(w http.ResponseWriter, name string, content io.Reader, limit int64) {
	dir, err := s.opts.Downloads()
	if err == nil {
		err = os.MkdirAll(dir, 0o755)
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "not saved", "detail": "no Downloads folder: " + err.Error()})
		return
	}
	file, err := createUnique(dir, savedName(name))
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "not saved", "detail": err.Error()})
		return
	}
	written, err := io.Copy(file, io.LimitReader(content, limit+1))
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err == nil && written > limit {
		err = fmt.Errorf("the file is larger than %d MB", limit>>20)
	}
	if err != nil {
		_ = os.Remove(file.Name())
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "not saved", "detail": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"name": filepath.Base(file.Name()), "path": tilde(file.Name())})
}

// fetchDownload reads from, an address of the app's /api/, from the data server, as the app's /api/
// passes a read on (api).
func (s *Server) fetchDownload(r *http.Request, from string) (*http.Response, int, error) {
	address, err := url.Parse(from)
	if err != nil || address.Scheme != "" || address.Host != "" || address.User != nil ||
		!strings.HasPrefix(address.Path, "/api/") || path.Clean(address.Path) != address.Path {
		return nil, http.StatusBadRequest, errors.New("from must be an address of the app's /api/")
	}
	port, up := 0, false
	if s.opts.Data != nil {
		port, up = s.opts.Data()
	}
	if !up {
		return nil, http.StatusServiceUnavailable, errors.New("the data server is not running")
	}
	target := url.URL{Scheme: "http", Host: net.JoinHostPort(Host, strconv.Itoa(port)), Path: address.Path, RawQuery: address.RawQuery}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, target.String(), nil)
	if err != nil {
		return nil, http.StatusBadRequest, err
	}
	if s.opts.DataToken != "" {
		req.Header.Set(dataserver.TokenHeader, s.opts.DataToken)
	}
	response, err := dataTransport.RoundTrip(req)
	if err != nil {
		return nil, http.StatusBadGateway, errors.New("the data server did not answer")
	}
	if response.StatusCode != http.StatusOK {
		response.Body.Close()
		return nil, http.StatusBadGateway, fmt.Errorf("the data server answered %d", response.StatusCode)
	}
	return response, http.StatusOK, nil
}

// savedName is name as a file name on every system: its last part, without the characters a system
// refuses in one, and not a name Windows keeps for a device.
func savedName(name string) string {
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	name = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f || strings.ContainsRune(`<>:"|?*`, r) {
			return -1
		}
		return r
	}, name)
	name = strings.Trim(name, " .")
	if len(name) > 120 {
		ext := filepath.Ext(name)
		if len(ext) > 20 {
			ext = ""
		}
		name = strings.TrimRight(name[:120-len(ext)], " .") + ext
	}
	stem := strings.ToUpper(strings.TrimSuffix(name, filepath.Ext(name)))
	switch stem {
	case "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
		"LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9":
		name = "forge-" + name
	}
	if name == "" {
		return defaultSavedName
	}
	return name
}

// createUnique creates name in dir, or "name (1).ext", "name (2).ext" and on when it is there: never
// over a file of the user's.
func createUnique(dir, name string) (*os.File, error) {
	ext := filepath.Ext(name)
	stem := strings.TrimSuffix(name, ext)
	for n := 0; n < 1000; n++ {
		candidate := name
		if n > 0 {
			candidate = stem + " (" + strconv.Itoa(n) + ")" + ext
		}
		file, err := os.OpenFile(filepath.Join(dir, candidate), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
		if err == nil {
			return file, nil
		}
		if !errors.Is(err, os.ErrExist) {
			return nil, err
		}
	}
	return nil, fmt.Errorf("%s has too many files named %s", dir, name)
}

// tilde is path with the home folder as ~.
func tilde(path string) string {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return path
	}
	if rest, ok := strings.CutPrefix(path, home); ok && (rest == "" || os.IsPathSeparator(rest[0])) {
		return "~" + rest
	}
	return path
}
