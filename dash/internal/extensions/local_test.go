package extensions

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"
)

// program is a stand-in for a program of the user's computer, in the manner of Ollama: what it was asked is
// kept, and nothing of it is a model.
type program struct {
	*httptest.Server
	port int

	mu     sync.Mutex
	asked  []string // "GET /api/version", in order
	sent   []http.Header
	bodies []string
	key    string // what it wants in Authorization; "" for nothing
	is     string // the name its probe answers; "" for version
	hold   chan struct{}
}

func (p *program) Asked() []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return slices.Clone(p.asked)
}

// calls is what it was asked besides the probe.
func (p *program) calls() []string {
	return slices.DeleteFunc(p.Asked(), func(one string) bool { return one == "GET /api/version" })
}

func (p *program) set(change func()) {
	p.mu.Lock()
	defer p.mu.Unlock()
	change()
}

func newProgram(t *testing.T) *program {
	t.Helper()
	p := &program{hold: make(chan struct{})}
	p.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		p.mu.Lock()
		p.asked = append(p.asked, r.Method+" "+r.URL.RequestURI())
		p.sent = append(p.sent, r.Header.Clone())
		p.bodies = append(p.bodies, string(body))
		key, is := p.key, p.is
		p.mu.Unlock()
		if key != "" && r.Header.Get("Authorization") != "Bearer "+key {
			http.Error(w, `{"error": "a key is needed"}`, http.StatusUnauthorized)
			return
		}
		flush := func(text string) {
			_, _ = io.WriteString(w, text)
			_ = http.NewResponseController(w).Flush()
		}
		switch r.URL.Path {
		case "/api/version":
			if is != "" {
				fmt.Fprintf(w, `{%q: "1"}`, is)
				return
			}
			_, _ = io.WriteString(w, `{"version": "0.33.3"}`)
		case "/api/tags":
			w.Header().Set("Set-Cookie", "session=1")
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{"models": []string{"small"}, "key": r.Header.Get("Authorization")})
		case "/api/chat":
			w.Header().Set("Content-Type", "application/x-ndjson")
			flush("{\"n\": 1}\n{\"n\"")
			flush(": 2}\r\n\n")
			flush(`{"n": 3, "done": true}`)
		case "/api/events":
			w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
			flush(": still here\n\nevent: message.delta\nid: 7\ndata: {\"a\":\ndata: 1}\n\n")
			flush("data:[DONE]\n\n")
		case "/api/sound":
			w.Header().Set("Content-Type", "audio/wav")
			_, _ = w.Write([]byte{0, 1, 0xff})
		case "/api/hold":
			w.Header().Set("Content-Type", "application/x-ndjson")
			flush("{\"n\": 1}\n")
			select {
			case <-p.hold:
			case <-r.Context().Done():
			}
		case "/api/broken":
			w.Header().Set("Content-Length", "100")
			flush("half")
			panic(http.ErrAbortHandler)
		case "/api/away":
			http.Redirect(w, r, "/api/tags", http.StatusFound)
		case "/api/large":
			_, _ = w.Write(make([]byte, MaxLocalAnswer+1))
		default:
			w.WriteHeader(http.StatusAccepted)
			fmt.Fprintf(w, "%s %s", r.Method, body)
		}
	}))
	t.Cleanup(p.Close)
	t.Cleanup(func() { p.CloseClientConnections() })
	address, _ := url.Parse(p.URL)
	p.port, _ = strconv.Atoi(address.Port())
	return p
}

