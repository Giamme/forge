package server

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/coder/websocket"

	"github.com/Giamme/forge/dash/internal/browser"
	"github.com/Giamme/forge/dash/internal/dataserver"
	"github.com/Giamme/forge/dash/internal/prefs"
)

const token = "test-token-0123456789"

type fixture struct {
	server *Server
	http   *httptest.Server
	port   int
	hub    *Hub
	data   func() (int, bool)
}

func newFixture(t *testing.T, files fstest.MapFS, configure ...func(*Options)) *fixture {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	f := &fixture{port: listener.Addr().(*net.TCPAddr).Port, hub: NewHub()}
	f.hub.Hello = func() any { return map[string]string{"app": "forge-dash"} }
	f.data = func() (int, bool) { return 0, false }
	if files == nil {
		files = fstest.MapFS{
			"index.html":        {Data: []byte("<!doctype html><title>app</title>")},
			"assets/app-abc.js": {Data: []byte("console.log(1)")},
			"fonts/d-din.woff2": {Data: []byte("font")},
		}
	}
	settings, _ := prefs.Open(filepath.Join(t.TempDir(), "prefs.json"))
	opts := Options{
		Token: token, Port: f.port, Static: files, Hub: f.hub, Prefs: settings,
		Health: func() any { return map[string]string{"app": "forge-dash"} },
		Status: func() any { return map[string]string{"state": "ok"} },
		Data:   func() (int, bool) { return f.data() },
	}
	for _, change := range configure {
		change(&opts)
	}
	f.server = New(opts)
	f.http = httptest.NewUnstartedServer(f.server)
	f.http.Listener.Close()
	f.http.Listener = listener
	f.http.Start()
	t.Cleanup(func() {
		f.hub.Close()
		f.http.Close()
	})
	return f
}

func (f *fixture) url(path string) string {
	return "http://127.0.0.1:" + strconv.Itoa(f.port) + path
}

var noRedirect = &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func (f *fixture) do(t *testing.T, method, path string, headers map[string]string, body string) *http.Response {
	t.Helper()
	var reader io.Reader
	if body != "" {
		reader = strings.NewReader(body)
	}
	req, err := http.NewRequest(method, f.url(path), reader)
	if err != nil {
		t.Fatal(err)
	}
	for name, value := range headers {
		if name == "Host" {
			req.Host = value
			continue
		}
		req.Header.Set(name, value)
	}
	response, err := noRedirect.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { response.Body.Close() })
	return response
}

// The routes that are served without the token are /ext/, an extension's files, which its own frame key opens and nothing
// else (ext_test.go), and the page's own files.
func TestNothingOfTheAppIsServedWithoutTheToken(t *testing.T) {
	f := newFixture(t, nil)
	for _, path := range []string{"/app/health", "/app/status", "/app/ws", "/app/enter", "/app/no-such-route", "/app/", "/api/runs", "/api/health", "/api/"} {
		for _, method := range []string{"GET", "HEAD", "POST", "PUT", "DELETE"} {
			if path == "/app/enter" && method == "POST" {
				continue // it wants a word of its own (enter_test.go)
			}
			response := f.do(t, method, path, map[string]string{"Content-Type": "application/json"}, "")
			if response.StatusCode != http.StatusUnauthorized {
				t.Errorf("%s %s without a token: %d, want 401", method, path, response.StatusCode)
			}
		}
		for _, bad := range []map[string]string{
			{TokenHeader: "wrong"},
			{"Cookie": "forge-dash-" + strconv.Itoa(f.port) + "=" + token}, // as it was once: a cookie goes to other servers too
			{"Authorization": "Bearer " + token},
			{"Sec-WebSocket-Protocol": tokenProtocol + token}, // a websocket's way, and this is none
		} {
			if response := f.do(t, "GET", path, bad, ""); response.StatusCode != http.StatusUnauthorized {
				t.Errorf("GET %s with %v: %d, want 401", path, bad, response.StatusCode)
			}
		}
	}
	// Other ways to write such an address end at the refusal, at the page, or at the address as it should be.
	for _, path := range []string{"//app/status", "/x/../app/status", "/./app/status", "/%61pp/status", "/app%2Fstatus", "/APP/status", "/app;/status", "/app"} {
		response := f.do(t, "GET", path, nil, "")
		body, _ := io.ReadAll(response.Body)
		if page := strings.Contains(string(body), "<title>app</title>"); response.StatusCode == http.StatusOK && !page {
			t.Errorf("GET %s without a token: %d %q", path, response.StatusCode, body)
		}
	}
	if response := f.do(t, "POST", "/app/shutdown", map[string]string{"Content-Type": "application/json"}, "{}"); response.StatusCode != http.StatusUnauthorized {
		t.Fatalf("shutdown without a token: %d", response.StatusCode)
	}
}

