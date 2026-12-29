package server

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/url"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// How a page comes to the token, which every question to the app must carry. The link that `forge dash open` makes has it
// in its address, and it is to stay nowhere that others see: not in the address bar, not in the browser's history, and not
// in a cookie, since a browser sends those to every server on 127.0.0.1, whatever its port (#355).
//
// So the server answers the link with the same address and a word in the token's place, good for one page and for a minute
// (exchange). The page takes the word out of its address, gets the token for it (enter), and keeps that in its own storage,
// which a browser keeps apart for each port (web/src/lib/token.ts). From then on it goes in a header with every request. No
// page can set one on a websocket: there the token is the name of a protocol, beside the one that the server answers with.
const (
	enterRoute     = "POST /app/enter"
	enterParam     = "enter"
	enterFor       = time.Minute
	enterAgain     = 10 * time.Second // from its first use on: a page whose answer got lost asks again (web/src/lib/again.ts)
	socketProtocol = "forge-dash"
	tokenProtocol  = "forge-dash.token."
)

// enterWords are the words that are still good, each with the moment until which it is.
type enterWords struct {
	mu  sync.Mutex
	out map[string]time.Time
}

func (e *enterWords) give(now time.Time) string {
	random := make([]byte, 16)
	if _, err := rand.Read(random); err != nil {
		panic(err) // crypto/rand does not fail on the systems the app runs on
	}
	word := hex.EncodeToString(random)
	e.mu.Lock()
	defer e.mu.Unlock()
	for one, until := range e.out {
		if now.After(until) {
			delete(e.out, one)
		}
	}
	if e.out == nil {
		e.out = map[string]time.Time{}
	}
	e.out[word] = now.Add(enterFor)
	return word
}

func (e *enterWords) take(word string, now time.Time) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	until, there := e.out[word]
	if !there || now.After(until) {
		return false
	}
	if again := now.Add(enterAgain); again.Before(until) {
		e.out[word] = again
	}
	return true
}

var (
	oldLink  = "This link is not valid any more: run `" + opensBy(runtime.GOOS) + "` for a new one."
	needLink = "Open the dashboard with the link `" + opensBy(runtime.GOOS) + "` prints."
)

// opensBy is what a person types to open the app. The PowerShell of Windows refuses the script that npm puts there for `forge`
// alone, and every terminal of Windows runs its .cmd (web/src/lib/typed.ts).
func opensBy(goos string) string {
	if goos == "windows" {
		return "forge.cmd dash open"
	}
	return "forge dash open"
}

// exchange answers the link: it sends the browser on to the same address with a word in place of the token.
func (s *Server) exchange(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	if !s.equal(query.Get("token")) {
		refuse(w, r, http.StatusUnauthorized, oldLink)
		return
	}
	query.Del("token")
	query.Set(enterParam, s.words.give(time.Now()))
	target := url.URL{Path: r.URL.Path, RawQuery: query.Encode()}
	if target.Path == "" {
		target.Path = "/"
	}
	// The fragment (#/runs/<key>) is kept by the browser across the redirect.
	http.Redirect(w, r, target.String(), http.StatusSeeOther)
}

// enter gives the page the token for its word: {"word"} is answered with {"token"}.
func (s *Server) enter(w http.ResponseWriter, r *http.Request) {
	var said struct {
		Word string `json:"word"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<10)).Decode(&said); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request"})
		return
	}
	if !s.words.take(said.Word, time.Now()) {
		refuse(w, r, http.StatusUnauthorized, oldLink)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"token": s.opts.Token})
}

// needsToken says whether a request is one for the app or for forge's data. The page's own files hold neither, and are
// the same for everyone.
func (s *Server) needsToken(r *http.Request) bool {
	_, route := s.mux.Handler(r)
	return route != staticRoute && route != enterRoute
}

// tokenValid says whether the request carries the token.
func (s *Server) tokenValid(r *http.Request) bool {
	if sent := r.Header.Get(TokenHeader); sent != "" {
		return s.equal(sent)
	}
	if !isWebsocket(r) {
		return false
	}
	for _, line := range r.Header.Values("Sec-WebSocket-Protocol") {
		for name := range strings.SplitSeq(line, ",") {
			if sent, ok := strings.CutPrefix(strings.TrimSpace(name), tokenProtocol); ok {
				return s.equal(sent)
			}
		}
	}
	return false
}

// accept takes a websocket. A browser drops one when none of the protocols that the page named comes back.
func accept(w http.ResponseWriter, r *http.Request) (*websocket.Conn, error) {
	return websocket.Accept(w, r, &websocket.AcceptOptions{Subprotocols: []string{socketProtocol}, CompressionMode: websocket.CompressionDisabled})
}
