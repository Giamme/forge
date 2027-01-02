package server

import (
	"bufio"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/Giamme/forge/dash/internal/extensions"
)

// extLab is an app with two extensions in its extensions folder: hello, allowed and on, and other,
// allowed and then turned off.
type extLab struct {
	f       *fixture
	manager *extensions.Manager
	dir     string
	hello   extensions.Extension
	other   extensions.Extension
}

func newExtLab(t *testing.T) *extLab {
	t.Helper()
	config := t.TempDir()
	prefsPath := filepath.Join(config, "prefs.json")
	l := &extLab{dir: filepath.Join(extensions.Dir(prefsPath), "hello")}
	files := map[string]string{
		"hello/" + extensions.ManifestName: `{"forge_dash_extension": 1, "id": "hello", "name": "Hello", "panels": [{"id": "main", "title": "Main", "page": "index.html"}]}`,
		"hello/index.html":                 `<!doctype html><title>hello</title><script type="module" src="app.js"></script>`,
		"hello/app.js":                     `import { connect } from './~kit/forge-kit.js'`,
		"hello/.secret.html":               `dot file`,
		"hello/notes.exe":                  `not served`,
		"other/" + extensions.ManifestName: `{"forge_dash_extension": 1, "id": "other", "name": "Other", "panels": [{"id": "main", "title": "Main", "page": "index.html"}]}`,
		"other/index.html":                 `<!doctype html><title>other</title>`,
		"filer/" + extensions.ManifestName: `{"forge_dash_extension": 1, "id": "filer", "name": "Filer", "panels": [{"id": "main", "title": "Main", "page": "index.html"}], "permissions": {"folders": ["design"]}}`,
		"filer/index.html":                 `<!doctype html><title>filer</title>`,
		"maker/" + extensions.ManifestName: `{"forge_dash_extension": 1, "id": "maker", "name": "Maker", "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
		  "capabilities": ["wasm", "workers", "threads", "fullscreen", "pointer-lock", "clipboard"],
		  "models": [{"id": "tiny", "title": "Tiny", "license": "MIT", "files": [{"path": "weights/tiny.bin"}, {"path": "weights/config.json"}]}]}`,
		"maker/index.html": `<!doctype html><title>maker</title>`,
		"keeper/" + extensions.ManifestName: `{"forge_dash_extension": 1, "id": "keeper", "name": "Keeper", "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
		  "capabilities": ["own-files"]}`,
		"keeper/index.html":         `<!doctype html><title>keeper</title>`,
		"maker/weights/tiny.bin":    `0123456789`,
		"maker/weights/config.json": `{"layers": 2}`,
	}
	for name, text := range files {
		path := filepath.Join(extensions.Dir(prefsPath), filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if runtime.GOOS != "windows" {
		outside := filepath.Join(config, "prefs.json")
		if err := os.WriteFile(outside, []byte(`{"secret": 1}`), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(outside, filepath.Join(l.dir, "leak.json")); err != nil {
			t.Fatal(err)
		}
	}
	l.manager, _ = extensions.Open(extensions.Options{Dir: extensions.Dir(prefsPath), Consent: extensions.ConsentPath(prefsPath)})
	for _, key := range []string{"user:hello", "user:other", "user:filer", "user:maker", "user:keeper"} {
		e, _ := l.manager.Find(key, "")
		if _, err := l.manager.Allow(key, "", e.Digest); err != nil {
			t.Fatal(err)
		}
	}
	l.other, _ = l.manager.Find("user:other", "")
	if _, err := l.manager.SetOn("user:other", "", false); err != nil {
		t.Fatal(err)
	}
	l.hello, _ = l.manager.Find("user:hello", "")
	if l.hello.Frame == "" || l.other.Frame == "" {
		t.Fatalf("no frame address: %+v", l.hello)
	}
	l.f = newFixture(t, fstest.MapFS{
		"index.html": {Data: []byte("<!doctype html><title>app</title>")},
		"assets/D-DINCondensed-Bold-qtJ6L5W_.woff2": {Data: []byte("wOF2 the font")},
	}, func(o *Options) { o.Extensions = l.manager })
	return l
}

// raw sends a request line as it is, so its path keeps dot segments and odd bytes.
func raw(t *testing.T, f *fixture, line string, headers ...string) (int, http.Header, string) {
	t.Helper()
	conn, err := net.Dial("tcp", "127.0.0.1:"+strconv.Itoa(f.port))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	request := line + " HTTP/1.1\r\nHost: 127.0.0.1:" + strconv.Itoa(f.port) + "\r\nConnection: close\r\n"
	for _, h := range headers {
		request += h + "\r\n"
	}
	if _, err := io.WriteString(conn, request+"\r\n"); err != nil {
		t.Fatal(err)
	}
	response, err := http.ReadResponse(newReader(conn), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(response.Body)
	return response.StatusCode, response.Header, string(body)
}

func TestAnExtensionsKeyOpensOnlyItsOwnFiles(t *testing.T) {
	l := newExtLab(t)
	base := l.hello.Frame
	// No token, no cookie: the key is the way in.
	status, headers, body := raw(t, l.f, "GET "+base+"index.html")
	if status != 200 || !strings.Contains(body, "<title>hello</title>") || headers.Get("Content-Type") != "text/html; charset=utf-8" {
		t.Fatalf("the page: %d %q %s", status, headers.Get("Content-Type"), body)
	}
	// It starts with the script that tells the app when nothing else of the page runs.
	watch := `<script src="` + base + `~kit/watch.js"></script>`
	if before, _, found := strings.Cut(body, watch); !found || strings.Contains(before, "<title>") {
		t.Fatalf("no watch.js at the head of the page: %s", body)
	}
	if status, _, body := raw(t, l.f, "GET "+base+"~kit/watch.js"); status != 200 || !strings.Contains(body, "forgeWatch") {
		t.Fatalf("watch.js: %d %s", status, body)
	}
	if status, _, body := raw(t, l.f, "GET "+base+"~kit/forge-kit.js"); status != 200 || !strings.Contains(body, "export function connect") {
		t.Fatalf("the kit: %d %s", status, body)
	}
	// The app's own fonts, for the kit's stylesheet: by their name, not the build's hashed one.
	if status, headers, body := raw(t, l.f, "GET "+base+"~kit/fonts/D-DINCondensed-Bold.woff2"); status != 200 || body != "wOF2 the font" || headers.Get("Content-Type") != "font/woff2" {
		t.Fatalf("the kit's font: %d %q %q", status, headers.Get("Content-Type"), body)
	}
	for _, path := range []string{"~kit/fonts/Other.woff2", "~kit/fonts/D-DINCondensed-Bold-qtJ6L5W_.woff2x", "~kit/fonts/*.woff2", "~kit/fonts/index.html"} {
		if status, _, _ := raw(t, l.f, "GET "+base+path); status != 404 {
			t.Errorf("%s: %d", path, status)
		}
	}
	for _, path := range []string{"~kit/forge-kit.css", "~kit/forge-kit-tokens.css", "~kit/elements.js", "~kit/api.js", "~kit/gallery.js"} {
		if status, _, _ := raw(t, l.f, "GET "+base+path); status != 200 {
			t.Errorf("%s: %d", path, status)
		}
	}
	if status, _, _ := raw(t, l.f, "HEAD "+base+"app.js"); status != 200 {
		t.Fatalf("HEAD: %d", status)
	}
	otherKey := strings.Split(l.other.Frame, "/")[3]
	helloKey := strings.Split(base, "/")[3]
	for _, path := range []string{
		"/ext/other/" + helloKey + "/index.html", // another extension's id with this key
		"/ext/hello/" + otherKey + "/index.html", // this id with another's key
		l.other.Frame + "index.html",             // an extension turned off
		"/ext/hello/wrong-key/index.html",        // a key the app never gave
		base + "../" + otherKey + "/index.html",  // dot segments
		base + "../../../app/health",             // out to the app's routes
		base + "%2e%2e/%2e%2e/%2e%2e/app/health", // the same, escaped
		base + "..%2fother%2findex.html",         // an escaped slash
		base + ".secret.html",                    // a dot file
		base + "notes.exe",                       // a file type not served
		base + "leak.json",                       // a link out of the folder
		base + forgeExtensionPath(),              // the manifest is served (json), but nothing outside
		base + "~project/docs/a.md",              // a folder it does not list
		base,                                     // the folder itself
		"/ext/hello/" + helloKey,                 // no path
	} {
		status, _, body := raw(t, l.f, "GET "+path)
		want := 404
		if strings.HasSuffix(path, extensions.ManifestName) {
			want = 200
		}
		if strings.HasSuffix(path, "leak.json") && runtime.GOOS == "windows" {
			continue
		}
		if status != want || strings.Contains(body, "secret") {
			t.Errorf("GET %s: %d %q, want %d", path, status, body, want)
		}
	}
	if status, _, _ := raw(t, l.f, "POST "+base+"index.html", "Content-Type: application/json", "Content-Length: 2\r\n\r\n{}"); status != 405 {
		t.Errorf("POST: %d", status)
	}
	// Another host name is refused as everywhere.
	conn := l.f.do(t, "GET", base+"index.html", map[string]string{"Host": "evil.example:" + strconv.Itoa(l.f.port)}, "")
	if conn.StatusCode != 403 {
		t.Errorf("another host: %d", conn.StatusCode)
	}
	// Turned off, it is no longer served.
	if _, err := l.manager.SetOn("user:hello", "", false); err != nil {
		t.Fatal(err)
	}
	if status, _, _ := raw(t, l.f, "GET "+base+"index.html"); status != 404 {
		t.Fatalf("after turning off: %d", status)
	}
}

func forgeExtensionPath() string { return extensions.ManifestName }

func TestTheExtensionRoutesHaveTheirOwnHeaders(t *testing.T) {
	l := newExtLab(t)
	_, headers, _ := raw(t, l.f, "GET "+l.hello.Frame+"index.html")
	csp := headers.Get("Content-Security-Policy")
	origin := "http://127.0.0.1:" + strconv.Itoa(l.f.port)
	for _, want := range []string{
		"sandbox allow-scripts allow-forms;", "default-src 'none'", "script-src " + origin + l.hello.Frame + " " + watchSource + ";",
		"connect-src " + origin + l.hello.Frame + " data: blob:;", "frame-ancestors " + origin, "form-action 'none'", "base-uri 'none'",
		"worker-src 'none'",
	} {
		if !strings.Contains(csp, want) {
			t.Errorf("CSP lacks %q: %s", want, csp)
		}
	}
	if strings.Contains(csp, "allow-same-origin") || strings.Contains(csp, "allow-popups") || strings.Contains(csp, "allow-top-navigation") {
		t.Errorf("CSP: %s", csp)
	}
	for name, want := range map[string]string{
		"X-Frame-Options": "", "Cross-Origin-Opener-Policy": "", "Access-Control-Allow-Origin": "*",
		"Access-Control-Expose-Headers": "Accept-Ranges, Content-Range",
		"Cross-Origin-Resource-Policy":  "cross-origin", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
		"Cache-Control": "no-store", "Connection-Allowlist": `("` + origin + l.hello.Frame + `*")`,
		"Document-Isolation-Policy": "",
	} {
		if got := headers.Get(name); got != want {
			t.Errorf("%s: %q, want %q", name, got, want)
		}
	}
	for _, want := range []string{"camera=()", "fullscreen=()", "clipboard-read=()"} {
		if !strings.Contains(headers.Get("Permissions-Policy"), want) {
			t.Errorf("Permissions-Policy lacks %q: %q", want, headers.Get("Permissions-Policy"))
		}
	}
	// A refused one is sandboxed too, and loads nothing.
	_, headers, _ = raw(t, l.f, "GET /ext/hello/nope/index.html")
	if csp := headers.Get("Content-Security-Policy"); !strings.Contains(csp, "sandbox") || !strings.Contains(csp, "script-src 'none'") || headers.Get("Connection-Allowlist") != "()" {
		t.Errorf("a refused answer's policy: %s, %s", csp, headers.Get("Connection-Allowlist"))
	}
	// Every other answer keeps the app's own.
	response := l.f.do(t, "GET", "/app/health", map[string]string{TokenHeader: token}, "")
	if response.Header.Get("X-Frame-Options") != "DENY" || !strings.Contains(response.Header.Get("Content-Security-Policy"), "frame-ancestors 'none'") ||
		response.Header.Get("Access-Control-Allow-Origin") != "" {
		t.Errorf("the app's headers: %v", response.Header)
	}
}

func newReader(conn net.Conn) *bufio.Reader { return bufio.NewReader(conn) }

func TestAProjectFileIsServedInASandboxOfItsOwn(t *testing.T) {
	l := newExtLab(t)
	filer, _ := l.manager.Find("user:filer", "")
	project := t.TempDir()
	for name, text := range map[string]string{"design/home.html": "<p>home</p>", "design/.hidden.html": "no", "src/main.go": "package main"} {
		path := filepath.Join(project, filepath.FromSlash(name))
		_ = os.MkdirAll(filepath.Dir(path), 0o755)
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	// Nothing until the page has named its project in a call.
	if status, _, _ := raw(t, l.f, "GET "+filer.Frame+"~project/design/home.html"); status != 404 {
		t.Fatalf("before a call: %d", status)
	}
	if _, err := l.manager.Call(extensions.Call{Key: filer.Key, Project: project, Method: "files.list", Params: []byte(`{"folder": "design"}`)}); err != nil {
		t.Fatal(err)
	}
	status, headers, body := raw(t, l.f, "GET "+filer.Frame+"~project/design/home.html")
	if status != 200 || body != "<p>home</p>" {
		t.Fatalf("the project's file: %d %q", status, body)
	}
	origin := "http://127.0.0.1:" + strconv.Itoa(l.f.port)
	folders := origin + filer.Frame + "~project/"
	csp := headers.Get("Content-Security-Policy")
	for _, want := range []string{"sandbox allow-scripts allow-forms;", "default-src 'none'", "script-src " + folders + " 'unsafe-inline';", "connect-src 'none'",
		"frame-src " + folders + ";", "form-action 'none'"} {
		if !strings.Contains(csp, want) {
			t.Errorf("CSP lacks %q: %s", want, csp)
		}
	}
	if only := headers.Get("Connection-Allowlist"); only != `("`+folders+`*")` {
		t.Errorf("it may connect to %s", only)
	}
	// Not the extension's own files, its kit or the app: only its project folders.
	if strings.Contains(csp, "script-src "+origin+filer.Frame+" ") || strings.Contains(csp, "'self'") {
		t.Errorf("CSP: %s", csp)
	}
	for _, path := range []string{"~project/design/.hidden.html", "~project/src/main.go", "~project/design/../src/main.go", "~project/design/missing.html"} {
		if status, _, _ := raw(t, l.f, "GET "+filer.Frame+path); status != 404 {
			t.Errorf("%s: %d", path, status)
		}
	}
	// The extension's page may frame its project files, and nothing else.
	_, headers, _ = raw(t, l.f, "GET "+filer.Frame+"index.html")
	if csp := headers.Get("Content-Security-Policy"); !strings.Contains(csp, "frame-src "+folders+" "+origin+filer.Frame+"~project-dark/ "+origin+filer.Frame+"~project-light/ "+origin+filer.Frame+"~projects/;") {
		t.Errorf("the page's CSP: %s", csp)
	}
	// The same file as a browser that prefers the dark takes it, with what it links.
	if err := os.WriteFile(filepath.Join(project, "design", "tokens.css"), []byte("@media (prefers-color-scheme: dark) { p { color: red } }"), 0o644); err != nil {
		t.Fatal(err)
	}
	for path, want := range map[string]string{"~project-dark/design/tokens.css": "@media (min-width:0) { p { color: red } }", "~project-light/design/tokens.css": "@media (max-width:0) { p { color: red } }"} {
		status, headers, body := raw(t, l.f, "GET "+filer.Frame+path)
		base, _, _ := strings.Cut(path, "/")
		if csp := headers.Get("Content-Security-Policy"); status != 200 || body != want || !strings.Contains(csp, "style-src "+origin+filer.Frame+base+"/ ") {
			t.Errorf("%s: %d %q, %s", path, status, body, csp)
		}
	}
	// And a page that tells the one around it where it is.
	if status, _, body := raw(t, l.f, "GET "+filer.Frame+"~project-light/design/home.html"); status != 200 || body != "<script>"+liveScript+"</script><p>home</p>" {
		t.Errorf("a page in a frame: %d %q", status, body)
	}
	if status, _, _ := raw(t, l.f, "GET "+filer.Frame+"~project-dark/src/main.go"); status != 404 {
		t.Errorf("out of its folders in the dark: %d", status)
	}
	// A file read for a live tool keeps its project's address, whatever project the page shows since.
	answer, err := l.manager.Call(extensions.Call{Key: filer.Key, Project: project, Method: "files.read", Tool: true,
		Params: []byte(`{"folder": "design", "path": "home.html"}`)})
	if err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(answer)
	var read struct {
		Result struct {
			Href string `json:"href"`
		} `json:"result"`
	}
	if json.Unmarshal(data, &read) != nil || !strings.HasPrefix(read.Result.Href, "~projects/") {
		t.Fatalf("a tool's read: %s", data)
	}
	other := t.TempDir()
	if _, err := l.manager.Call(extensions.Call{Key: filer.Key, Project: other, Method: "files.list", Params: []byte(`{"folder": "design"}`)}); err != nil {
		t.Fatal(err)
	}
	if status, _, body := raw(t, l.f, "GET "+filer.Frame+read.Result.Href); status != 200 || body != "<p>home</p>" {
		t.Fatalf("the tool's project: %d %q", status, body)
	}
	for _, path := range []string{"~projects/design/home.html", "~projects//design/home.html", "~projects/nope/design/home.html"} {
		if status, _, _ := raw(t, l.f, "GET "+filer.Frame+path); status != 404 {
			t.Errorf("%s: %d", path, status)
		}
	}
}

func TestACapabilityOpensOneLimitOfTheSandbox(t *testing.T) {
	l := newExtLab(t)
	maker, _ := l.manager.Find("user:maker", "")
	_, headers, _ := raw(t, l.f, "GET "+maker.Frame+"index.html")
	csp, policy := headers.Get("Content-Security-Policy"), headers.Get("Permissions-Policy")
	for _, want := range []string{"sandbox allow-scripts allow-forms allow-pointer-lock;", " 'wasm-unsafe-eval' blob:;", "worker-src blob: http://127.0.0.1:" + strconv.Itoa(l.f.port) + maker.Frame + ";", "default-src 'none'"} {
		if !strings.Contains(csp, want) {
			t.Errorf("CSP lacks %q: %s", want, csp)
		}
	}
	for _, never := range []string{"allow-same-origin", "allow-popups", "allow-top-navigation", "'unsafe-eval'"} {
		if strings.Contains(csp, never) {
			t.Errorf("CSP has %q: %s", never, csp)
		}
	}
	if strings.Contains(policy, "fullscreen") || strings.Contains(policy, "clipboard") || !strings.Contains(policy, "camera=()") {
		t.Errorf("Permissions-Policy: %s", policy)
	}
	if got := headers.Get("Document-Isolation-Policy"); got != "isolate-and-credentialless" {
		t.Errorf("no process of its own for the threads: %q", got)
	}
	// Its model's files, by the manifest's list of them, in parts.
	status, headers, body := raw(t, l.f, "GET "+maker.Frame+"~models/tiny/weights/tiny.bin", "Range: bytes=2-4")
	if status != 206 || body != "234" || headers.Get("Content-Type") != "application/octet-stream" || headers.Get("Content-Range") != "bytes 2-4/10" {
		t.Fatalf("a part of the weights: %d %q %q %q", status, headers.Get("Content-Type"), headers.Get("Content-Range"), body)
	}
	if status, headers, _ := raw(t, l.f, "HEAD "+maker.Frame+"~models/tiny/weights/tiny.bin"); status != 200 || headers.Get("Accept-Ranges") != "bytes" || headers.Get("Content-Length") != "10" {
		t.Fatalf("what an engine asks before it reads the weights in parts: %d %v", status, headers)
	}
	if status, headers, _ := raw(t, l.f, "GET "+maker.Frame+"~models/tiny/weights/config.json"); status != 200 || headers.Get("Content-Type") != "application/json" {
		t.Fatalf("its settings: %d %q", status, headers.Get("Content-Type"))
	}
	for _, path := range []string{"~models/tiny/index.html", "~models/tiny/", "~models/none/weights/tiny.bin", "~models/tiny/../index.html"} {
		if status, _, _ := raw(t, l.f, "GET "+maker.Frame+path); status != 404 {
			t.Errorf("%s: %d", path, status)
		}
	}
}

func TestAFrameWritesAFileAsItIs(t *testing.T) {
	l := newExtLab(t)
	project := t.TempDir()
	at := "/app/extensions/file?" + url.Values{"key": {"user:filer"}, "project": {project}, "folder": {"design"}, "path": {"img/dot.png"}}.Encode()
	send := func(path, kind, body string) (int, string) {
		t.Helper()
		response := l.f.do(t, "POST", path, map[string]string{TokenHeader: token, "Content-Type": kind}, body)
		data, _ := io.ReadAll(response.Body)
		return response.StatusCode, string(data)
	}
	if status, _ := send(at, "application/json", "x"); status != 415 {
		t.Fatalf("as JSON: %d", status)
	}
	if status, _ := send("/app/extensions/call", "application/octet-stream", "{}"); status != 415 {
		t.Fatalf("bytes to another route: %d", status)
	}
	if status, body := send(at, "application/octet-stream", "\x89PNG\x00\xff"); status != 200 || !strings.Contains(body, `"result"`) {
		t.Fatalf("written: %d %s", status, body)
	}
	if got, err := os.ReadFile(filepath.Join(project, "design", "img", "dot.png")); err != nil || string(got) != "\x89PNG\x00\xff" {
		t.Fatalf("on disk: %q %v", got, err)
	}
	if status, body := send(strings.Replace(at, "dot.png", "dot.exe", 1), "application/octet-stream", "MZ"); status != 200 || !strings.Contains(body, `"error"`) {
		t.Fatalf("a type the app does not serve: %d %s", status, body)
	}
}

func TestAnExtensionsOwnFilesAreServedToItAlone(t *testing.T) {
	l := newExtLab(t)
	keeper, _ := l.manager.Find("user:keeper", "")
	filer, _ := l.manager.Find("user:filer", "")
	write := func(name, text string) {
		t.Helper()
		params, _ := json.Marshal(map[string]string{"folder": "~own", "path": name, "text": text})
		if _, err := l.manager.Call(extensions.Call{Key: keeper.Key, Method: "files.write", Params: params}); err != nil {
			t.Fatal(err)
		}
	}
	if status, _, _ := raw(t, l.f, "GET "+keeper.Frame+"~own/made/a.svg"); status != 404 {
		t.Fatalf("before the first file: %d", status)
	}
	write("made/a.svg", "<svg/>")
	status, headers, body := raw(t, l.f, "GET "+keeper.Frame+"~own/made/a.svg")
	own := "http://127.0.0.1:" + strconv.Itoa(l.f.port) + keeper.Frame + "~own/"
	if status != 200 || body != "<svg/>" || headers.Get("Content-Type") != "image/svg+xml" {
		t.Fatalf("its file: %d %q %q", status, headers.Get("Content-Type"), body)
	}
	// What it kept may come from anywhere: as a document it runs in a sandbox, and connects nowhere.
	if csp := headers.Get("Content-Security-Policy"); !strings.Contains(csp, "sandbox allow-scripts allow-forms; default-src 'none'; script-src "+own+" ") || !strings.Contains(csp, "connect-src 'none'") {
		t.Errorf("CSP: %s", csp)
	}
	for _, address := range []string{keeper.Frame + "~own/made", keeper.Frame + "~own/", keeper.Frame + "~own/../store.json", keeper.Frame + "~own/made/none.svg", filer.Frame + "~own/made/a.svg"} {
		if status, _, _ := raw(t, l.f, "GET "+address); status != 404 {
			t.Errorf("%s: %d", address, status)
		}
	}

	// The app says what each keeps, and deletes it when the user says so.
	var kept struct {
		Own      []extensions.OwnFiles `json:"own"`
		ReadOnly bool                  `json:"read_only"`
	}
	l.f.json(t, "GET", "/app/extensions/own-files", nil, 200, &kept)
	if len(kept.Own) != 1 || kept.Own[0].Name != "Keeper" || kept.Own[0].Bytes != 6 {
		t.Fatalf("what is kept: %+v", kept)
	}
	l.f.json(t, "POST", "/app/extensions/own-files", "not an object", 400, nil)
	for _, id := range []string{"../keeper", "filer"} {
		l.f.json(t, "POST", "/app/extensions/own-files", map[string]string{"id": id}, 404, nil)
	}
	l.f.json(t, "POST", "/app/extensions/own-files", map[string]string{"id": "keeper"}, 200, &kept)
	if len(kept.Own) != 0 {
		t.Fatalf("still kept: %+v", kept)
	}
	if status, _, _ := raw(t, l.f, "GET "+keeper.Frame+"~own/made/a.svg"); status != 404 {
		t.Fatalf("after it was deleted: %d", status)
	}
}

// A page cannot ask how much memory the computer has, which decides how it runs a model: the app says it.
func TestTheModelsComeWithTheComputersMemory(t *testing.T) {
	l := newExtLab(t)
	var list struct {
		Models []any `json:"models"`
		Memory int   `json:"memory"`
	}
	l.f.json(t, "GET", "/app/extensions/models", nil, 200, &list)
	if list.Memory < 1 || list.Memory > 1<<14 {
		t.Fatalf("this computer has %d GB", list.Memory)
	}
}

func TestABrowserKeepsWhatIsInTheAppItself(t *testing.T) {
	config := t.TempDir()
	for name, text := range map[string]string{
		extensions.ManifestName: `{"forge_dash_extension": 1, "id": "hello", "name": "Hello", "panels": [{"id": "main", "title": "Main", "page": "index.html"}]}`,
		"index.html":            `<!doctype html><title>hello</title>`, "app.js": `export {}`,
	} {
		file := filepath.Join(config, "extensions", "hello", name)
		if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	manager, _ := extensions.Open(extensions.Options{Dir: filepath.Join(config, "extensions"), Consent: filepath.Join(config, "extensions.json"), BuiltIn: fstest.MapFS{
		"board/" + extensions.ManifestName: {Data: []byte(`{"forge_dash_extension": 1, "id": "board", "name": "Board", "panels": [{"id": "main", "title": "Main", "page": "index.html"}]}`)},
		"board/index.html":                 {Data: []byte(`<!doctype html><title>board</title>`)},
		"board/view/board.js":              {Data: []byte(`export {}`)},
	}})
	f := newFixture(t, fstest.MapFS{"index.html": {Data: []byte("<!doctype html><title>app</title>")}}, func(o *Options) { o.Extensions = manager })
	const once = "private, max-age=31536000, immutable"
	for key, files := range map[string]map[string]string{
		// A page is always asked for: its head carries a word of this start of the app.
		"built-in:board": {"index.html": "no-store", "view/board.js": once, "~kit/forge-kit.js": once, "~kit/forge-kit.css": once},
		// A file on disk may change while the extension is on.
		"user:hello": {"index.html": "no-store", "app.js": "no-store", "~kit/forge-kit.js": once},
	} {
		e, _ := manager.Find(key, "")
		if _, err := manager.Allow(key, "", e.Digest); err != nil {
			t.Fatal(err)
		}
		e, _ = manager.Find(key, "")
		for name, want := range files {
			if status, headers, _ := raw(t, f, "GET "+e.Frame+name); status != 200 || headers.Get("Cache-Control") != want {
				t.Errorf("%s of %s: %d, %q, want %q", name, key, status, headers.Get("Cache-Control"), want)
			}
		}
	}
}