const talks = `{"forge_dash_extension": 1, "id": "talks", "name": "Talks",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {},
  "secrets": {"key": {"title": "Its key", "header": "Authorization", "prefix": "Bearer ", "local": "ollama"}},
  "local": [{"id": "ollama", "title": "Ollama", "port": %d, "optional": true, "probe": {"path": "/api/version", "has": "version"}, "calls": [
    {"method": "GET", "path": "/api/tags"},
    {"method": "POST", "path": "/api/chat", "stream": true},
    {"method": "GET", "path": "/api/events", "stream": true},
    {"method": "GET", "path": "/api/sound", "stream": true},
    {"method": "GET", "path": "/api/hold", "stream": true},
    {"method": "GET", "path": "/api/away"},
    {"method": "GET", "path": "/api/broken"},
    {"method": "GET", "path": "/api/large"},
    {"method": "GET", "path": "/files/*"},
    {"method": "POST", "path": "/api/pull", "title": "Fetch a model", "stream": true, "changes": true},
    {"method": "DELETE", "path": "/files/*", "changes": true}]}]}`

func localLab(t *testing.T) (*lab, Extension, *program) {
	t.Helper()
	p := newProgram(t)
	l := newLab(t, nil)
	e := l.on("talks", fmt.Sprintf(talks, p.port), "index.html")
	return l, e, p
}

func ask(e Extension, method, path string) LocalAsk {
	return LocalAsk{Key: e.Key, Program: "ollama", Method: method, Path: path}
}

func (l *lab) stream(a LocalAsk) (parts []LocalPart, reply LocalReply, page bool, err *CallError) {
	page, err = l.m.StreamLocal(context.Background(), a, func(r LocalReply) error { reply = r; return nil }, func(p LocalPart) error {
		parts = append(parts, p)
		return nil
	})
	return parts, reply, page, err
}

func refusedAs(t *testing.T, err *CallError, kind, words string) {
	t.Helper()
	if err == nil || err.Kind != kind || !strings.Contains(err.Message, words) {
		t.Fatalf("got %+v, want %s with %q", err, kind, words)
	}
}

func TestACallToALocalProgram(t *testing.T) {
	l, e, p := localLab(t)
	a := ask(e, "get", "/api/tags")
	a.Query, a.Headers = "all=1&name=a%20b", map[string]string{"X-Thing": "1"}
	reply, page, err := l.m.FetchLocal(context.Background(), a)
	if err != nil || page || reply.Status != http.StatusOK || !strings.Contains(string(reply.Body), "small") {
		t.Fatalf("%+v %v %v %s", reply, page, err, reply.Body)
	}
	if reply.Headers["content-type"] != "application/json" || reply.Headers["set-cookie"] != "" {
		t.Errorf("its headers: %v", reply.Headers)
	}
	// It asked who it is first, and then for no more than what the page said.
	if got := p.Asked(); !slices.Equal(got, []string{"GET /api/version", "GET /api/tags?all=1&name=a%20b"}) {
		t.Errorf("it was asked %v", got)
	}
	headers := p.sent[1]
	if headers.Get("X-Thing") != "1" || headers.Get("User-Agent") != "forge-dash extension talks" {
		t.Errorf("sent %v", headers)
	}
	for _, name := range []string{"Origin", "Referer", "Cookie", "Authorization"} {
		if headers.Get(name) != "" {
			t.Errorf("it was sent %s: %s", name, headers.Get(name))
		}
	}
	// A path under a declared one, with its * in the manifest.
	if reply, _, err := l.m.FetchLocal(context.Background(), ask(e, "GET", "/files/a/b.png")); err != nil || reply.Status != http.StatusAccepted {
		t.Errorf("%+v %v", reply, err)
	}
	states := l.m.LocalPrograms()
	if len(states) != 1 || states[0].State != LocalRunning || states[0].Said != "0.33.3" || states[0].Port != p.port || !states[0].Optional {
		t.Fatalf("%+v", states)
	}
	calls := states[0].Calls
	if len(calls) != 2 || calls[1].Path != "/api/tags" || calls[1].Method != "GET" || calls[1].Status != 200 || calls[1].Got == 0 || calls[1].Running || calls[0].Path != "/files/a/b.png" {
		t.Errorf("the last calls: %+v", calls)
	}
}

