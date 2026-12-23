package server

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/Giamme/forge/dash/internal/extensions"
)

// The test binary is also a program that an extension runs: under this name it calls the test at the port it
// is given, and stays until the test hangs up.
const holder = "forge-test-holder"

func TestMain(m *testing.M) {
	if strings.HasPrefix(filepath.Base(os.Args[0]), holder) {
		conn, err := net.Dial("tcp", "127.0.0.1:"+os.Args[1])
		if err != nil {
			os.Exit(1)
		}
		_, _ = io.Copy(io.Discard, conn)
		fmt.Print("held")
		os.Exit(0)
	}
	os.Exit(m.Run())
}

const holdManifest = `{"forge_dash_extension": 1, "id": "holds", "name": "Holds",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {"programs": ["forge-test-holder"]},
  "actions": {"hold": {"title": "Hold", "run": ["forge-test-holder", "{port}"], "fields": {"port": {}}}}}`

// newHoldFixture is an app with one extension that is on, whose one action runs until the test hangs up.
func newHoldFixture(t *testing.T) *fixture {
	t.Helper()
	bin := t.TempDir()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(self)
	if err != nil {
		t.Fatal(err)
	}
	name := holder
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	prefsPath := filepath.Join(t.TempDir(), "prefs.json")
	folder := filepath.Join(extensions.Dir(prefsPath), "holds")
	if err := os.MkdirAll(folder, 0o755); err != nil {
		t.Fatal(err)
	}
	for path, content := range map[string][]byte{
		filepath.Join(bin, name):                       data,
		filepath.Join(folder, extensions.ManifestName): []byte(holdManifest),
		filepath.Join(folder, "index.html"):            []byte("<!doctype html><title>holds</title>"),
	} {
		if err := os.WriteFile(path, content, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	manager, _ := extensions.Open(extensions.Options{Dir: extensions.Dir(prefsPath), Consent: extensions.ConsentPath(prefsPath)})
	e, _ := manager.Find("user:holds", "")
	if _, err := manager.Allow("user:holds", "", e.Digest); err != nil {
		t.Fatal(err)
	}
	return newFixture(t, nil, func(o *Options) { o.Extensions = manager })
}

// longCall opens the websocket of one long call and sends it.
func (f *fixture) longCall(t *testing.T, call string) (*websocket.Conn, context.Context) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	t.Cleanup(cancel)
	self := "http://127.0.0.1:" + strconv.Itoa(f.port)
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(self, "http")+"/app/extensions/call",
		&websocket.DialOptions{HTTPHeader: http.Header{"Cookie": {f.cookie()}, "Origin": {self}}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.CloseNow() })
	conn.SetReadLimit(8 << 20)
	if err := conn.Write(ctx, websocket.MessageText, []byte(call)); err != nil {
		t.Fatal(err)
	}
	return conn, ctx
}

type longAnswer struct {
	Status int            `json:"status"`
	Body   map[string]any `json:"body"`
}

// answerOf reads the one message that a long call gets, and that the app hangs up after it.
func answerOf(t *testing.T, conn *websocket.Conn, ctx context.Context) longAnswer {
	t.Helper()
	_, data, err := conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var answer longAnswer
	if err := json.Unmarshal(data, &answer); err != nil {
		t.Fatalf("%s: %v", data, err)
	}
	if _, more, err := conn.Read(ctx); websocket.CloseStatus(err) != websocket.StatusNormalClosure {
		t.Fatalf("after its answer: %q %v, want the end", more, err)
	}
	return answer
}

func TestALongCallIsAnsweredAsTheRequestIs(t *testing.T) {
	f := newHoldFixture(t)
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	gone := filepath.Join(t.TempDir(), "gone")
	for _, call := range []string{
		`{"key": "user:holds", "method": "store.keys", "params": {}}`,
		`{"key": "user:holds", "method": "ui.toast", "params": {"title": "hi"}}`,
		`{"key": "user:holds", "method": "act", "params": {"name": "none", "fields": {}}}`,
		`{"key": "user:nobody", "method": "act", "params": {"name": "hold", "fields": {"port": "1"}}}`,
		`{"key": "user:holds", "method": "store.get", "params": {"key": "a", "scope": "project"}, "project": ` + quoted(gone) + `}`,
		`{"key": "user:holds", "method": "act", "project": "relative"}`,
		`{"key": "user:holds"}`,
		`not a call`,
		`{"key": "user:holds", "method": "store.set", "params": {"key": "a", "value": "` + strings.Repeat("x", 1200<<10) + `"}}`,
	} {
		response := f.do(t, "POST", "/app/extensions/call", headers, call)
		want := longAnswer{Status: response.StatusCode}
		if err := json.NewDecoder(response.Body).Decode(&want.Body); err != nil {
			t.Fatal(err)
		}
		if len(call) > maxCall { // a little over it: the app closes the line on more
			call = call[:maxCall+1]
		}
		conn, ctx := f.longCall(t, call)
		if got := answerOf(t, conn, ctx); !reflect.DeepEqual(got, want) {
			t.Errorf("%.120s: %+v, want %+v", call, got, want)
		}
	}
	// The server's own guards are before all of it: the token, and the page's own address.
	self := "http://127.0.0.1:" + strconv.Itoa(f.port)
	for _, headers := range []http.Header{{"Origin": {self}}, {"Origin": {"https://evil.example"}, "Cookie": {f.cookie()}}, {"Origin": {"null"}, "Cookie": {f.cookie()}}} {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		if conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(self, "http")+"/app/extensions/call", &websocket.DialOptions{HTTPHeader: headers}); err == nil {
			_ = conn.CloseNow()
			t.Errorf("a call with %v was let in", headers)
		}
		cancel()
	}
}

func TestALongCallLastsAsLongAsItsWebsocket(t *testing.T) {
	f := newHoldFixture(t)
	line, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer line.Close()
	port := line.Addr().(*net.TCPAddr).Port
	call := `{"key": "user:holds", "method": "act", "params": {"name": "hold", "fields": {"port": "` + strconv.Itoa(port) + `"}}}`
	held := func() (*websocket.Conn, context.Context, net.Conn) {
		conn, ctx := f.longCall(t, call)
		_ = line.(*net.TCPListener).SetDeadline(time.Now().Add(20 * time.Second))
		program, err := line.Accept()
		if err != nil {
			t.Fatal(err)
		}
		return conn, ctx, program
	}
	// The program ends, and the page hears what it said.
	conn, ctx, program := held()
	_ = program.Close()
	answer := answerOf(t, conn, ctx)
	if result, _ := answer.Body["result"].(map[string]any); answer.Status != 200 || result["stdout"] != "held" || result["code"] != 0.0 {
		t.Fatalf("a program that ended: %+v", answer)
	}
	// The page hangs up, and the app stops the program.
	conn, _, program = held()
	defer program.Close()
	_ = conn.CloseNow()
	_ = program.SetReadDeadline(time.Now().Add(20 * time.Second))
	if _, err := program.Read(make([]byte, 1)); err == nil || os.IsTimeout(err) {
		t.Fatalf("the program still runs: %v", err)
	}
}