func TestThePagesOwnFilesNeedNoToken(t *testing.T) {
	f := newFixture(t, nil)
	for _, path := range []string{"/", "/index.html", "/assets/app-abc.js", "/some/app/route"} {
		if response := f.do(t, "GET", path, nil, ""); response.StatusCode != http.StatusOK || len(response.Cookies()) != 0 {
			t.Errorf("GET %s: %d, cookies %v", path, response.StatusCode, response.Cookies())
		}
		// Another page of this computer cannot have them as a part of its own.
		if response := f.do(t, "GET", path, map[string]string{"Sec-Fetch-Site": "same-site", "Sec-Fetch-Mode": "no-cors"}, ""); response.StatusCode != http.StatusForbidden {
			t.Errorf("GET %s by another page: %d, want 403", path, response.StatusCode)
		}
	}
}

func TestTheHeaderCarriesTheToken(t *testing.T) {
	f := newFixture(t, nil)
	if response := f.do(t, "GET", "/app/status", map[string]string{TokenHeader: token}, ""); response.StatusCode != http.StatusOK {
		t.Fatalf("GET /app/status with the token: %d", response.StatusCode)
	}
}

func TestOnlyLocalHostNamesAreServed(t *testing.T) {
	f := newFixture(t, nil)
	for _, host := range []string{"evil.example", "evil.example:" + strconv.Itoa(f.port), "127.0.0.1.nip.io", "[::1]:1", "0.0.0.0"} {
		response := f.do(t, "GET", "/app/status", map[string]string{"Host": host, TokenHeader: token}, "")
		if response.StatusCode != http.StatusForbidden {
			t.Errorf("Host %q: %d, want 403", host, response.StatusCode)
		}
	}
	for _, host := range []string{"127.0.0.1:" + strconv.Itoa(f.port), "localhost:" + strconv.Itoa(f.port), "LOCALHOST"} {
		response := f.do(t, "GET", "/app/status", map[string]string{"Host": host, TokenHeader: token}, "")
		if response.StatusCode != http.StatusOK {
			t.Errorf("Host %q: %d, want 200", host, response.StatusCode)
		}
	}
}