func TestACallThatTheManifestDoesNotList(t *testing.T) {
	l, e, p := localLab(t)
	for _, one := range []struct{ method, path, kind, words string }{
		{"GET", "/api/delete", KindPermission, "GET /api/delete is not one of the calls to Ollama"},
		{"POST", "/api/tags", KindPermission, "is not one of the calls"},
		{"GET", "/files/", KindPermission, "is not one of the calls"},
		{"GET", "/api/tags/", KindPermission, "is not one of the calls"},
		{"GET", "/files/../api/delete", KindInvalid, "no . and no .."},
		{"GET", "/files/%2e%2e/api/delete", KindInvalid, "as they are"},
		{"GET", "/files//a", KindInvalid, "empty part"},
		{"GET", "/api/tags?a=1", KindInvalid, "goes in query"},
		{"GET", "api/tags", KindInvalid, "starts with /"},
		{"GET", "http://127.0.0.1:1/api/tags", KindInvalid, "starts with /"},
	} {
		_, page, err := l.m.FetchLocal(context.Background(), ask(e, one.method, one.path))
		if page || err == nil || err.Kind != one.kind || !strings.Contains(err.Message, one.words) {
			t.Errorf("%s %s: %v %+v", one.method, one.path, page, err)
		}
	}
	other := ask(e, "GET", "/api/tags")
	other.Program = "comfyui"
	_, _, err := l.m.FetchLocal(context.Background(), other)
	refusedAs(t, err, KindInvalid, `no program "comfyui"`)
	_, _, _, err = l.stream(ask(e, "GET", "/api/tags"))
	refusedAs(t, err, KindInvalid, "not marked as a stream")
	with := ask(e, "GET", "/api/tags")
	with.Body = []byte("x")
	_, _, err = l.m.FetchLocal(context.Background(), with)
	refusedAs(t, err, KindInvalid, "a GET has no body")
	with = ask(e, "POST", "/api/chat")
	with.Body = make([]byte, MaxLocalSend+1)
	_, _, err = l.m.FetchLocal(context.Background(), with)
	refusedAs(t, err, KindTooLarge, "16 MB")
	for name, kind := range map[string]string{"Origin": KindPermission, "Host": KindPermission, "Cookie": KindPermission, "X-HTTP-Method-Override": KindPermission, "X-Original-URL": KindPermission, "X-Forwarded-Proto": KindPermission, "authorization": KindInvalid, "Bad name": KindInvalid} {
		with := ask(e, "GET", "/api/tags")
		with.Headers = map[string]string{name: "x"}
		if _, _, err := l.m.FetchLocal(context.Background(), with); err == nil || err.Kind != kind {
			t.Errorf("header %s: %+v", name, err)
		}
	}
	if got := p.Asked(); len(got) != 0 {
		t.Errorf("a refused call reached the program: %v", got)
	}
	// The refusals show among the extension's problems, with what to change.
	if problems := l.one(e.Key, "").Runtime; len(problems) == 0 || problems[0].File != ManifestName {
		t.Errorf("its problems: %+v", problems)
	}
	if _, _, err := l.m.FetchLocal(context.Background(), LocalAsk{Key: "user:none", Program: "ollama", Method: "GET", Path: "/api/tags"}); err == nil || err.Kind != KindUnavailable {
		t.Errorf("an extension that is not on: %+v", err)
	}
}

func TestACallThatChangesSomethingIsAskedForFirst(t *testing.T) {
	l, e, p := localLab(t)
	pull := ask(e, "POST", "/api/pull")
	if _, _, page, err := l.stream(pull); !page || err != nil {
		t.Fatalf("page %v, %+v", page, err)
	}
	drop := ask(e, "DELETE", "/files/a")
	if _, page, err := l.m.FetchLocal(context.Background(), drop); !page || err != nil {
		t.Fatalf("page %v, %+v", page, err)
	}
	if got := p.Asked(); len(got) != 0 {
		t.Fatalf("it went before the user said yes: %v", got)
	}
	pull.Confirmed, pull.Body = true, []byte(`{"model": "small"}`)
	parts, reply, page, err := l.stream(pull)
	if err != nil || page || reply.Status != http.StatusAccepted || len(parts) != 1 || parts[0].Text != `POST {"model": "small"}` {
		t.Fatalf("%+v %+v %v %+v", parts, reply, page, err)
	}
	pull.ReadOnly = true
	_, _, _, err = l.stream(pull)
	refusedAs(t, err, KindUnavailable, "read-only")
	// What changes nothing goes on in read-only mode.
	read := ask(e, "GET", "/api/tags")
	read.ReadOnly = true
	if _, _, err := l.m.FetchLocal(context.Background(), read); err != nil {
		t.Error(err)
	}
}

