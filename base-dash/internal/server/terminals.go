package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/coder/websocket"

	"github.com/Giamme/forge/dash/internal/term"
)

// The terminals (internal/term) over HTTP:
//
//	GET    /app/terminals              {"sessions":[...],"max":16}; the "terminals" topic carries the same
//	POST   /app/terminals              {"command":[...],"dir":"...","title":"...","cols":80,"rows":24} → 201, the session
//	DELETE /app/terminals/{id}         ends the session and every process it started
//	POST   /app/terminals/{id}/type    {"text":"..."}: typed in, not sent (one line)
//	POST   /app/terminals/{id}/name    {"name":"..."}: the person's own name for it; "" takes it back
//	GET    /app/terminals/{id}/stream  a websocket to one session; ?from=<offset> picks up where a page stopped
//
// The stream carries the terminal's bytes as they are, in binary messages, and JSON text messages
// for the rest:
//
//	server → page  {"type":"hello","session":{...},"offset":N,  first: the output that follows starts at N;
//	                "answered":A,"answer":true,                a page that asked for another offset clears its screen
//	                "state":"..."}                             and draws state: the modes and the look the program had
//	                                                           set before N. Other pages drew the output before A and answered the
//	                                                           program's queries in it; answer says whether this page
//	                                                           answers the queries after A (one page does)
//	server → page  binary                                     output, in order, each message after the one before
//	server → page  {"type":"reset","offset":N,"state":"..."}  the page fell behind what the session keeps: clear the
//	                                                           screen and draw state; the output from N follows
//	server → page  {"type":"exit","code":C}                   the program ended, after the output before
//	server → page  {"type":"answer","on":true}                from the output before on, this page answers the
//	                                                           program's queries, or (false) another page does
//	server → page  {"type":"notice","detail":"..."}           input was dropped: the program is not reading
//	server → page  {"type":"closed"}                          the session was closed; the socket closes
//	page → server  binary                                     input, at most term.MaxFrame bytes a message
//	page → server  {"type":"ack","offset":N}                  the page has drawn the output before N
//	page → server  {"type":"resize","cols":C,"rows":R}
//	page → server  {"type":"visibility","hidden":true}        the page does not show the session now; "looked":true:
//	                                                           it does, in the window in front; "held":true: and the
//	                                                           session has the keys
//
// The server sends at most term.Window bytes beyond the page's last ack: a page that draws slowly
// is never flooded, and while it shows the session the program waits for it.

// ErrTerminalReadOnly is the notice a page gets when what is typed goes nowhere.
var ErrTerminalReadOnly = errors.New("the app is read-only: what you type is not sent")

// TerminalList is what GET /app/terminals answers and the "terminals" topic carries.
type TerminalList struct {
	Sessions []term.Info `json:"sessions"`
	Max      int         `json:"max"`
	ReadOnly bool        `json:"read_only"`
	Blind    bool        `json:"blind,omitempty"` // no session says what its shell runs (term.Manager.Blind)
}

// Terminals describes the manager's sessions.
func Terminals(manager *term.Manager) TerminalList { return TerminalsOf(manager, manager.List()) }

// TerminalsOf describes sessions, a list that the manager handed out.
func TerminalsOf(manager *term.Manager, sessions []term.Info) TerminalList {
	return TerminalList{Sessions: sessions, Max: manager.Max(), ReadOnly: manager.ReadOnly(), Blind: manager.Blind()}
}

func (s *Server) listTerminals(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, Terminals(s.opts.Terminals))
}

// listShells answers the shells a terminal can run, the user's own first, for the shell setting.
func (s *Server) listShells(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"shells": s.opts.Terminals.Shells()})
}

func (s *Server) openTerminal(w http.ResponseWriter, r *http.Request) {
	if s.readOnly() || s.opts.Terminals.ReadOnly() {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "read-only", "detail": term.ErrReadOnly.Error()})
		return
	}
	var req term.OpenRequest
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 256<<10))
	if err == nil && len(body) > 0 {
		err = json.Unmarshal(body, &req)
	}
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "the request is not a terminal's JSON"})
		return
	}
	s.open(w, req)
}

