package server

import (
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
)

// newNamesLab is an extLab whose extensions' pages may have names of their own, and the port the app is on.
func newNamesLab(t *testing.T) (*extLab, string) {
	t.Helper()
	l := newExtLab(t)
	page := fstest.MapFS{"index.html": {Data: []byte("<!doctype html><title>app</title>")}}
	l.f = newFixture(t, page, func(o *Options) { o.Extensions, o.Names = l.manager, "the word" })
	return l, ":" + strconv.Itoa(l.f.port)
}

// ask reads path at host, with the headers after it, each a name and its value.
func ask(t *testing.T, f *fixture, host, path string, headers ...string) (int, http.Header, string) {
	t.Helper()
	sent := map[string]string{"Host": host}
	for i := 0; i < len(headers); i += 2 {
		sent[headers[i]] = headers[i+1]
	}
	response := f.do(t, "GET", path, sent, "")
	body, _ := io.ReadAll(response.Body)
	return response.StatusCode, response.Header, string(body)
}

func TestAnExtensionsPageHasANameOfItsOwn(t *testing.T) {
	l, port := newNamesLab(t)
	own := l.hello.Host + ".localhost" + port
	status, headers, body := ask(t, l.f, own, l.hello.Frame+"index.html")
	if status != 200 || !strings.Contains(body, "<title>hello</title>") {
		t.Fatalf("under its own name: %d %s", status, body)
	}
	// Its files come from there too, and the app's page is the one that may have it in a frame.
	csp := headers.Get("Content-Security-Policy")
	for _, want := range []string{"script-src http://" + own + l.hello.Frame + " ", "connect-src http://" + own + l.hello.Frame + " ", "frame-ancestors http://127.0.0.1" + port + " http://localhost" + port} {
		if !strings.Contains(csp, want) {
			t.Errorf("the page's policy has no %q: %s", want, csp)
		}
	}
	if status, _, _ := ask(t, l.f, strings.ToUpper(own), l.hello.Frame+"app.js"); status != 200 {
		t.Errorf("a file of it: %d", status)
	}
	// At the app's own address all is as it was.
	if status, headers, _ := ask(t, l.f, "127.0.0.1"+port, l.hello.Frame+"index.html"); status != 200 || !strings.HasSuffix(headers.Get("Content-Security-Policy"), "; frame-ancestors http://127.0.0.1"+port) {
		t.Errorf("at the app's address: %d %s", status, headers.Get("Content-Security-Policy"))
	}
}

func TestANameOpensNothingElse(t *testing.T) {
	l, port := newNamesLab(t)
	filer, _ := l.manager.Find("user:filer", "")
	own := l.hello.Host + ".localhost" + port
	for _, c := range []struct {
		host, path string
		want       int
	}{
		{filer.Host + ".localhost" + port, l.hello.Frame + "index.html", 404}, // another extension's
		{namesHost + ".localhost" + port, l.hello.Frame + "index.html", 404},
		{own, filer.Frame + "index.html", 404},
		{own, "/", 403},
		{own, "/?token=" + token, 403},
		{own, "/app/status", 403},
		{own, "/app/extensions", 403},
		{own, "/api/runs", 403},
		{l.hello.Host + ".localhost.evil.example" + port, l.hello.Frame + "index.html", 403},
		{"evil.example" + port, l.hello.Frame + "index.html", 403},
		{"a." + own, l.hello.Frame + "index.html", 403},
		{".localhost" + port, l.hello.Frame + "index.html", 403},
	} {
		if status, headers, _ := ask(t, l.f, c.host, c.path, TokenHeader, token); status != c.want || headers.Get("Set-Cookie") != "" {
			t.Errorf("%s at %s: %d, want %d", c.path, c.host, status, c.want)
		}
	}
	// And no name opens anything where they are not the server's.
	l.f = newFixture(t, nil, func(o *Options) { o.Extensions = l.manager })
	if status, _, _ := ask(t, l.f, own, l.hello.Frame+"index.html"); status != 403 {
		t.Errorf("without names: %d", status)
	}
}

func TestTheAppsPageCanSeeThatANameLeadsHere(t *testing.T) {
	l, port := newNamesLab(t)
	name := namesHost + ".localhost" + port
	for _, app := range []string{"http://127.0.0.1" + port, "http://localhost" + port} {
		status, headers, body := ask(t, l.f, name, namesPath, "Origin", app)
		if status != 200 || body != "the word" || headers.Get("Access-Control-Allow-Origin") != app {
			t.Errorf("asked from %s: %d %q %q", app, status, body, headers.Get("Access-Control-Allow-Origin"))
		}
	}
	for _, c := range []struct{ host, origin string }{
		{name, ""}, {name, "https://evil.example"}, {name, "null"}, {name, "http://127.0.0.1:1"},
		{"127.0.0.1" + port, "http://127.0.0.1" + port},
		{l.hello.Host + ".localhost" + port, "http://127.0.0.1" + port},
	} {
		if status, _, body := ask(t, l.f, c.host, namesPath, "Origin", c.origin); status != 404 || strings.Contains(body, "the word") {
			t.Errorf("at %s from %q: %d %q", c.host, c.origin, status, body)
		}
	}
	// Its own policy lets it ask there, and have the pages in frames.
	_, headers, _ := ask(t, l.f, "127.0.0.1"+port, "/", TokenHeader, token)
	csp := headers.Get("Content-Security-Policy")
	for _, want := range []string{"connect-src 'self' ws://127.0.0.1" + port + " http://forge.localhost" + port + ";", "frame-src 'self' http://*.localhost" + port + ";"} {
		if !strings.Contains(csp, want) {
			t.Errorf("the app's policy has no %q: %s", want, csp)
		}
	}
	if _, headers, _ := ask(t, newFixture(t, nil), "127.0.0.1", "/", TokenHeader, token); strings.Contains(headers.Get("Content-Security-Policy"), "http:") {
		t.Errorf("without names: %s", headers.Get("Content-Security-Policy"))
	}
}

func TestNamesNeedThePortOnBothAddresses(t *testing.T) {
	listener, err := Listen(0)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	port := listener.Addr().(*net.TCPAddr).Port
	named, word := ListenNames(port)
	if len(word) != 32 {
		t.Fatalf("the word %q, with %v", word, named)
	}
	if named == nil {
		if other, err := net.Listen("tcp", "[::1]:0"); err == nil {
			other.Close()
			t.Fatal("the names are the server's, and another program could answer at [::1]")
		}
		t.Skip("this computer has no [::1]")
	}
	defer named.Close()
	if at := named.Addr().String(); at != "[::1]:"+strconv.Itoa(port) {
		t.Errorf("listening on %s", at)
	}
	if again, word := ListenNames(port); again != nil || word != "" {
		t.Errorf("another program has the port on [::1], and the names are the server's: %q", word)
	}
	// The server answers there as on 127.0.0.1.
	server := &http.Server{Handler: New(Options{Token: token, Port: port})}
	go server.Serve(named)
	defer server.Close()
	request, _ := http.NewRequest("GET", "http://[::1]:"+strconv.Itoa(port)+"/app/status", nil)
	request.Host = "localhost:" + strconv.Itoa(port)
	request.Header.Set(TokenHeader, token)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode == http.StatusForbidden || response.StatusCode == http.StatusUnauthorized {
		t.Errorf("a request to [::1]: %d", response.StatusCode)
	}
}