func TestALocalProgramsAnswerComesInParts(t *testing.T) {
	l, e, _ := localLab(t)
	parts, reply, _, err := l.stream(ask(e, "POST", "/api/chat"))
	if err != nil || reply.Status != 200 || len(parts) != 3 || parts[1].Text != `{"n": 2}` || parts[2].Text != `{"n": 3, "done": true}` {
		t.Errorf("lines: %+v %+v %v", parts, reply, err)
	}
	parts, _, _, err = l.stream(ask(e, "GET", "/api/events"))
	if err != nil || len(parts) != 2 || parts[0].Event != "message.delta" || parts[0].ID != "7" || parts[0].Text != "{\"a\":\n1}" || parts[1].Text != "[DONE]" || parts[1].Event != "" {
		t.Errorf("events: %+v %v", parts, err)
	}
	parts, reply, _, err = l.stream(ask(e, "GET", "/api/sound"))
	if err != nil || reply.Headers["content-type"] != "audio/wav" || len(parts) != 1 || !slices.Equal(parts[0].Bytes, []byte{0, 1, 0xff}) {
		t.Errorf("bytes: %+v %v", parts, err)
	}
	// The page went away: the call ends, and with it the program's work.
	seen := 0
	_, err = l.m.StreamLocal(context.Background(), ask(e, "GET", "/api/hold"), func(LocalReply) error { return nil }, func(LocalPart) error {
		seen++
		return errors.New("gone")
	})
	if err == nil || seen != 1 {
		t.Errorf("%d parts, %v", seen, err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	_, err = l.m.StreamLocal(ctx, ask(e, "GET", "/api/hold"), func(LocalReply) error { return nil }, func(LocalPart) error { cancel(); return nil })
	refusedAs(t, err, KindCancelled, "cancelled")
	if last := l.m.LocalPrograms()[0].Calls[0]; last.Path != "/api/hold" || !last.Stopped || last.Problem != "" || last.Running {
		t.Errorf("a call that its page ended is told as %+v", last)
	}
}

func TestALocalProgramThatIsNotThere(t *testing.T) {
	l, e, p := localLab(t)
	// Another program listens on that port: it is asked who it is, and hears nothing more.
	p.set(func() { p.is = "jupyter" })
	chat := ask(e, "POST", "/api/chat")
	chat.Body = []byte("a private word")
	_, _, err := l.m.FetchLocal(context.Background(), chat)
	refusedAs(t, err, KindUnavailable, "is not Ollama")
	if got := p.calls(); len(got) != 0 {
		t.Fatalf("a call went to a program that is not it: %v", got)
	}
	p.set(func() { p.is = "" })
	l.m.local.forget(e.Key, "ollama")
	if _, _, err := l.m.FetchLocal(context.Background(), chat); err != nil {
		t.Fatal(err)
	}
	// It ends: the next call finds nothing there, says so, and the one after it asks anew.
	p.CloseClientConnections()
	p.Close()
	_, _, err = l.m.FetchLocal(context.Background(), chat)
	refusedAs(t, err, KindUnavailable, "Ollama")
	_, _, err = l.m.FetchLocal(context.Background(), chat)
	refusedAs(t, err, KindUnavailable, "Ollama is not running: nothing answers on port "+strconv.Itoa(p.port))
	if state := l.m.LocalPrograms()[0]; state.State != LocalMissing || !strings.Contains(state.Problem, "nothing answers") {
		t.Errorf("%+v", state)
	}
}

func TestWhatALocalProgramMayNotDo(t *testing.T) {
	l, e, p := localLab(t)
	_, _, err := l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/away"))
	refusedAs(t, err, KindPermission, "the app follows none")
	if slices.Contains(p.Asked(), "GET /api/tags") {
		t.Error("the app followed it")
	}
	_, _, err = l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/large"))
	refusedAs(t, err, KindTooLarge, "64 MB")
	_, _, err = l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/broken"))
	refusedAs(t, err, KindUnavailable, "broke off")
	if calls := l.m.LocalPrograms()[0].Calls; calls[0].Problem == "" || calls[0].Got != 4 || calls[0].Status != 200 {
		t.Errorf("%+v", calls[0])
	}
}

func TestTheAppsOwnPortsStayClosed(t *testing.T) {
	l, e, p := localLab(t)
	own := []int{0}
	l.m.opts.OwnPorts = func() []int { return own }
	if _, _, err := l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/tags")); err != nil {
		t.Fatal(err)
	}
	before := len(p.Asked())
	own = []int{p.port, 41234}
	_, _, err := l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/tags"))
	refusedAs(t, err, KindPermission, "is the app's own")
	if err := l.m.LookLocal(context.Background(), e.Key); err != nil {
		t.Fatal(err)
	}
	if len(p.Asked()) != before {
		t.Error("the app's own port was asked")
	}
	if state := l.m.LocalPrograms()[0]; state.State != LocalRunning && !strings.Contains(state.Problem, "the app's own") {
		t.Errorf("%+v", state)
	}
	for _, port := range []int{80, 9229, 2375, 5432, 6379, 8765, 8766, 41234, 70000} {
		port := port
		if err := l.m.SetLocal(e.Key, "ollama", LocalChange{Port: &port}); !errors.Is(err, ErrLocalPort) {
			t.Errorf("port %d was kept: %v", port, err)
		}
	}
	// Nor does the connection itself go anywhere but to this computer.
	for _, address := range []string{"192.0.2.1:80", "localhost:11434", "127.0.0.2:11434", "127.0.0.1:9229", "[::1]:22"} {
		if resp, err := l.m.local.client.Get("http://" + address + "/"); err == nil {
			resp.Body.Close()
			t.Errorf("the app connected to %s", address)
		} else if refused := refusal(""); !errors.As(err, &refused) {
			t.Errorf("%s: %v", address, err)
		}
	}
}

func TestTheUsersChoicesForALocalProgram(t *testing.T) {
	l, e, p := localLab(t)
	yes, no := true, false
	if err := l.m.SetLocal(e.Key, "ollama", LocalChange{Off: &yes}); err != nil {
		t.Fatal(err)
	}
	_, _, err := l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/tags"))
	refusedAs(t, err, KindUnavailable, "switched Ollama off")
	if state := l.m.LocalPrograms()[0]; state.State != LocalOff || len(p.Asked()) != 0 {
		t.Errorf("%+v, asked %v", state, p.Asked())
	}
	other := newProgram(t)
	if err := l.m.SetLocal(e.Key, "ollama", LocalChange{Off: &no, Port: &other.port}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/tags")); err != nil {
		t.Fatal(err)
	}
	if len(other.calls()) != 1 || len(p.Asked()) != 0 {
		t.Errorf("asked %v and %v", other.Asked(), p.Asked())
	}
	// The choice is the user's, kept where no extension writes: it is there again after a restart.
	again, _ := Open(l.m.opts)
	again.List("")
	if state := again.LocalPrograms()[0]; state.Port != other.port || state.Declared != p.port {
		t.Errorf("%+v", state)
	}
	// Switching it off ends the calls under way.
	done := make(chan *CallError, 1)
	began := make(chan struct{})
	go func() {
		_, err := l.m.StreamLocal(context.Background(), ask(e, "GET", "/api/hold"), func(LocalReply) error { close(began); return nil }, func(LocalPart) error { return nil })
		done <- err
	}()
	<-began
	if state := l.m.LocalPrograms()[0]; !state.Calls[0].Running {
		t.Errorf("%+v", state.Calls[0])
	}
	if err := l.m.SetLocal(e.Key, "ollama", LocalChange{Off: &yes}); err != nil {
		t.Fatal(err)
	}
	refusedAs(t, <-done, KindUnavailable, "the user changed")
	zero := 0
	if err := l.m.SetLocal(e.Key, "ollama", LocalChange{Port: &zero, Off: &no}); err != nil {
		t.Fatal(err)
	}
	if record := l.m.consent[e.Key]; len(record.Local) != 0 {
		t.Errorf("nothing is chosen, and kept is %+v", record.Local)
	}
	if err := l.m.SetLocal(e.Key, "comfyui", LocalChange{Off: &no}); !errors.Is(err, ErrNoLocal) {
		t.Errorf("a program that it does not name: %v", err)
	}
}

func TestALocalProgramThatWantsAKey(t *testing.T) {
	l, e, p := localLab(t)
	p.set(func() { p.key = "s3cret-word" })
	_, _, err := l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/tags"))
	refusedAs(t, err, KindUnavailable, "wants a key")
	if state := l.m.LocalPrograms()[0]; state.State != LocalLocked {
		t.Errorf("%+v", state)
	}
	if _, err := l.m.SetSecret(e.Key, "", "key", "not it"); err != nil {
		t.Fatal(err)
	}
	_, _, err = l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/tags"))
	refusedAs(t, err, KindUnavailable, "does not take the key")
	if _, err := l.m.SetSecret(e.Key, "", "key", "s3cret-word"); err != nil {
		t.Fatal(err)
	}
	// A new key counts at once: nobody waits for the last answer to grow old.
	reply, _, err := l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/tags"))
	if err != nil || strings.Contains(string(reply.Body), "s3cret") || !strings.Contains(string(reply.Body), "Bearer [secret]") {
		t.Fatalf("%s %v", reply.Body, err)
	}
	// A program that wants no key is not told the user's as it is asked who it is.
	p.set(func() { p.key, p.sent = "", nil })
	l.m.local.forget(e.Key, "ollama")
	if _, _, err := l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/tags")); err != nil {
		t.Fatal(err)
	}
	if p.sent[0].Get("Authorization") != "" || p.sent[1].Get("Authorization") == "" {
		t.Errorf("sent %v", p.sent)
	}
	// net.fetch does not send it anywhere.
	if _, err := l.m.PrepareFetch(Extension{Manifest: &Manifest{Permissions: Permissions{Hosts: []string{"api.example.com"}}, Secrets: e.Manifest.Secrets}},
		json.RawMessage(`{"url": "https://api.example.com/", "secret": "key"}`)); err == nil || !strings.Contains(err.Message, "local program ollama") {
		t.Errorf("%+v", err)
	}
}