func TestRequestsFromOtherPagesAreRefused(t *testing.T) {
	f := newFixture(t, nil)
	self := "http://127.0.0.1:" + strconv.Itoa(f.port)
	cases := []struct {
		headers map[string]string
		method  string
		path    string
		want    int
	}{
		{map[string]string{"Origin": "http://127.0.0.1:8765"}, "GET", "/app/status", 403},   // forge-ui's page, another port
		{map[string]string{"Origin": "https://evil.example"}, "POST", "/app/shutdown", 403}, // another site
		{map[string]string{"Origin": "null"}, "GET", "/api/runs", 403},                      // a sandboxed frame
		{map[string]string{"Sec-Fetch-Site": "same-site"}, "GET", "/app/status", 403},       // a fetch from another port
		{map[string]string{"Sec-Fetch-Site": "cross-site"}, "GET", "/api/runs", 403},
		{map[string]string{"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document"}, "GET", "/app/status", 403},
		{map[string]string{"Sec-Fetch-Site": "same-site", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document"}, "GET", "/", 200},
		{map[string]string{"Origin": self, "Sec-Fetch-Site": "same-origin"}, "GET", "/app/status", 200},
		{map[string]string{"Origin": self}, "POST", "/app/shutdown", 200},
	}
	for _, c := range cases {
		headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
		for name, value := range c.headers {
			headers[name] = value
		}
		body := ""
		if c.method == "POST" {
			body = "{}"
		}
		if response := f.do(t, c.method, c.path, headers, body); response.StatusCode != c.want {
			t.Errorf("%s %s with %v: %d, want %d", c.method, c.path, c.headers, response.StatusCode, c.want)
		}
	}
}

func TestWritesMustBeJSON(t *testing.T) {
	f := newFixture(t, nil)
	for _, kind := range []string{"", "text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"} {
		response := f.do(t, "POST", "/app/shutdown", map[string]string{TokenHeader: token, "Content-Type": kind}, "{}")
		if response.StatusCode != http.StatusUnsupportedMediaType {
			t.Errorf("POST as %q: %d, want 415", kind, response.StatusCode)
		}
	}
}

func TestEveryAnswerCarriesThePolicyHeaders(t *testing.T) {
	f := newFixture(t, nil)
	for _, headers := range []map[string]string{nil, {TokenHeader: token}} {
		response := f.do(t, "GET", "/", headers, "")
		csp := response.Header.Get("Content-Security-Policy")
		if !strings.Contains(csp, "script-src 'self';") || !strings.Contains(csp, "frame-ancestors 'none'") ||
			strings.Contains(csp, "unsafe-eval") || strings.Contains(csp, "script-src 'self' 'unsafe-inline'") {
			t.Errorf("CSP %q", csp)
		}
		for name, want := range map[string]string{"X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY"} {
			if got := response.Header.Get(name); got != want {
				t.Errorf("%s: %q, want %q", name, got, want)
			}
		}
	}
}

func TestThePageAndItsFiles(t *testing.T) {
	f := newFixture(t, nil)
	auth := map[string]string{TokenHeader: token}
	for path, want := range map[string]int{"/": 200, "/runs/abc": 200, "/assets/app-abc.js": 200, "/missing.js": 404,
		"/fonts/d-din.woff2": 200, "/../../etc/passwd": 307, "/assets/../../go.mod": 307, "/go.mod": 404} {
		if response := f.do(t, "GET", path, auth, ""); response.StatusCode != want {
			t.Errorf("GET %s: %d, want %d", path, response.StatusCode, want)
		}
	}
	page := f.do(t, "GET", "/runs/abc", auth, "")
	body, _ := io.ReadAll(page.Body)
	if !strings.Contains(string(body), "<title>app</title>") {
		t.Fatalf("an app route did not get the page: %q", body)
	}
	asset := f.do(t, "GET", "/assets/app-abc.js", auth, "")
	if cache := asset.Header.Get("Cache-Control"); !strings.Contains(cache, "immutable") {
		t.Fatalf("hashed asset Cache-Control %q", cache)
	}
	if kind := asset.Header.Get("Content-Type"); !strings.Contains(kind, "javascript") {
		t.Fatalf("asset Content-Type %q", kind)
	}
	if cache := page.Header.Get("Cache-Control"); cache != "no-store" {
		t.Fatalf("page Cache-Control %q", cache)
	}
}

func TestABinaryWithoutTheFrontEndSaysHowToBuildIt(t *testing.T) {
	f := newFixture(t, fstest.MapFS{".keep": {Data: []byte("x")}})
	response := f.do(t, "GET", "/", map[string]string{TokenHeader: token}, "")
	body, _ := io.ReadAll(response.Body)
	if response.StatusCode != http.StatusOK || !strings.Contains(string(body), "make -C dash") {
		t.Fatalf("%d %q", response.StatusCode, body)
	}
}

func TestTheAPIGoesToTheDataServer(t *testing.T) {
	const dataToken = "the-data-servers-own-token-0123456789abcdef"
	f := newFixture(t, nil, func(o *Options) { o.DataToken = dataToken })
	auth := map[string]string{TokenHeader: token}
	if response := f.do(t, "GET", "/api/runs", auth, ""); response.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("with the data server down: %d, want 503", response.StatusCode)
	}
	var seen *http.Request
	data := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = r.Clone(context.Background())
		w.Header().Set("Content-Security-Policy", "default-src 'none'")
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"runs": []}`))
	}))
	defer data.Close()
	dataPort, _ := strconv.Atoi(strings.TrimPrefix(data.URL, "http://127.0.0.1:"))
	f.data = func() (int, bool) { return dataPort, true }
	// The page's own guess at the data server's token is dropped: the app sends its own.
	response := f.do(t, "GET", "/api/runs?x=1", map[string]string{TokenHeader: token, dataserver.TokenHeader: "guess"}, "")
	body, _ := io.ReadAll(response.Body)
	if response.StatusCode != 200 || string(body) != `{"runs": []}` {
		t.Fatalf("%d %q", response.StatusCode, body)
	}
	if seen.URL.Path != "/api/runs" || seen.URL.RawQuery != "x=1" || seen.Header.Get("Cookie") != "" ||
		seen.Header.Get(TokenHeader) != "" || !strings.HasPrefix(seen.Host, "127.0.0.1:") {
		t.Fatalf("the data server got %s %s?%s host %s cookie %q", seen.Method, seen.URL.Path, seen.URL.RawQuery, seen.Host, seen.Header.Get("Cookie"))
	}
	if sent := seen.Header.Values(dataserver.TokenHeader); len(sent) != 1 || sent[0] != dataToken {
		t.Fatalf("the data server got the token %q, want the app's", sent)
	}
	if csp := response.Header.Get("Content-Security-Policy"); strings.Contains(csp, "default-src 'none'") {
		t.Fatalf("the data server's CSP replaced the app's: %q", csp)
	}
	// A download keeps the data server's sandbox, beside the app's own policy.
	data.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
		w.Header().Set("Content-Disposition", `attachment; filename="forge-run-1.html"`)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write([]byte("<!doctype html>"))
	})
	export := f.do(t, "GET", "/api/runs/abc/export?texts=0&paths=0", map[string]string{TokenHeader: token}, "")
	policies := export.Header.Values("Content-Security-Policy")
	if export.StatusCode != 200 || !slices.Contains(policies, "default-src 'none'; sandbox") || len(policies) < 2 ||
		!strings.HasPrefix(export.Header.Get("Content-Disposition"), "attachment") {
		t.Fatalf("an export: %d, policies %q, disposition %q", export.StatusCode, policies, export.Header.Get("Content-Disposition"))
	}
	post := f.do(t, "POST", "/api/runs/abc/control", map[string]string{TokenHeader: token, "Content-Type": "application/json"}, "{}")
	if post.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("a write through the data server: %d, want 405", post.StatusCode)
	}
}

func dial(t *testing.T, f *fixture, headers http.Header) (*websocket.Conn, *http.Response, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return websocket.Dial(ctx, "ws://127.0.0.1:"+strconv.Itoa(f.port)+"/app/ws", &websocket.DialOptions{HTTPHeader: headers})
}

func TestTheWebsocketNeedsTheTokenAndThePagesOrigin(t *testing.T) {
	f := newFixture(t, nil)
	self := "http://127.0.0.1:" + strconv.Itoa(f.port)
	for _, headers := range []http.Header{
		{"Origin": {self}},
		{"Origin": {"http://127.0.0.1:8765"}, TokenHeader: {token}},
		{"Origin": {"https://evil.example"}, TokenHeader: {token}},
	} {
		conn, response, err := dial(t, f, headers)
		if err == nil {
			conn.CloseNow()
			t.Errorf("upgrade with %v was accepted", headers)
			continue
		}
		if response == nil || (response.StatusCode != 401 && response.StatusCode != 403) {
			t.Errorf("upgrade with %v: %v", headers, response)
		}
	}
	conn, _, err := dial(t, f, http.Header{"Origin": {self}, TokenHeader: {token}})
	if err != nil {
		t.Fatalf("the page's own upgrade was refused: %v", err)
	}
	conn.CloseNow()
}

func read(t *testing.T, conn *websocket.Conn) envelope {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, data, err := conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var message envelope
	if err := json.Unmarshal(data, &message); err != nil {
		t.Fatal(err)
	}
	return message
}

func send(t *testing.T, conn *websocket.Conn, message envelope) {
	t.Helper()
	data, _ := json.Marshal(message)
	if err := conn.Write(context.Background(), websocket.MessageText, data); err != nil {
		t.Fatal(err)
	}
}

func TestTheHubSendsTheLastEventOnSubscribeAndEveryNewOne(t *testing.T) {
	f := newFixture(t, nil)
	f.hub.Publish("status", map[string]int{"n": 1})
	conn, _, err := dial(t, f, http.Header{"Origin": {"http://127.0.0.1:" + strconv.Itoa(f.port)}, TokenHeader: {token}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	if hello := read(t, conn); hello.Type != "hello" {
		t.Fatalf("first message %+v, want hello", hello)
	}
	send(t, conn, envelope{Type: "subscribe", Topics: []string{"status"}})
	if event := read(t, conn); event.Type != "event" || event.Topic != "status" || string(event.Data) != `{"n":1}` {
		t.Fatalf("retained event %+v", event)
	}
	f.hub.Publish("other", 1) // not subscribed: never sent
	f.hub.Publish("status", map[string]int{"n": 2})
	if event := read(t, conn); event.Topic != "status" || string(event.Data) != `{"n":2}` {
		t.Fatalf("new event %+v", event)
	}
	send(t, conn, envelope{Type: "unsubscribe", Topics: []string{"status"}})
	time.Sleep(100 * time.Millisecond)
	f.hub.Publish("status", map[string]int{"n": 3})
	send(t, conn, envelope{Type: "subscribe", Topics: []string{"other"}})
	if event := read(t, conn); event.Topic != "other" {
		t.Fatalf("after unsubscribe, got %+v, want only the retained 'other'", event)
	}
}

func TestWhatAPageSaysGoesToTheOthersThatListen(t *testing.T) {
	f := newFixture(t, nil)
	subscribed := make(chan string, 8)
	f.hub.mu.Lock()
	f.hub.OnSubscribe = func(topic string) { subscribed <- topic }
	f.hub.mu.Unlock()
	page := func(topics ...string) *websocket.Conn {
		conn, _, err := dial(t, f, http.Header{"Origin": {"http://127.0.0.1:" + strconv.Itoa(f.port)}, TokenHeader: {token}})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.CloseNow() })
		read(t, conn) // hello
		send(t, conn, envelope{Type: "subscribe", Topics: topics})
		for range topics {
			<-subscribed
		}
		return conn
	}
	one, two, deaf := page("windows/frames", "status"), page("windows/frames", "status"), page("status")
	// What the app itself says there no page can say to another.
	send(t, one, envelope{Type: "say", Topic: "status", Data: json.RawMessage(`"forged"`)})
	send(t, one, envelope{Type: "say", Topic: "windows/frames", Data: json.RawMessage(`{"n":1}`)})
	if said := read(t, two); said.Type != "said" || said.Topic != "windows/frames" || string(said.Data) != `{"n":1}` {
		t.Fatalf("the other page got %+v", said)
	}
	send(t, two, envelope{Type: "say", Topic: "windows/frames", Data: json.RawMessage(`{"n":2}`)})
	// The first page hears the answer, not its own words; one that does not listen hears neither.
	if said := read(t, one); string(said.Data) != `{"n":2}` {
		t.Fatalf("the first page got %+v", said)
	}
	f.hub.Publish("status", 1)
	if event := read(t, deaf); event.Type != "event" || string(event.Data) != "1" {
		t.Fatalf("a page that does not listen got %+v", event)
	}
	// Nothing is kept for a page that comes later.
	late := page("windows/frames", "status")
	if event := read(t, late); event.Topic != "status" {
		t.Fatalf("a new page got %+v", event)
	}
}

func TestAStreamSendsNewPagesItsSnapshotAndTheOthersTheChange(t *testing.T) {
	f := newFixture(t, nil)
	subscribed, hidden := make(chan string, 8), make(chan bool, 8)
	f.hub.mu.Lock()
	f.hub.OnSubscribe = func(topic string) { subscribed <- topic }
	f.hub.OnVisibility = func() { hidden <- f.hub.AllHidden() }
	f.hub.mu.Unlock()
	headers := http.Header{"Origin": {"http://127.0.0.1:" + strconv.Itoa(f.port)}, TokenHeader: {token}}
	page := func() *websocket.Conn {
		conn, _, err := dial(t, f, headers)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.CloseNow() })
		read(t, conn) // hello
		send(t, conn, envelope{Type: "subscribe", Topics: []string{"runs"}})
		if topic := <-subscribed; topic != "runs" {
			t.Fatalf("subscribed to %q", topic)
		}
		return conn
	}
	first := page()
	f.hub.PublishStream("runs", map[string]int{"seq": 1, "full": 1}, map[string]int{"seq": 1, "full": 1})
	if event := read(t, first); string(event.Data) != `{"full":1,"seq":1}` {
		t.Fatalf("%s", event.Data)
	}
	f.hub.PublishStream("runs", map[string]int{"seq": 2, "full": 2}, map[string]int{"seq": 2, "ops": 1})
	if event := read(t, first); string(event.Data) != `{"ops":1,"seq":2}` {
		t.Fatalf("the page that has the snapshot got %s", event.Data)
	}
	second := page()
	if event := read(t, second); string(event.Data) != `{"full":2,"seq":2}` {
		t.Fatalf("a new page got %s", event.Data)
	}
	if n := f.hub.Subscribed()["runs"]; n != 2 {
		t.Fatalf("%d pages subscribed", n)
	}
	yes := true
	send(t, first, envelope{Type: "visibility", Hidden: &yes})
	if <-hidden {
		t.Fatal("all hidden with one page shown")
	}
	send(t, second, envelope{Type: "visibility", Hidden: &yes})
	if !<-hidden {
		t.Fatal("not all hidden with every page hidden")
	}
	f.hub.Forget("runs")
	f.hub.mu.Lock()
	_, kept := f.hub.retained["runs"]
	f.hub.mu.Unlock()
	if kept {
		t.Fatal("a forgotten topic kept its snapshot")
	}
}

func TestClosingTheHubEndsEveryConnection(t *testing.T) {
	f := newFixture(t, nil)
	conn, _, err := dial(t, f, http.Header{"Origin": {"http://127.0.0.1:" + strconv.Itoa(f.port)}, TokenHeader: {token}})
	if err != nil {
		t.Fatal(err)
	}
	read(t, conn) // hello
	done := make(chan struct{})
	go func() { f.hub.Close(); close(done) }()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, _, err = conn.Read(ctx)
	if websocket.CloseStatus(err) != websocket.StatusGoingAway {
		t.Fatalf("read after close: %v, want going away", err)
	}
	conn.Close(websocket.StatusNormalClosure, "")
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("Close did not return")
	}
	if f.hub.Clients() != 0 {
		t.Fatalf("%d clients left", f.hub.Clients())
	}
}

func TestListenFallsBackToAFreePortAndStaysOnLoopback(t *testing.T) {
	taken, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer taken.Close()
	busy := taken.Addr().(*net.TCPAddr).Port
	listener, err := Listen(busy)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	addr := listener.Addr().(*net.TCPAddr)
	if addr.Port == busy || !addr.IP.IsLoopback() || addr.IP.String() != "127.0.0.1" {
		t.Fatalf("listening on %s", addr)
	}
}

// A page's browser may write all of a request before it listens. Cut off meanwhile, it would hear of a broken connection.
func TestASenderOfTooMuchHearsSo(t *testing.T) {
	f := newFixture(t, nil)
	conn, err := net.Dial("tcp", "127.0.0.1:"+strconv.Itoa(f.port))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	head := "PUT /app/prefs/theme HTTP/1.1\r\nHost: 127.0.0.1:" + strconv.Itoa(f.port) + "\r\n" + TokenHeader + ": " + token +
		"\r\nContent-Type: application/json\r\nContent-Length: "
	much := `"` + strings.Repeat("x", 24<<20) + `"`
	if _, err := io.WriteString(conn, head+strconv.Itoa(len(much))+"\r\n\r\n"+much); err != nil {
		t.Fatalf("cut off while it wrote: %v", err)
	}
	reader := bufio.NewReader(conn)
	response, err := http.ReadResponse(reader, nil)
	if err != nil {
		t.Fatal(err)
	}
	said, _ := io.ReadAll(response.Body)
	if response.StatusCode != http.StatusRequestEntityTooLarge || !strings.Contains(string(said), "too large") {
		t.Fatalf("%d %s", response.StatusCode, said)
	}
	// The same connection takes the next request, with time of its own.
	if _, err := io.WriteString(conn, head+"6\r\n\r\n\"dark\""); err != nil {
		t.Fatal(err)
	}
	if response, err = http.ReadResponse(reader, nil); err != nil || response.StatusCode != http.StatusOK {
		t.Fatalf("the next request: %+v %v", response, err)
	}
}

func TestShutdownIsCalledAfterTheAnswer(t *testing.T) {
	called := make(chan struct{})
	listener, _ := net.Listen("tcp", "127.0.0.1:0")
	port := listener.Addr().(*net.TCPAddr).Port
	srv := New(Options{Token: token, Port: port, Shutdown: func() { close(called) }})
	go http.Serve(listener, srv)
	defer listener.Close()
	req, _ := http.NewRequest("POST", "http://127.0.0.1:"+strconv.Itoa(port)+"/app/shutdown", strings.NewReader("{}"))
	req.Header.Set(TokenHeader, token)
	req.Header.Set("Content-Type", "application/json")
	response, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	select {
	case <-called:
	case <-time.After(2 * time.Second):
		t.Fatal("shutdown was not called")
	}
}

// A window goes by the last event it got, so of settings saved together the last event has them all.
func TestPrefsSavedTogetherGoOutInOrder(t *testing.T) {
	f := newFixture(t, nil)
	conn, _, err := dial(t, f, http.Header{"Origin": {"http://127.0.0.1:" + strconv.Itoa(f.port)}, TokenHeader: {token}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	conn.SetReadLimit(1 << 20)
	read(t, conn) // hello
	send(t, conn, envelope{Type: "subscribe", Topics: []string{"prefs"}})

	const many = 40
	var saves sync.WaitGroup
	for i := range many {
		saves.Go(func() {
			req, _ := http.NewRequest("PUT", f.url("/app/prefs/one.of-"+strconv.Itoa(i)), strings.NewReader(`"`+strings.Repeat("x", 4000)+`"`))
			req.Header.Set(TokenHeader, token)
			req.Header.Set("Content-Type", "application/json")
			response, err := noRedirect.Do(req)
			if err != nil {
				t.Error(err)
				return
			}
			response.Body.Close()
		})
	}
	saves.Wait()
	before := 0
	for i := range many {
		var all map[string]json.RawMessage
		if err := json.Unmarshal(read(t, conn).Data, &all); err != nil {
			t.Fatal(err)
		}
		if len(all) < before {
			t.Fatalf("event %d has %d settings, the one before it %d", i, len(all), before)
		}
		before = len(all)
	}
	if before != many {
		t.Fatalf("the last event has %d of %d settings", before, many)
	}
}

func TestPrefsAreSavedAndSentToOtherWindows(t *testing.T) {
	f := newFixture(t, nil)
	conn, _, err := dial(t, f, http.Header{"Origin": {"http://127.0.0.1:" + strconv.Itoa(f.port)}, TokenHeader: {token}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	read(t, conn) // hello
	send(t, conn, envelope{Type: "subscribe", Topics: []string{"prefs"}})

	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	response := f.do(t, "PUT", "/app/prefs/theme", headers, `"light"`)
	if data, _ := io.ReadAll(response.Body); response.StatusCode != 200 || !strings.Contains(string(data), `"theme":"light"`) {
		t.Fatalf("PUT: %d %s", response.StatusCode, data)
	}
	if event := read(t, conn); event.Topic != "prefs" || string(event.Data) != `{"theme":"light"}` {
		t.Fatalf("event %+v", event)
	}
	response = f.do(t, "GET", "/app/prefs", map[string]string{TokenHeader: token}, "")
	if data, _ := io.ReadAll(response.Body); strings.TrimSpace(string(data)) != `{"theme":"light"}` {
		t.Fatalf("GET: %q", data)
	}
	for _, bad := range []struct{ path, body string }{{"/app/prefs/Bad", `1`}, {"/app/prefs/theme", `{nope`}} {
		if response := f.do(t, "PUT", bad.path, headers, bad.body); response.StatusCode != 400 {
			t.Fatalf("PUT %s %s: %d", bad.path, bad.body, response.StatusCode)
		}
	}
	if response := f.do(t, "PUT", "/app/prefs/theme", map[string]string{TokenHeader: token, "Content-Type": "text/plain"}, `"dark"`); response.StatusCode != 415 {
		t.Fatalf("a write that is not JSON: %d", response.StatusCode)
	}
	response = f.do(t, "DELETE", "/app/prefs/theme", headers, "")
	if data, _ := io.ReadAll(response.Body); response.StatusCode != 200 || strings.Contains(string(data), "theme") {
		t.Fatalf("DELETE: %d %s", response.StatusCode, data)
	}
	if !strings.Contains(string(read(t, conn).Data), "{}") {
		t.Fatal("the delete was not sent")
	}
}

func TestASettingThatIsNotSavedSaysWhyInASentence(t *testing.T) {
	path := filepath.Join(t.TempDir(), "prefs.json")
	if err := os.Mkdir(path, 0o755); err != nil { // no file anybody can read
		t.Fatal(err)
	}
	f := newFixture(t, nil, func(opts *Options) { opts.Prefs, _ = prefs.Open(path) })
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	for _, method := range []string{"PUT", "DELETE"} {
		response := f.do(t, method, "/app/prefs/theme", headers, `"light"`)
		var said map[string]string
		if err := json.NewDecoder(response.Body).Decode(&said); err != nil {
			t.Fatal(err)
		}
		want := "The settings file (" + path + ") cannot be read: it is a folder; nothing is saved, so that what is in it is not lost."
		if response.StatusCode != 500 || said["error"] != "the setting was not saved" || said["detail"] != want {
			t.Errorf("%s: %d %q", method, response.StatusCode, said)
		}
	}
}

// A link to another site, clicked in the app's own window, opens in the user's default browser: an
// http or https address only, read-only mode too, and only from the page (the token, its origin).
func TestALinkToAnotherSiteOpensInTheUsersBrowser(t *testing.T) {
	var opened []string
	f := newFixture(t, nil, func(o *Options) {
		o.ReadOnly = true
		o.OpenURL = func(address string) error {
			if _, err := browser.Outside(address); err != nil {
				return err
			}
			opened = append(opened, address)
			return nil
		}
	})
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	if response := f.do(t, "POST", "/app/open-url", headers, `{"url": "https://github.com/Giamme/forge/pull/354"}`); response.StatusCode != http.StatusOK {
		t.Fatalf("an address of another site: %d", response.StatusCode)
	}
	for _, body := range []string{`{"url": "file:///etc/passwd"}`, `{"url": "javascript:alert(1)"}`, `{"url": 7}`, `not json`} {
		if response := f.do(t, "POST", "/app/open-url", headers, body); response.StatusCode != http.StatusBadRequest {
			t.Errorf("%s: %d, want 400", body, response.StatusCode)
		}
	}
	if response := f.do(t, "POST", "/app/open-url", map[string]string{"Content-Type": "application/json"}, `{"url": "https://example.com/"}`); response.StatusCode != http.StatusUnauthorized {
		t.Errorf("without the token: %d", response.StatusCode)
	}
	cross := map[string]string{TokenHeader: token, "Content-Type": "application/json", "Origin": "https://evil.example"}
	if response := f.do(t, "POST", "/app/open-url", cross, `{"url": "https://example.com/"}`); response.StatusCode != http.StatusForbidden {
		t.Errorf("from another page: %d", response.StatusCode)
	}
	if len(opened) != 1 || opened[0] != "https://github.com/Giamme/forge/pull/354" {
		t.Fatalf("opened %q", opened)
	}
}

// A page is gone once it has stayed away, whatever other page is there: one that connects again by its own mark is the same.
func TestAPageThatStaysAwayIsGone(t *testing.T) {
	f := newFixture(t, nil, func(o *Options) { o.Hub.PageAway = 200 * time.Millisecond })
	headers := http.Header{"Origin": {"http://127.0.0.1:" + strconv.Itoa(f.port)}, TokenHeader: {token}}
	open := func(mark string) *websocket.Conn {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		conn, _, err := websocket.Dial(ctx, "ws://127.0.0.1:"+strconv.Itoa(f.port)+"/app/ws?page="+mark, &websocket.DialOptions{HTTPHeader: headers})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.CloseNow() })
		read(t, conn) // hello
		return conn
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	first, again := open("first"), open("first")
	open("second")
	gone, unknown := f.hub.Gone(ctx, "first"), f.hub.Gone(ctx, "")
	first.CloseNow()
	select {
	case <-gone:
		t.Fatal("a page that is connected again was taken for gone")
	case <-unknown:
		t.Fatal("a page that names no mark was taken for gone")
	case <-time.After(3 * f.hub.PageAway):
	}
	again.CloseNow()
	select {
	case <-gone:
	case <-time.After(10 * time.Second):
		t.Fatal("a page that stays away was not taken for gone")
	}
}

// One page runs the extensions' background pages: the oldest subscribed; when it leaves, the next.
func TestOnePageRunsTheBackgroundPages(t *testing.T) {
	f := newFixture(t, nil)
	headers := http.Header{"Origin": {"http://127.0.0.1:" + strconv.Itoa(f.port)}, TokenHeader: {token}}
	open := func() *websocket.Conn {
		conn, _, err := dial(t, f, headers)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.CloseNow() })
		if hello := read(t, conn); hello.Type != "hello" {
			t.Fatalf("first message %+v", hello)
		}
		send(t, conn, envelope{Type: "subscribe", Topics: []string{RunnerTopic}})
		return conn
	}
	role := func(conn *websocket.Conn) string {
		event := read(t, conn)
		if event.Topic != RunnerTopic {
			t.Fatalf("event %+v", event)
		}
		return string(event.Data)
	}
	first := open()
	if got := role(first); got != `{"on":true}` {
		t.Fatalf("the first page: %s", got)
	}
	second := open()
	if got := role(second); got != `{"on":false}` {
		t.Fatalf("the second page: %s", got)
	}
	third := open()
	if got := role(third); got != `{"on":false}` {
		t.Fatalf("the third page: %s", got)
	}
	first.CloseNow()
	if got := role(second); got != `{"on":true}` {
		t.Fatalf("after the first left, the second: %s", got)
	}
	send(t, second, envelope{Type: "unsubscribe", Topics: []string{RunnerTopic}})
	if got := role(third); got != `{"on":true}` {
		t.Fatalf("after the second stopped, the third: %s", got)
	}
}
