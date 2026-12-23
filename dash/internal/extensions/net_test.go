package extensions

import (
	"context"
	"crypto/x509"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

const networked = `{"forge_dash_extension": 1, "id": "networked", "name": "Networked",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {"hosts": ["api.example.com", "other.example.com", "local.example.com"]},
  "secrets": {"token": {"title": "API token", "header": "Authorization", "prefix": "Bearer ", "hosts": ["api.example.com"]}}}`

// netLab is a lab whose extension reaches a test server: api.example.com and other.example.com lead to
// it (127.0.0.1, allowed here alone), local.example.com to 127.0.0.2, a loopback address as any other.
func netLab(t *testing.T) (*lab, Extension) {
	t.Helper()
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/off":
			http.Redirect(w, r, "https://evil.example.com/stolen", http.StatusFound)
			return
		case "/other":
			http.Redirect(w, r, "https://other.example.com/echo", http.StatusFound)
			return
		case "/local":
			http.Redirect(w, r, "https://local.example.com/echo", http.StatusFound)
			return
		case "/big":
			_, _ = w.Write([]byte(strings.Repeat("x", MaxFetchBody+1)))
			return
		case "/binary":
			_, _ = w.Write([]byte{0xff, 0xfe, 0x00, 0x01})
			return
		}
		body, _ := io.ReadAll(r.Body)
		w.Header().Set("Set-Cookie", "session=1")
		w.Header().Set("X-Echo", r.Header.Get("Authorization"))
		_ = json.NewEncoder(w).Encode(map[string]any{"method": r.Method, "host": r.Host, "path": r.URL.Path, "query": r.URL.RawQuery,
			"authorization": r.Header.Get("Authorization"), "x-thing": r.Header.Get("X-Thing"), "body": string(body), "cookie": r.Header.Get("Cookie")})
	}))
	t.Cleanup(srv.Close)
	addr, _ := url.Parse(srv.URL)
	roots := x509.NewCertPool()
	roots.AddCert(srv.Certificate())
	here := netip.MustParseAddr("127.0.0.1")
	l := newLab(t, nil)
	l.m.net = netConfig{
		resolve: func(_ context.Context, host string) ([]netip.Addr, error) {
			switch host {
			case "api.example.com", "other.example.com":
				return []netip.Addr{here}, nil
			case "local.example.com":
				return []netip.Addr{netip.MustParseAddr("127.0.0.2")}, nil
			}
			return nil, &net.DNSError{Err: "no such host", Name: host, IsNotFound: true}
		},
		allowed: func(a netip.Addr) bool { return a == here || PublicAddress(a) },
		proxy:   func(*http.Request) (*url.URL, error) { return nil, nil },
		roots:   roots,
		port:    addr.Port(),
	}
	return l, l.on("networked", networked, "index.html")
}

func (l *lab) fetch(key, params string, confirmed bool) (FetchResult, *CallError) {
	l.t.Helper()
	answer, err := l.m.Call(Call{Key: key, Project: l.project, Method: "net.fetch", Params: json.RawMessage(params), Confirmed: confirmed})
	if err != nil {
		return FetchResult{}, err
	}
	if answer.Page {
		return FetchResult{}, callError("page", "left to the page")
	}
	return answer.Result.(FetchResult), nil
}

func echoOf(t *testing.T, r FetchResult) map[string]string {
	t.Helper()
	var out map[string]string
	if err := json.Unmarshal([]byte(r.Body), &out); err != nil {
		t.Fatalf("not the echo: %+v", r)
	}
	return out
}

// through is a proxy that knows the way to the host inside, as a company's does; asked are the hosts it was
// asked for.
func through(t *testing.T, inside, address string) (proxy *url.URL, asked *[]string) {
	t.Helper()
	asked = &[]string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, _ := net.SplitHostPort(r.Host)
		*asked = append(*asked, host)
		if r.Method != http.MethodConnect || host != inside {
			http.Error(w, "no such host", http.StatusBadGateway)
			return
		}
		there, err := net.Dial("tcp", address)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadGateway)
			return
		}
		here, _, err := w.(http.Hijacker).Hijack()
		if err != nil {
			_ = there.Close()
			return
		}
		_, _ = io.WriteString(here, "HTTP/1.1 200 OK\r\n\r\n")
		go func() { _, _ = io.Copy(there, here); _ = there.Close() }()
		_, _ = io.Copy(here, there)
		_ = here.Close()
	}))
	t.Cleanup(srv.Close)
	proxy, _ = url.Parse(srv.URL)
	return proxy, asked
}