func TestFourCallsToLocalProgramsAtOnce(t *testing.T) {
	l, e, p := localLab(t)
	l.m.local.wait = 30 * time.Millisecond
	var under sync.WaitGroup
	began := make(chan struct{}, MaxLocalCalls)
	for range MaxLocalCalls {
		under.Go(func() {
			_, _ = l.m.StreamLocal(context.Background(), ask(e, "GET", "/api/hold"), func(LocalReply) error { began <- struct{}{}; return nil }, func(LocalPart) error { return nil })
		})
	}
	for range MaxLocalCalls {
		<-began
	}
	_, _, err := l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/tags"))
	refusedAs(t, err, KindBusy, "wait for one to end")
	l.m.local.wait = 10 * time.Second
	time.AfterFunc(20*time.Millisecond, func() { close(p.hold) })
	if _, _, err := l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/tags")); err != nil {
		t.Errorf("a call that waited: %v", err)
	}
	under.Wait()
}

func TestALocalCallThatTakesTooLong(t *testing.T) {
	l, e, _ := localLab(t)
	l.m.local.call = 40 * time.Millisecond
	_, err := l.m.StreamLocal(context.Background(), ask(e, "GET", "/api/hold"), func(LocalReply) error { return nil }, func(LocalPart) error { return nil })
	refusedAs(t, err, KindTimeout, "nothing came from Ollama")
	_, _, err = l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/hold"))
	refusedAs(t, err, KindTimeout, "did not answer within")
}