// open opens a session the page asked for, and answers with it.
func (s *Server) open(w http.ResponseWriter, req term.OpenRequest) {
	req.Opener = "you"
	info, err := s.opts.Terminals.Open(req)
	if err != nil {
		var bad *term.RequestError
		status := http.StatusInternalServerError
		switch {
		case errors.As(err, &bad):
			status = http.StatusBadRequest
		case errors.Is(err, term.ErrReadOnly):
			status = http.StatusForbidden
		case errors.Is(err, term.ErrTooMany):
			status = http.StatusTooManyRequests
		case errors.Is(err, term.ErrClosing):
			status = http.StatusServiceUnavailable
		}
		writeJSON(w, status, map[string]string{"error": "the terminal did not open", "detail": err.Error()})
		return
	}
	writeJSON(w, http.StatusCreated, info)
}

func (s *Server) closeTerminal(w http.ResponseWriter, r *http.Request) {
	if !s.opts.Terminals.Close(r.PathValue("id")) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found", "detail": "no such terminal"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"closed": true})
}

// streamMessage is every JSON message of the stream, both ways.
type streamMessage struct {
	Type    string     `json:"type"`
	Session *term.Info `json:"session,omitempty"`
	Offset  *int64     `json:"offset,omitempty"`
	Code    *int       `json:"code,omitempty"`
	Detail  string     `json:"detail,omitempty"`
	Cols    int        `json:"cols,omitempty"`
	Rows    int        `json:"rows,omitempty"`
	Hidden  *bool      `json:"hidden,omitempty"`
	Looked  bool       `json:"looked,omitempty"`
	Held    bool       `json:"held,omitempty"`
	State   string     `json:"state,omitempty"` // hello and reset
	// hello: how far other pages had drawn (and answered) the output, and whether this page answers
	Answered *int64 `json:"answered,omitempty"`
	Answer   *bool  `json:"answer,omitempty"`
	On       *bool  `json:"on,omitempty"` // answer
}

func (s *Server) streamTerminal(w http.ResponseWriter, r *http.Request) {
	session, ok := s.opts.Terminals.Get(r.PathValue("id"))
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found", "detail": "no such terminal"})
		return
	}
	from := int64(-1)
	if value := r.URL.Query().Get("from"); value != "" {
		if parsed, err := strconv.ParseInt(value, 10, 64); err == nil && parsed >= 0 {
			from = parsed
		}
	}
	hidden := r.URL.Query().Get("hidden") == "1"
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{CompressionMode: websocket.CompressionDisabled})
	if err != nil {
		return // Accept has answered the request
	}
	conn.SetReadLimit(term.MaxFrame + 1024)
	// Not the request's context: the server's shutdown does not end a hijacked connection. The
	// stream ends when the page goes, when the session closes, or when the app closes every session.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	attachment, offset, state := session.Attach(from, hidden)
	defer attachment.Detach()
	info := session.Info()
	answered, answering := attachment.Answered(), attachment.Answering()
	hello := streamMessage{Type: "hello", Session: &info, Offset: &offset, Answered: &answered, Answer: &answering, State: state}
	if !s.sendJSON(ctx, conn, hello) {
		_ = conn.CloseNow()
		return
	}

	go s.readStream(ctx, cancel, conn, attachment)
	go keepAlive(ctx, cancel, conn, s.pingEvery())
	buf := make([]byte, term.MaxFrame)
	for {
		event, err := attachment.Next(ctx, buf)
		if err != nil {
			_ = conn.CloseNow()
			return
		}
		sent := true
		switch event.Kind {
		case term.Output:
			sent = s.send(ctx, conn, websocket.MessageBinary, event.Data)
		case term.Reset:
			offset := event.Offset
			sent = s.sendJSON(ctx, conn, streamMessage{Type: "reset", Offset: &offset, State: event.State})
		case term.Exit:
			code := event.Code
			sent = s.sendJSON(ctx, conn, streamMessage{Type: "exit", Code: &code})
		case term.Answer:
			on := event.On
			sent = s.sendJSON(ctx, conn, streamMessage{Type: "answer", On: &on})
		case term.Closed:
			_ = s.sendJSON(ctx, conn, streamMessage{Type: "closed"})
			_ = conn.Close(websocket.StatusNormalClosure, "the terminal was closed")
			return
		}
		if !sent {
			_ = conn.CloseNow()
			return
		}
	}
}

