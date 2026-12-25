package main

import (
	"bytes"
	"cmp"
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
	"strconv"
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
// talks to this window before it sends a link; POST /show {"link", "startup", "folders"} is another open,
// which this window takes (takeOpen). stop removes liveFile.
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
			Link    string   `json:"link"`
			Startup string   `json:"startup"`
			Folders []string `json:"folders"`
		}
		if !hmac.Equal([]byte(r.Header.Get("X-Forge-Window-Token")), []byte(token)) ||
			json.NewDecoder(io.LimitReader(r.Body, maxOpen)).Decode(&body) != nil {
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
		d.takeOpen(link, body.Startup, body.Folders)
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

// maxOpen is far more than another open has to say, with as many folders as a command line holds.
const maxOpen = 1 << 20

// opensFile is locked while a window is about to open, until liveFile says that it is there.
const opensFile = "window.lock"

// alone waits until no other window of this app is about to open, and keeps the next one waiting until letIn. Whoever presses
// the icon twice, as one does in other places, has started two programs and wants one window.
func alone(stateDir string) (letIn func()) {
	file, err := os.OpenFile(filepath.Join(stateDir, opensFile), os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return func() {}
	}
	_ = lock(file) // some network drives have no locks
	return func() { _ = file.Close() }
}

// openInOther has the window that is open already take this open, and says whether there is one. As the launcher does before it
// starts this program (browser.ShowOpen), it sends the link only to the window that proves it has the token of liveFile.
func openInOther(stateDir string, link *url.URL, folders []string) bool {
	var live Live
	data, err := os.ReadFile(filepath.Join(stateDir, liveFile))
	if err != nil || json.Unmarshal(data, &live) != nil || live.Token == "" {
		return false
	}
	var hello struct {
		Proof string `json:"proof"`
	}
	nonce := rand.Text()
	if !live.ask("/hello", map[string]string{"nonce": nonce}, &hello) || !hmac.Equal([]byte(hello.Proof), []byte(proof(live.Token, nonce))) {
		return false
	}
	open := map[string]any{"startup": cmp.Or(os.Getenv(activationVariable), os.Getenv(startupVariable)), "folders": folders}
	if link != nil {
		open["link"] = link.String()
	}
	giveFront(live.PID)
	var shown struct {
		PID int `json:"pid"`
	}
	return live.ask("/show", open, &shown) && shown.PID == live.PID
}

// ask sends body to that window, and reads its answer.
func (live Live) ask(path string, body, answer any) bool {
	data, err := json.Marshal(body)
	if err != nil {
		return false
	}
	request, err := http.NewRequest(http.MethodPost, "http://127.0.0.1:"+strconv.Itoa(live.Port)+path, bytes.NewReader(data))
	if err != nil {
		return false
	}
	request.Header.Set("X-Forge-Window-Token", live.Token)
	client := http.Client{Timeout: 3 * time.Second, Transport: &http.Transport{Proxy: nil, DisableKeepAlives: true}}
	response, err := client.Do(request)
	if err != nil {
		return false
	}
	defer response.Body.Close()
	return response.StatusCode == http.StatusOK && json.NewDecoder(io.LimitReader(response.Body, 1024)).Decode(answer) == nil
}

// A Linux desktop gives each program that it starts a word, by which its window may come to the front: on Wayland the first, on
// X11 the second.
const (
	activationVariable = "XDG_ACTIVATION_TOKEN"
	startupVariable    = "DESKTOP_STARTUP_ID"
)

// takeOpen is what another open does in this window. With a link it wants the app's page there. With none somebody pressed the
// icon, or let go of folders on it, and an app that has stopped starts again. startup is the word of a Linux desktop that lets
// the window come (letForward).
func (d *desktop) takeOpen(link *url.URL, startup string, folders []string) {
	switch {
	case link != nil:
		d.goTo(link)
	case len(folders) > 0:
		go d.openFolders(folders)
	default:
		go d.startAgain()
	}
	select {
	case <-d.up:
		d.allow(startup)
		d.forward()
	default: // it is about to come up, before all others
	}
}

// goTo brings the app's page at link. The page that is there already stays, with what the person is at in it.
func (d *desktop) goTo(link *url.URL) {
	now := d.current()
	switch {
	case now == nil || origin(now) != origin(link) || now.RawQuery != link.RawQuery || link.Fragment != "" && !d.was.Load():
		fmt.Fprintf(d.stderr, "forge-dash-window: another open: loading the app at %s\n", origin(link))
		d.bring(link)
	case link.Fragment != "":
		d.tell(goScript(origin(link)+"/", link.Fragment))
	}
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

// bringForward shows the window over the others, out of the Dock or taskbar when it was minimised.
func (d *desktop) bringForward() {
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