func TestThePagesAreToldWhenALocalProgramStartsOrEnds(t *testing.T) {
	l, e, p := localLab(t)
	told := make(chan []LocalState, 16)
	l.m.opts.LocalChanged = func(states []LocalState) { told <- states }
	hears := func(want string) {
		t.Helper()
		if err := l.m.LookLocal(context.Background(), e.Key); err != nil {
			t.Fatal(err)
		}
		for {
			select {
			case states := <-told:
				if len(states) == 1 && states[0].State == want {
					return
				}
			case <-time.After(5 * time.Second):
				t.Fatalf("the pages were not told that it is %s", want)
			}
		}
	}
	hears(LocalRunning)
	p.CloseClientConnections()
	p.Close()
	l.m.local.forget(e.Key, "ollama")
	hears(LocalMissing)
	if err := l.m.LookLocal(context.Background(), "user:none"); !errors.Is(err, ErrNoLocal) {
		t.Errorf("an extension that is not on: %v", err)
	}
	// Its page asks the broker first, which knows what the manifest asks for.
	if answer, err := l.call(e.Key, "local.fetch", `{"program": "ollama"}`); err != nil || !answer.Page {
		t.Errorf("%+v %+v", answer, err)
	}
	l.on("plain", plain, "index.html")
	if _, err := l.call("user:plain", "local.status", `{"program": "ollama"}`); err == nil || err.Kind != KindPermission {
		t.Errorf("an extension that names no program: %+v", err)
	}
}