// readStream takes the page's input and messages until the page goes.
func (s *Server) readStream(ctx context.Context, cancel context.CancelFunc, conn *websocket.Conn, attachment *term.Attachment) {
	defer cancel()
	session := attachment.Session()
	refused := false // the page was told its input goes nowhere
	for {
		kind, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		if kind == websocket.MessageBinary {
			// A session open before read-only mode was turned on keeps running, and shows its output, but
			// takes no input while it is on.
			if s.readOnly() || s.opts.Terminals.ReadOnly() {
				if !refused {
					refused = true
					_ = s.sendJSON(ctx, conn, streamMessage{Type: "notice", Detail: ErrTerminalReadOnly.Error()})
				}
				continue
			}
			refused = false
			if err := attachment.Write(data); errors.Is(err, term.ErrInputFull) {
				_ = s.sendJSON(ctx, conn, streamMessage{Type: "notice", Detail: err.Error()})
			}
			continue
		}
		var message streamMessage
		if json.Unmarshal(data, &message) != nil {
			continue
		}
		switch message.Type {
		case "ack":
			if message.Offset != nil {
				attachment.Ack(*message.Offset)
			}
		case "resize":
			_ = session.Resize(message.Cols, message.Rows)
		case "visibility":
			if message.Hidden != nil {
				attachment.See(term.Sight{Hidden: *message.Hidden, Looked: message.Looked, Held: message.Held})
			}
		}
	}
}

// keepAlive pings the page; a page that does not answer is gone, and its stream ends.
func keepAlive(ctx context.Context, cancel context.CancelFunc, conn *websocket.Conn, every time.Duration) {
	ticker := time.NewTicker(every)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			pingCtx, done := context.WithTimeout(ctx, 10*time.Second)
			err := conn.Ping(pingCtx)
			done()
			if err != nil {
				cancel()
				return
			}
		}
	}
}

func (s *Server) pingEvery() time.Duration {
	if s.opts.Hub != nil && s.opts.Hub.PingEvery > 0 {
		return s.opts.Hub.PingEvery
	}
	return 20 * time.Second
}

func (s *Server) send(ctx context.Context, conn *websocket.Conn, kind websocket.MessageType, data []byte) bool {
	writeCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return conn.Write(writeCtx, kind, data) == nil
}

func (s *Server) sendJSON(ctx context.Context, conn *websocket.Conn, message streamMessage) bool {
	data, err := json.Marshal(message)
	if err != nil {
		return false
	}
	return s.send(ctx, conn, websocket.MessageText, data)
}

// nameTerminal gives a terminal the person's own name: {name}, one line; none takes it back.
func (s *Server) nameTerminal(w http.ResponseWriter, r *http.Request) {
	var sent struct {
		Name string `json:"name"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {name}"})
		return
	}
	switch info, err := s.opts.Terminals.Rename(r.PathValue("id"), sent.Name); {
	case err == nil:
		writeJSON(w, http.StatusOK, info)
	case errors.Is(err, term.ErrNotFound):
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found", "detail": err.Error()})
	default:
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": err.Error()})
	}
}

// typeTerminal types a line into a terminal and sends nothing: {text}, one line (term.TypedLine). The
// page's Send to the AI uses it for an extension's problems.
func (s *Server) typeTerminal(w http.ResponseWriter, r *http.Request) {
	var sent struct {
		Text string `json:"text"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 16<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {text}"})
		return
	}
	if s.readOnly() {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "read-only", "detail": term.ErrReadOnly.Error()})
		return
	}
	switch err := s.opts.Terminals.Type(r.PathValue("id"), sent.Text); {
	case err == nil:
		writeJSON(w, http.StatusOK, map[string]bool{"typed": true})
	case errors.Is(err, term.ErrNotFound):
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found", "detail": err.Error()})
	case errors.Is(err, term.ErrReadOnly):
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "read-only", "detail": err.Error()})
	case errors.Is(err, term.ErrNotTyped):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": err.Error()})
	default:
		writeJSON(w, http.StatusConflict, map[string]string{"error": "not typed", "detail": err.Error()})
	}
}