func TestAProxyMayKnowAHostThatThisComputerCannotLookUp(t *testing.T) {
	l, e := netLab(t)
	proxy, asked := through(t, "api.example.com", net.JoinHostPort("127.0.0.1", l.m.net.port))
	known := l.m.net.resolve
	l.m.net.proxy = func(*http.Request) (*url.URL, error) { return proxy, nil }
	l.m.net.resolve = func(ctx context.Context, host string) ([]netip.Addr, error) {
		if host == "api.example.com" {
			return nil, &net.DNSError{Err: "no such host", Name: host, IsNotFound: true}
		}
		return known(ctx, host)
	}
	got, err := l.fetch(e.Key, `{"url": "https://api.example.com/echo"}`, false)
	if err != nil || got.Status != 200 || echoOf(t, got)["path"] != "/echo" {
		t.Fatalf("%+v %v", got, err)
	}
	// One that this computer knows to be local stays out of reach, whatever the proxy would do.
	if _, err := l.fetch(e.Key, `{"url": "https://local.example.com/echo"}`, false); err == nil || !strings.Contains(err.Message, "127.0.0.2, a loopback") {
		t.Fatalf("a local address through the proxy: %v", err)
	}
	if !slices.Equal(*asked, []string{"api.example.com"}) {
		t.Fatalf("the proxy was asked for %v", *asked)
	}
	// With no proxy, a host that nobody knows is not there.
	l.m.net.proxy = func(*http.Request) (*url.URL, error) { return nil, nil }
	if _, err := l.fetch(e.Key, `{"url": "https://api.example.com/echo"}`, false); err == nil || !strings.Contains(err.Message, "no such host") {
		t.Fatalf("with no proxy: %v", err)
	}
}

func TestAFetchReachesOnlyAListedHostOverHTTPS(t *testing.T) {
	l, e := netLab(t)
	got, err := l.fetch(e.Key, `{"url": "https://api.example.com/echo?q=1", "headers": {"X-Thing": "yes"}}`, false)
	if err != nil {
		t.Fatal(err)
	}
	echo := echoOf(t, got)
	if got.Status != 200 || echo["method"] != "GET" || echo["query"] != "q=1" || echo["x-thing"] != "yes" || echo["authorization"] != "" {
		t.Fatalf("%+v %v", got, echo)
	}
	if _, cookie := got.Headers["set-cookie"]; cookie || got.Headers["content-type"] == "" {
		t.Fatalf("headers %v", got.Headers)
	}
	refused := map[string]string{
		`{"url": "https://evil.example.com/"}`:                              "not one of the hosts",
		`{"url": "http://api.example.com/"}`:                                "over https only",
		`{"url": "https://api.example.com:8443/"}`:                          "default port only",
		`{"url": "https://user:pw@api.example.com/"}`:                       "no user name",
		`{"url": "https://127.0.0.1/"}`:                                     "not one of the hosts",
		`{"url": "https://local.example.com/echo"}`:                         "127.0.0.2, a loopback, private or local address",
		`{"url": "https://api.example.com/off"}`:                            "a redirect to evil.example.com",
		`{"url": "https://api.example.com/local"}`:                          "127.0.0.2, a loopback",
		`{"url": "https://api.example.com/", "headers": {"Host": "x"}}`:     "sets the header Host itself",
		`{"url": "https://api.example.com/", "headers": {"Cookie": "a=b"}}`: "sets the header Cookie",
		`{"url": "https://api.example.com/", "method": "TRACE"}`:            "method is one of",
		`{"url": "https://api.example.com/", "body": "x"}`:                  "a GET request has no body",
		`{"url": "https://other.example.com/", "secret": "token"}`:          "goes only to api.example.com",
		`{"url": "https://api.example.com/", "secret": "nope"}`:             `no secret "nope"`,
	}
	for params, want := range refused {
		if got, err := l.fetch(e.Key, params, false); err == nil || !strings.Contains(err.Message, want) {
			t.Errorf("%s: %+v %v, want %q", params, got, err, want)
		}
	}
	if _, err := l.fetch(e.Key, `{"url": "https://api.example.com/big"}`, false); err == nil || err.Kind != KindTooLarge {
		t.Errorf("a large answer: %v", err)
	}
	if got, err := l.fetch(e.Key, `{"url": "https://api.example.com/binary"}`, false); err != nil || !got.Base64 || got.Body != "//4AAQ==" {
		t.Errorf("a binary answer: %+v %v", got, err)
	}
	// A redirect to another listed host is followed.
	if got, err := l.fetch(e.Key, `{"url": "https://api.example.com/other"}`, false); err != nil || echoOf(t, got)["host"] != "other.example.com" {
		t.Errorf("%+v %v", got, err)
	}
	if runtime := l.one(e.Key, "").Runtime; len(runtime) == 0 {
		t.Error("the refusals are not among the extension's problems")
	}
}