func TestWhichDeclaredCallARequestIs(t *testing.T) {
	l := Local{Calls: []LocalCall{
		{Method: "GET", Path: "/a/*", Title: "any"}, {Method: "GET", Path: "/a/b/*", Title: "deeper"}, {Method: "GET", Path: "/a/b/c", Title: "that one"},
		{Method: "POST", Path: "/*", Title: "all"}, {Method: "POST", Path: "/api/Delete", Title: "change", Changes: true},
	}}
	for _, one := range []struct {
		method, path, title string
		changes             bool
	}{
		{"GET", "/a/x", "any", false}, {"GET", "/a/b/x/y", "deeper", false}, {"GET", "/a/b/c", "that one", false}, {"GET", "/a", "", false}, {"HEAD", "/a/x", "", false},
		{"POST", "/api/chat", "all", false}, {"POST", "/api/Delete", "change", true}, {"POST", "/api/delete", "all", true}, {"POST", "/api/Delete/", "all", true},
	} {
		call, ok := l.Call(one.method, one.path)
		if ok != (one.title != "") || call.Title != one.title || ok && call.Changes != one.changes {
			t.Errorf("%s %s is %+v (%v)", one.method, one.path, call, ok)
		}
	}
}

// checked is what the check finds in a manifest with one page.
func checked(manifest string) []Problem {
	_, problems := Check(fstest.MapFS{ManifestName: {Data: []byte(manifest)}, "index.html": {Data: []byte("<!doctype html>")}}, "")
	return problems
}

