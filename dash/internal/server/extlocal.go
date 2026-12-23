package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/coder/websocket"

	"github.com/Giamme/forge/dash/internal/extensions"
)

// The programs of this computer that extensions talk to (Contract 12):
//
//	GET  /app/extensions/local       {programs, read_only}: each program of the extensions that are on,
//	                                 whether it runs, and the last calls to it
//	POST /app/extensions/local       {key, program, do}: look asks all of the extension's whether they
//	                                 run; on and off say whether it may talk to one; port gives one
//	                                 another port ({port}, 0 for the manifest's)
//	GET  /app/extensions/local/call  a websocket for one call: a browser keeps few connections to a
//	                                 server at a time, and a model may write for minutes on one
//
// On that websocket the page sends the call as text, {…LocalAsk, stream, body: the size of its body}, and
// then the body in binary messages. It hears {type: "page"} when the user is to confirm it first; else
// {type: "answer", status, headers}, then what the program said, and {type: "end"}. A fetch's answer comes
// in binary messages; of a stream, each line or event is {type: "part", text, event, id} and anything
// else binary. {type: "error", error} ends it at any time, and so does the page when it closes it.

// LocalTopic carries {programs}: how the local programs stand, again at each change.
const LocalTopic = "extension-local"

func (s *Server) listLocal(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"programs": s.opts.Extensions.LocalPrograms(), "read_only": s.readOnly()})
}

func (s *Server) changeLocal(w http.ResponseWriter, r *http.Request) {
	var sent struct {
		Key     string `json:"key"`
		Program string `json:"program"`
		Do      string `json:"do"`
		Port    int    `json:"port"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {key, program, do, port}"})
		return
	}
	if sent.Do != "look" && s.refuseReadOnly(w) {
		return
	}
	off := sent.Do == "off"
	switch sent.Do {
	case "look":
		err = s.opts.Extensions.LookLocal(r.Context(), sent.Key)
	case "on", "off":
		err = s.opts.Extensions.SetLocal(sent.Key, sent.Program, extensions.LocalChange{Off: &off})
	case "port":
		err = s.opts.Extensions.SetLocal(sent.Key, sent.Program, extensions.LocalChange{Port: &sent.Port})
	default:
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "do is look, on, off or port"})
		return
	}
	if err != nil {
		status := http.StatusInternalServerError
		switch {
		case errors.Is(err, extensions.ErrNoLocal):
			status = http.StatusNotFound
		case errors.Is(err, extensions.ErrLocalPort):
			status = http.StatusBadRequest
		}
		writeJSON(w, status, map[string]string{"error": "the program was not changed", "detail": err.Error()})
		return
	}
	s.listLocal(w, r)
}

// localMessage is every JSON message of a call's websocket that the app sends.
type localMessage struct {
	Type    string                `json:"type"`
	Status  int                   `json:"status,omitempty"`
	Headers map[string]string     `json:"headers,omitempty"`
	Text    string                `json:"text,omitempty"`
	Event   string                `json:"event,omitempty"`
	ID      string                `json:"id,omitempty"`
	Error   *extensions.CallError `json:"error,omitempty"`
}

// localPiece is how much of a body or an answer goes in one binary message.
const localPiece = 512 << 10

func (s *Server) callLocal(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{CompressionMode: websocket.CompressionDisabled})
	if err != nil {
		return // Accept has answered the request
	}
	defer func() { _ = conn.CloseNow() }()
	conn.SetReadLimit(localPiece + 1024)
	// Not the request's context: a hijacked connection outlives it. The call ends with its websocket.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	send := func(kind websocket.MessageType, data []byte) error {
		if !s.send(ctx, conn, kind, data) {
			cancel()
			return context.Canceled
		}
		return nil
	}
	tell := func(message localMessage) error {
		data, err := json.Marshal(message)
		if err != nil {
			return err
		}
		return send(websocket.MessageText, data)
	}
	end := func(page bool, cerr *extensions.CallError) {
		last := localMessage{Type: "end"}
		switch {
		case page:
			last.Type = "page"
		case cerr != nil:
			last.Type, last.Error = "error", cerr
		}
		if tell(last) == nil {
			_ = conn.Close(websocket.StatusNormalClosure, "")
		}
	}
	ask, stream, cerr := readLocalAsk(ctx, conn)
	if cerr != nil {
		end(false, cerr)
		return
	}
	ask.ReadOnly = s.readOnly()
	// The page says nothing more: from here on, its end of the line closing ends the call.
	ctx = conn.CloseRead(ctx)
	begin := func(reply extensions.LocalReply) error {
		return tell(localMessage{Type: "answer", Status: reply.Status, Headers: reply.Headers})
	}
	if stream {
		end(s.opts.Extensions.StreamLocal(ctx, ask, begin, func(part extensions.LocalPart) error {
			if part.Bytes != nil {
				return send(websocket.MessageBinary, part.Bytes)
			}
			return tell(localMessage{Type: "part", Text: part.Text, Event: part.Event, ID: part.ID})
		}))
		return
	}
	reply, page, cerr := s.opts.Extensions.FetchLocal(ctx, ask)
	if page || cerr != nil {
		end(page, cerr)
		return
	}
	if begin(reply) != nil {
		return
	}
	for rest := reply.Body; len(rest) > 0; {
		n := min(len(rest), localPiece)
		if send(websocket.MessageBinary, rest[:n]) != nil {
			return
		}
		rest = rest[n:]
	}
	end(false, nil)
}

// readLocalAsk reads the call and its body, which the page sends at once.
func readLocalAsk(ctx context.Context, conn *websocket.Conn) (extensions.LocalAsk, bool, *extensions.CallError) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	invalid := func(text string) *extensions.CallError {
		return &extensions.CallError{Kind: extensions.KindInvalid, Message: text}
	}
	var sent struct {
		extensions.LocalAsk
		Stream bool `json:"stream"`
		Body   int  `json:"body"`
	}
	kind, data, err := conn.Read(ctx)
	if err != nil || kind != websocket.MessageText || json.Unmarshal(data, &sent) != nil || sent.Key == "" || sent.Body < 0 {
		return extensions.LocalAsk{}, false, invalid("send {key, program, method, path, query, headers, stream, body}")
	}
	if sent.Body > extensions.MaxLocalSend {
		return extensions.LocalAsk{}, false, &extensions.CallError{Kind: extensions.KindTooLarge, Message: "a call's body is 16 MB at most"}
	}
	body := make([]byte, 0, sent.Body)
	for len(body) < sent.Body {
		kind, data, err := conn.Read(ctx)
		if err != nil || kind != websocket.MessageBinary || len(body)+len(data) > sent.Body {
			return extensions.LocalAsk{}, false, invalid("the call's body did not arrive whole")
		}
		body = append(body, data...)
	}
	sent.LocalAsk.Body = body
	return sent.LocalAsk, sent.Stream, nil
}