func TestAChangeIsAskedForAndReadOnlyRefusesIt(t *testing.T) {
	l, e := netLab(t)
	post := `{"url": "https://api.example.com/echo", "method": "POST", "body": "{\"a\":1}", "headers": {"Content-Type": "application/json"}}`
	if _, err := l.fetch(e.Key, post, false); err == nil || err.Kind != "page" {
		t.Fatalf("a POST runs without the dialog: %v", err)
	}
	got, err := l.fetch(e.Key, post, true)
	if err != nil || echoOf(t, got)["method"] != "POST" || echoOf(t, got)["body"] != `{"a":1}` {
		t.Fatalf("%+v %v", got, err)
	}
	answer, cerr := l.m.Call(Call{Key: e.Key, Method: "net.fetch", Params: json.RawMessage(post), Confirmed: true, ReadOnly: true})
	if cerr == nil || !strings.Contains(cerr.Message, "read-only") {
		t.Fatalf("read-only mode sends a change: %+v %v", answer, cerr)
	}
	if _, err := l.m.Call(Call{Key: e.Key, Method: "net.fetch", Params: json.RawMessage(`{"url": "https://api.example.com/echo"}`), ReadOnly: true}); err != nil {
		t.Fatalf("read-only mode still reads: %v", err)
	}
}

func TestASecretGoesOnlyInItsHeaderToItsHostsAndNeverComesBack(t *testing.T) {
	l, e := netLab(t)
	if _, err := l.fetch(e.Key, `{"url": "https://api.example.com/echo", "secret": "token"}`, false); err == nil || !strings.Contains(err.Message, "not set") {
		t.Fatalf("an unset secret: %v", err)
	}
	if _, err := l.m.SetSecret(e.Key, "", "nope", "x"); err == nil {
		t.Fatal("an undeclared secret is kept")
	}
	if _, err := l.m.SetSecret(e.Key, "", "token", "s3cr3t-value"); err != nil {
		t.Fatal(err)
	}
	listed := l.one(e.Key, "")
	if strings.Join(listed.SecretsSet, ",") != "token" {
		t.Fatalf("secrets set %v", listed.SecretsSet)
	}
	text, _ := json.Marshal(listed)
	if strings.Contains(string(text), "s3cr3t") {
		t.Fatal("the list carries the secret")
	}
	file := filepath.Join(l.m.dataDir(listed), SecretsFile)
	if info, err := os.Stat(file); err != nil || info.Mode().Perm() != 0o600 && os.PathSeparator == '/' {
		t.Fatalf("the secrets file: %v %v", info, err)
	}
	if answer, err := l.call(e.Key, "secrets.status", `{}`); err != nil || fmt.Sprint(answer.Result) != "map[set:[token]]" {
		t.Fatalf("%+v %v", answer, err)
	}

	got, err := l.fetch(e.Key, `{"url": "https://api.example.com/echo", "secret": "token"}`, false)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(got.Body, "s3cr3t") || strings.Contains(fmt.Sprint(got.Headers), "s3cr3t") {
		t.Fatalf("the secret came back: %+v", got)
	}
	if echoOf(t, got)["authorization"] != "Bearer [secret]" || got.Headers["x-echo"] != "Bearer [secret]" {
		t.Fatalf("the server did not get it in its header: %+v", got)
	}
	if _, err := l.fetch(e.Key, `{"url": "https://api.example.com/echo", "secret": "token", "headers": {"authorization": "mine"}}`, false); err == nil {
		t.Fatal("a frame sets the secret's header")
	}
	// Redirected to a host the secret does not list, the request goes without it.
	got, err = l.fetch(e.Key, `{"url": "https://api.example.com/other", "secret": "token"}`, false)
	if err != nil || echoOf(t, got)["host"] != "other.example.com" || echoOf(t, got)["authorization"] != "" {
		t.Fatalf("the secret followed a redirect: %+v %v", got, err)
	}

	if _, err := l.m.SetSecret(e.Key, "", "token", ""); err != nil || len(l.one(e.Key, "").SecretsSet) != 0 {
		t.Fatalf("forgotten: %v", err)
	}
}

func TestPublicAddresses(t *testing.T) {
	for addr, want := range map[string]bool{
		"140.82.112.3": true, "2606:4700::1111": true,
		"127.0.0.1": false, "::1": false, "10.1.2.3": false, "172.16.0.1": false, "192.168.1.1": false,
		"169.254.169.254": false, "fe80::1": false, "fc00::1": false, "0.0.0.0": false, "::": false,
		"100.64.0.1": false, "224.0.0.1": false, "::ffff:127.0.0.1": false, "64:ff9b::7f00:1": false,
		"64:ff9b::8c52:7003": true, "255.255.255.255": false,
	} {
		if got := PublicAddress(netip.MustParseAddr(addr)); got != want {
			t.Errorf("%s: %v", addr, got)
		}
	}
}