func TestTheManifestsLocalPrograms(t *testing.T) {
	good := fmt.Sprintf(talks, 11434)
	if problems := checked(good); len(problems) != 0 {
		t.Fatalf("%+v", problems)
	}
	for name, one := range map[string]struct{ old, new, field, words string }{
		"a debugger's port":      {`"port": 11434`, `"port": 9229`, "/local/0/port", "Node.js's debugger"},
		"a low port":             {`"port": 11434`, `"port": 80`, "/local/0/port", "below 1024"},
		"a DELETE unmarked":      {`"method": "DELETE", "path": "/files/*", "changes": true`, `"method": "DELETE", "path": "/files/*"`, "/local/0/calls/10/changes", "a DELETE changes something"},
		"the same call twice":    {`"path": "/api/away"`, `"path": "/api/tags"`, "/local/0/calls/5", "GET /api/tags is declared twice"},
		"a path with a step up":  {`"path": "/api/away"`, `"path": "/api/../away"`, "/local/0/calls/5/path", "no . and no .."},
		"a star in the middle":   {`"path": "/api/away"`, `"path": "/api/*/away"`, "/local/0/calls/5/path", `no "*"`},
		"a probe with a query":   {`"path": "/api/version"`, `"path": "/api/version?a=1"`, "/local/0/probe/path", "does not match"},
		"a secret for another":   {`"local": "ollama"}}`, `"local": "comfyui"}}`, "/secrets/key/local", `no program "comfyui"`},
		"a secret for two sorts": {`"local": "ollama"}}`, `"local": "ollama", "hosts": ["api.example.com"]}}`, "/secrets/key/local", "not to both"},
		"no page to call it":     {`"panels": [{"id": "main", "title": "Main", "page": "index.html"}],`, `"actions": {},`, "/local/0", "no page of this extension"},
	} {
		text := strings.Replace(good, one.old, one.new, 1)
		if text == good {
			t.Fatalf("%s: the manifest has no %s", name, one.old)
		}
		problems := checked(text)
		if !slices.ContainsFunc(problems, func(p Problem) bool { return p.Field == one.field && strings.Contains(p.Problem, one.words) }) {
			t.Errorf("%s: %+v", name, problems)
		}
	}
	nowhere := strings.Replace(good, `, "local": "ollama"}}`, `}}`, 1)
	if problems := checked(nowhere); !slices.ContainsFunc(problems, func(p Problem) bool { return p.Field == "/secrets/key/hosts" && p.Problem == "it goes nowhere" }) {
		t.Errorf("a secret that goes nowhere: %+v", problems)
	}
}

func TestNewLocalCallsAskAgain(t *testing.T) {
	l, e, p := localLab(t)
	if !strings.Contains(string(e.Asks), `"local":[{"id":"ollama"`) {
		t.Fatalf("the card's text has no program: %s", e.Asks)
	}
	writeExtension(t, filepath.Join(l.m.Folder(), "talks"), strings.Replace(fmt.Sprintf(talks, p.port), `"path": "/api/away"`, `"path": "/api/ps"`, 1))
	if now := l.one(e.Key, ""); now.State != StateChanged {
		t.Errorf("a new call, and the card is not shown again: %s", now.State)
	}
	_, _, err := l.m.FetchLocal(context.Background(), ask(e, "GET", "/api/tags"))
	refusedAs(t, err, KindUnavailable, "not on")
}

func TestTheCheckReadsThePagesLocalCalls(t *testing.T) {
	m, _ := Check(fstest.MapFS{ManifestName: {Data: []byte(fmt.Sprintf(talks, 11434))}, "index.html": {Data: []byte("<!doctype html>")}}, "")
	said := func(code string) string {
		var all []string
		for _, w := range Warnings(fstest.MapFS{"main.js": {Data: []byte(code + "\n")}}, m) {
			all = append(all, w.Problem)
		}
		return strings.Join(all, " | ")
	}
	uses := "const ollama = forge.local('ollama')\nforge.secrets.ask({ name: 'key' })"
	if got := said(uses); got != "" {
		t.Errorf("a page that uses all it asks for: %s", got)
	}
	if got := said(uses + "\nforge.local('comfyui').status()"); !strings.Contains(got, `there is no program "comfyui" in the manifest's local`) {
		t.Errorf("a program that is not in the manifest: %q", got)
	}
	if got := said("forge.store.get({ key: 'a' })"); !strings.Contains(got, "local") {
		t.Errorf("a program that no page talks to: %q", got)
	}
}
