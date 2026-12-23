package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/Giamme/forge/dash/internal/extensions"
)

const talksManifest = `{"forge_dash_extension": 1, "id": "talks", "name": "Talks",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "local": [{"id": "writer", "title": "Writer", "port": %d, "probe": {"path": "/version", "has": "version"}, "calls": [
    {"method": "GET", "path": "/tags"},
    {"method": "POST", "path": "/echo"},
    {"method": "POST", "path": "/chat", "stream": true},
    {"method": "GET", "path": "/sound", "stream": true},
    {"method": "GET", "path": "/hold", "stream": true},
    {"method": "POST", "path": "/pull", "title": "Fetch a model", "changes": true}]}]}`

// localFixture is an app with one extension that is on and talks to a stand-in program; left closes once
// the program has seen a call on /hold end.
type localFixture struct {
	*fixture
	program *httptest.Server
	port    int
	pulls   atomic.Int32
	left    chan struct{}
	locked  atomic.Bool
}

func newLocalFixture(t *testing.T) *localFixture {
	t.Helper()
	l := &localFixture{left: make(chan struct{})}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /version", func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, `{"version": "1.0"}`) })
	mux.HandleFunc("GET /tags", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"models": []}`)
	})
	mux.HandleFunc("POST /echo", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTeapot) // what a program answers is the extension's to read, whatever its status
		_, _ = io.Copy(w, r.Body)
	})
	mux.HandleFunc("POST /chat", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, "event: delta\nid: 7\ndata: one\n\ndata: two\n\n")
	})
	mux.HandleFunc("GET /sound", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "audio/wav")
		_, _ = w.Write([]byte{0, 1, 0xff})
	})
	mux.HandleFunc("GET /hold", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/x-ndjson")
		_, _ = io.WriteString(w, "{}\n")
		_ = http.NewResponseController(w).Flush()
		<-r.Context().Done()
		close(l.left)
	})
	mux.HandleFunc("POST /pull", func(http.ResponseWriter, *http.Request) { l.pulls.Add(1) })
	l.program = httptest.NewServer(mux)
	t.Cleanup(func() {
		l.program.CloseClientConnections()
		l.program.Close()
	})
	address, _ := url.Parse(l.program.URL)
	l.port, _ = strconv.Atoi(address.Port())

	prefsPath := filepath.Join(t.TempDir(), "prefs.json")
	folder := filepath.Join(extensions.Dir(prefsPath), "talks")
	if err := os.MkdirAll(folder, 0o755); err != nil {
		t.Fatal(err)
	}
	for name, text := range map[string]string{extensions.ManifestName: fmt.Sprintf(talksManifest, l.port), "index.html": "<!doctype html><title>talks</title>"} {
		if err := os.WriteFile(filepath.Join(folder, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	manager, _ := extensions.Open(extensions.Options{Dir: extensions.Dir(prefsPath), Consent: extensions.ConsentPath(prefsPath)})
	e, _ := manager.Find("user:talks", "")
	if _, err := manager.Allow("user:talks", "", e.Digest); err != nil {
		t.Fatal(err)
	}
	l.fixture = newFixture(t, nil, func(o *Options) { o.Extensions = manager; o.Locked = l.locked.Load })
	return l
}

type localAnswer struct {
	Programs []extensions.LocalState `json:"programs"`
	ReadOnly bool                    `json:"read_only"`
}

func (l *localFixture) change(t *testing.T, change map[string]any, status int) localAnswer {
	t.Helper()
	body, _ := json.Marshal(change)
	response := l.do(t, "POST", "/app/extensions/local", map[string]string{TokenHeader: token, "Content-Type": "application/json"}, string(body))
	data, _ := io.ReadAll(response.Body)
	var answer localAnswer
	if response.StatusCode != status || status == http.StatusOK && json.Unmarshal(data, &answer) != nil {
		t.Fatalf("%v: %d %s", change, response.StatusCode, data)
	}
	return answer
}

func (l *localFixture) open(t *testing.T) (*websocket.Conn, context.Context) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	t.Cleanup(cancel)
	self := "http://127.0.0.1:" + strconv.Itoa(l.fixture.port)
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(self, "http")+"/app/extensions/local/call",
		&websocket.DialOptions{HTTPHeader: http.Header{"Cookie": {l.cookie()}, "Origin": {self}}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.CloseNow() })
	conn.SetReadLimit(1 << 20)
	return conn, ctx
}

// call makes one call as the page does, and reads all that comes back until the app closes.
func (l *localFixture) call(t *testing.T, ask map[string]any, body []byte) (said []localMessage, got []byte) {
	t.Helper()
	conn, ctx := l.open(t)
	sent := map[string]any{"key": "user:talks", "program": "writer", "body": len(body)}
	for name, value := range ask {
		sent[name] = value
	}
	data, _ := json.Marshal(sent)
	if err := conn.Write(ctx, websocket.MessageText, data); err != nil {
		t.Fatal(err)
	}
	for rest := body; len(rest) > 0; {
		n := min(len(rest), localPiece)
		if err := conn.Write(ctx, websocket.MessageBinary, rest[:n]); err != nil {
			t.Fatal(err)
		}
		rest = rest[n:]
	}
	for {
		kind, data, err := conn.Read(ctx)
		if err != nil {
			if websocket.CloseStatus(err) != websocket.StatusNormalClosure {
				t.Fatalf("%v ended with %v after %+v", ask, err, said)
			}
			return said, got
		}
		if kind == websocket.MessageBinary {
			got = append(got, data...)
			continue
		}
		var message localMessage
		if err := json.Unmarshal(data, &message); err != nil {
			t.Fatalf("%s: %v", data, err)
		}
		said = append(said, message)
	}
}

func types(said []localMessage) string {
	all := make([]string, len(said))
	for i, one := range said {
		all[i] = one.Type
	}
	return strings.Join(all, " ")
}

func TestThePageMakesCallsToALocalProgram(t *testing.T) {
	l := newLocalFixture(t)
	said, got := l.call(t, map[string]any{"method": "GET", "path": "/tags"}, nil)
	if types(said) != "answer end" || said[0].Status != 200 || said[0].Headers["content-type"] != "application/json" || string(got) != `{"models": []}` {
		t.Fatalf("a fetch: %+v %s", said, got)
	}
	// A body and an answer larger than one message go whole, in pieces.
	large := bytes.Repeat([]byte("0123456789abcdef"), (3*localPiece/2)/16)
	said, got = l.call(t, map[string]any{"method": "POST", "path": "/echo"}, large)
	if types(said) != "answer end" || said[0].Status != http.StatusTeapot || !bytes.Equal(got, large) {
		t.Fatalf("a large body: %+v, %d bytes back of %d", said, len(got), len(large))
	}
	said, _ = l.call(t, map[string]any{"method": "POST", "path": "/chat", "stream": true}, []byte("{}"))
	if types(said) != "answer part part end" || said[1].Text != "one" || said[1].Event != "delta" || said[1].ID != "7" || said[2].Text != "two" {
		t.Fatalf("a stream of events: %+v", said)
	}
	said, got = l.call(t, map[string]any{"method": "GET", "path": "/sound", "stream": true}, nil)
	if types(said) != "answer end" || !bytes.Equal(got, []byte{0, 1, 0xff}) {
		t.Fatalf("a stream of bytes: %+v %v", said, got)
	}
	// One that changes something is the user's to confirm: nothing was sent before.
	pull := map[string]any{"method": "POST", "path": "/pull"}
	if said, _ = l.call(t, pull, []byte("{}")); types(said) != "page" || l.pulls.Load() != 0 {
		t.Fatalf("an unconfirmed change: %+v, %d arrived", said, l.pulls.Load())
	}
	pull["confirmed"] = true
	if said, _ = l.call(t, pull, []byte("{}")); types(said) != "answer end" || l.pulls.Load() != 1 {
		t.Fatalf("a confirmed change: %+v, %d arrived", said, l.pulls.Load())
	}
	// The app being read only is the server's to say, not the page's.
	l.locked.Store(true)
	pull["ReadOnly"], pull["read_only"] = false, false
	if said, _ = l.call(t, pull, []byte("{}")); types(said) != "error" || said[0].Error.Kind != extensions.KindUnavailable || l.pulls.Load() != 1 {
		t.Fatalf("a change while read only: %+v, %d arrived", said, l.pulls.Load())
	}
}

func TestACallToALocalProgramThatIsNotOne(t *testing.T) {
	l := newLocalFixture(t)
	for _, c := range []struct {
		ask  map[string]any
		kind string
	}{
		{map[string]any{"method": "GET", "path": "/version"}, extensions.KindPermission},
		{map[string]any{"method": "GET", "path": "/chat", "program": "other"}, extensions.KindInvalid},
		{map[string]any{"method": "GET", "path": "/tags", "key": ""}, extensions.KindInvalid},
		{map[string]any{"method": "GET", "path": "/tags", "body": -1}, extensions.KindInvalid},
		{map[string]any{"method": "POST", "path": "/echo", "body": extensions.MaxLocalSend + 1}, extensions.KindTooLarge},
	} {
		if said, _ := l.call(t, c.ask, nil); types(said) != "error" || said[0].Error.Kind != c.kind {
			t.Errorf("%v: %+v, want %s", c.ask, said, c.kind)
		}
	}
	// A body that is not the one announced, and a first message that is no call.
	conn, ctx := l.open(t)
	_ = conn.Write(ctx, websocket.MessageText, []byte(`{"key": "user:talks", "program": "writer", "method": "POST", "path": "/echo", "body": 2}`))
	_ = conn.Write(ctx, websocket.MessageBinary, []byte("three"))
	if _, data, err := conn.Read(ctx); err != nil || !strings.Contains(string(data), "did not arrive whole") {
		t.Fatalf("a body that is too long: %s %v", data, err)
	}
	conn, ctx = l.open(t)
	_ = conn.Write(ctx, websocket.MessageBinary, []byte("{}"))
	if _, data, err := conn.Read(ctx); err != nil || !strings.Contains(string(data), `"invalid"`) {
		t.Fatalf("no call at all: %s %v", data, err)
	}
	// The server's own guards are before all of it: the token, and the page's own address.
	self := "http://127.0.0.1:" + strconv.Itoa(l.fixture.port)
	for _, headers := range []http.Header{{"Origin": {self}}, {"Origin": {"https://evil.example"}, "Cookie": {l.cookie()}}, {"Origin": {"null"}, "Cookie": {l.cookie()}}} {
		if conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(self, "http")+"/app/extensions/local/call", &websocket.DialOptions{HTTPHeader: headers}); err == nil {
			conn.CloseNow()
			t.Errorf("a call opened with %v", headers)
		}
	}
}

func TestTheProgramHearsWhenThePageEndsACall(t *testing.T) {
	l := newLocalFixture(t)
	conn, ctx := l.open(t)
	_ = conn.Write(ctx, websocket.MessageText, []byte(`{"key": "user:talks", "program": "writer", "method": "GET", "path": "/hold", "stream": true}`))
	for _, want := range []string{`"answer"`, `"part"`} {
		if _, data, err := conn.Read(ctx); err != nil || !strings.Contains(string(data), want) {
			t.Fatalf("%s %v, want %s", data, err, want)
		}
	}
	_ = conn.CloseNow()
	select {
	case <-l.left:
	case <-ctx.Done():
		t.Fatal("the program still writes")
	}
}

func TestTheLocalProgramsRoute(t *testing.T) {
	l := newLocalFixture(t)
	first := l.change(t, map[string]any{"key": "user:talks", "do": "look"}, http.StatusOK)
	if len(first.Programs) != 1 || first.Programs[0].State != extensions.LocalRunning || first.Programs[0].Port != l.port || first.Programs[0].Said != "1.0" || first.ReadOnly {
		t.Fatalf("a look: %+v", first)
	}
	if off := l.change(t, map[string]any{"key": "user:talks", "program": "writer", "do": "off"}, http.StatusOK); off.Programs[0].State != extensions.LocalOff {
		t.Fatalf("turned off: %+v", off)
	}
	if said, _ := l.call(t, map[string]any{"method": "GET", "path": "/tags"}, nil); types(said) != "error" || said[0].Error.Kind != extensions.KindUnavailable {
		t.Fatalf("a call while it is off: %+v", said)
	}
	l.change(t, map[string]any{"key": "user:talks", "program": "writer", "do": "on"}, http.StatusOK)
	if moved := l.change(t, map[string]any{"key": "user:talks", "program": "writer", "do": "port", "port": 8188}, http.StatusOK); moved.Programs[0].Port != 8188 || moved.Programs[0].Declared != l.port {
		t.Fatalf("another port: %+v", moved)
	}
	l.change(t, map[string]any{"key": "user:talks", "program": "writer", "do": "port", "port": 80}, http.StatusBadRequest)
	l.change(t, map[string]any{"key": "user:talks", "program": "none", "do": "off"}, http.StatusNotFound)
	l.change(t, map[string]any{"key": "user:talks", "program": "writer", "do": "start"}, http.StatusBadRequest)
	l.locked.Store(true)
	l.change(t, map[string]any{"key": "user:talks", "program": "writer", "do": "off"}, http.StatusForbidden)
	if looked := l.change(t, map[string]any{"key": "user:talks", "do": "look"}, http.StatusOK); !looked.ReadOnly {
		t.Fatalf("a look while read only: %+v", looked)
	}
	response := l.do(t, "GET", "/app/extensions/local", map[string]string{TokenHeader: token}, "")
	var list localAnswer
	if err := json.NewDecoder(response.Body).Decode(&list); err != nil || response.StatusCode != http.StatusOK || len(list.Programs) != 1 {
		t.Fatalf("the list: %d %+v %v", response.StatusCode, list, err)
	}
}
