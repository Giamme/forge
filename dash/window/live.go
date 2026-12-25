package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"time"
)

// liveFile is the window's word that it is open, in the app's state folder: its pid, the loopback port
// it listens on, and the token a launcher must show. A second `forge dash open` reads it and asks this
// window to come forward (and to load a new link: the app started again, or a run to open) instead of
// opening a second window.
const liveFile = "window.json"

// Live is liveFile's content.
type Live struct {
	PID   int    `json:"pid"`
	Port  int    `json:"port"`
	Token string `json:"token"`
}

// listen starts the window's loopback listener and writes liveFile. Two routes, both with the token in
// X-Forge-Window-Token: POST /hello {"nonce"} answers HMAC-SHA256(token, nonce), so a launcher knows it
// talks to this window before it sends a link; POST /show {"link"} brings the window forward and, when
// link is set, loads it. stop removes liveFile.
func (d *desktop) listen() (stop func(), err error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return nil, err
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /hello", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Nonce string `json:"nonce"`
		}
		if !hmac.Equal([]byte(r.Header.Get("X-Forge-Window-Token")), []byte(token)) ||
			json.NewDecoder(io.LimitReader(r.Body, 1024)).Decode(&body) != nil || len(body.Nonce) < 16 {
			http.Error(w, "refused", http.StatusForbidden)
			return
		}
		writeAnswer(w, map[string]string{"proof": proof(token, body.Nonce)})
	})
	mux.HandleFunc("POST /show", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Link string `json:"link"`
		}
		if !hmac.Equal([]byte(r.Header.Get("X-Forge-Window-Token")), []byte(token)) ||
			json.NewDecoder(io.LimitReader(r.Body, maxLink+64)).Decode(&body) != nil {
			http.Error(w, "refused", http.StatusForbidden)
			return
		}
		var link *url.URL
		if body.Link != "" {
			if link, err = parseLink(body.Link); err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
		}
		d.forward(link)
		writeAnswer(w, map[string]int{"pid": os.Getpid()})
	})
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = server.Serve(listener) }()
	path := filepath.Join(d.o.stateDir, liveFile)
	live := Live{PID: os.Getpid(), Port: listener.Addr().(*net.TCPAddr).Port, Token: token}
	if err := writeJSON(path, live); err != nil {
		_ = server.Close()
		return nil, err
	}
	return func() {
		// another window may have written its own since: only this one's is removed
		var now Live
		if data, err := os.ReadFile(path); err == nil && json.Unmarshal(data, &now) == nil && now.PID == live.PID {
			_ = os.Remove(path)
		}
		_ = server.Close()
	}, nil
}

// isOpen says whether the app has a window already, which listens where its word says.
func isOpen(stateDir string) bool {
	var live Live
	data, err := os.ReadFile(filepath.Join(stateDir, liveFile))
	if err != nil || json.Unmarshal(data, &live) != nil {
		return false
	}
	conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", live.Port), time.Second)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

// proof is what a window answers to nonce: HMAC-SHA256 keyed by its token, in hex.
func proof(token, nonce string) string {
	mac := hmac.New(sha256.New, []byte(token))
	mac.Write([]byte(nonce))
	return hex.EncodeToString(mac.Sum(nil))
}

func writeAnswer(w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(value)
}

// loadApp brings the app's page at link into the window, or has the window open on it.
func (d *desktop) loadApp(link *url.URL) {
	d.mu.Lock()
	d.link = link
	win := d.win
	d.mu.Unlock()
	if win != nil {
		win.SetURL(d.address())
	}
}

// bringForward shows the window over the others, out of the Dock or taskbar when it was minimised, and
// loads link when one is given.
func (d *desktop) bringForward(link *url.URL) {
	if link != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: another open: loading the app at %s\n", origin(link))
		d.load(link)
	}
	if d.win.IsMinimised() {
		d.win.UnMinimise()
	}
	d.mu.Lock()
	d.closed = false
	d.mu.Unlock()
	d.win.Show()
	d.win.Focus()
	d.showMenu()
}
