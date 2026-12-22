package server

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/dataserver"
)

func saveFixture(t *testing.T, configure ...func(*Options)) (*fixture, string) {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "Downloads")
	f := newFixture(t, nil, append([]func(*Options){func(o *Options) {
		o.Downloads = func() (string, error) { return dir, nil }
	}}, configure...)...)
	return f, dir
}

func savedAnswer(t *testing.T, response *http.Response) map[string]string {
	t.Helper()
	var answer map[string]string
	data, _ := io.ReadAll(response.Body)
	if err := json.Unmarshal(data, &answer); err != nil {
		t.Fatalf("%d %s", response.StatusCode, data)
	}
	return answer
}

// A file the desktop window hands the user goes in the Downloads folder, under its own name or with a
// number, never over a file that is there, and readable by the user only. Read-only mode allows it.
func TestSaveFileWritesInDownloads(t *testing.T) {
	f, dir := saveFixture(t, func(o *Options) { o.ReadOnly = true })
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	for i, want := range []string{"forge-layout-run.json", "forge-layout-run (1).json", "forge-layout-run (2).json"} {
		response := f.do(t, "POST", "/app/save-file", headers, `{"name": "forge-layout-run.json", "text": "{\"n\": `+strconv.Itoa(i)+`}"}`)
		if response.StatusCode != http.StatusOK {
			t.Fatalf("%d", response.StatusCode)
		}
		answer := savedAnswer(t, response)
		if answer["name"] != want || !strings.HasSuffix(answer["path"], want) {
			t.Fatalf("saved as %v, want %s", answer, want)
		}
		data, err := os.ReadFile(filepath.Join(dir, want))
		if err != nil || string(data) != `{"n": `+strconv.Itoa(i)+`}` {
			t.Fatalf("%s: %q %v", want, data, err)
		}
		if info, _ := os.Stat(filepath.Join(dir, want)); runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0 {
			t.Errorf("%s is %v", want, info.Mode().Perm())
		}
	}
}

func TestSaveFileNamesAreFileNames(t *testing.T) {
	for name, want := range map[string]string{
		"../../.bashrc":        "bashrc",
		`..\..\evil.json`:      "evil.json",
		"a/b/c.html":           "c.html",
		"what?<is>|this*.json": "whatisthis.json",
		"line\nbreak.txt":      "linebreak.txt",
		"":                     defaultSavedName,
		"...":                  defaultSavedName,
		"CON.json":             "forge-CON.json",
		"nul":                  "forge-nul",
	} {
		if got := savedName(name); got != want {
			t.Errorf("%q: %q, want %q", name, got, want)
		}
	}
	if got := savedName(strings.Repeat("x", 300) + ".html"); len(got) > 120 || !strings.HasSuffix(got, ".html") {
		t.Errorf("a long name: %q", got)
	}
}

// A download of the data server's (a run's export) is read from it with the app's token, and named as
// it names it; nothing but an address of the app's /api/ is read.
func TestSaveFileFromTheDataServer(t *testing.T) {
	var asked []string
	data := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.URL.RequestURI()+" "+r.Header.Get(dataserver.TokenHeader))
		if r.URL.Path != "/api/runs/0123456789ab/export" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Disposition", `attachment; filename="forge-run-0123456789ab.html"`)
		_, _ = io.WriteString(w, "<!doctype html><title>run</title>")
	}))
	t.Cleanup(data.Close)
	_, portText, _ := net.SplitHostPort(strings.TrimPrefix(data.URL, "http://"))
	port, _ := strconv.Atoi(portText)
	f, dir := saveFixture(t, func(o *Options) { o.DataToken = "data-token" })
	f.data = func() (int, bool) { return port, true }
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}

	response := f.do(t, "POST", "/app/save-file", headers, `{"from": "/api/runs/0123456789ab/export?texts=0&paths=1"}`)
	if response.StatusCode != http.StatusOK {
		t.Fatalf("%d", response.StatusCode)
	}
	if answer := savedAnswer(t, response); answer["name"] != "forge-run-0123456789ab.html" {
		t.Fatalf("saved as %v", answer)
	}
	if got, _ := os.ReadFile(filepath.Join(dir, "forge-run-0123456789ab.html")); string(got) != "<!doctype html><title>run</title>" {
		t.Fatalf("saved %q", got)
	}
	if len(asked) != 1 || asked[0] != "/api/runs/0123456789ab/export?texts=0&paths=1 data-token" {
		t.Fatalf("the data server was asked %q", asked)
	}
	for _, from := range []string{"/app/prefs", "http://example.com/api/x", "//example.com/api/x", "/api/../app/prefs", "api/runs"} {
		if response := f.do(t, "POST", "/app/save-file", headers, `{"from": "`+from+`"}`); response.StatusCode != http.StatusBadRequest {
			t.Errorf("from %q: %d, want 400", from, response.StatusCode)
		}
	}
	if response := f.do(t, "POST", "/app/save-file", headers, `{"from": "/api/runs/missing"}`); response.StatusCode != http.StatusBadGateway {
		t.Errorf("a download the data server does not have: %d", response.StatusCode)
	}
	if entries, _ := os.ReadDir(dir); len(entries) != 1 {
		t.Errorf("Downloads holds %v", entries)
	}
}

// What an extension's page hands over (a picture) is saved as its bytes are, under the same rules for its
// name, and only as bytes: a form's content types are refused.
func TestSaveBytes(t *testing.T) {
	f, dir := saveFixture(t)
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/octet-stream"}
	response := f.do(t, "POST", "/app/save-bytes?name="+url.QueryEscape("../Login page.png"), headers, "\x89PNG\x00\xff")
	if response.StatusCode != http.StatusOK {
		t.Fatalf("%d", response.StatusCode)
	}
	if answer := savedAnswer(t, response); answer["name"] != "Login page.png" {
		t.Fatalf("saved as %v", answer)
	}
	if got, _ := os.ReadFile(filepath.Join(dir, "Login page.png")); string(got) != "\x89PNG\x00\xff" {
		t.Fatalf("saved %q", got)
	}
	headers["Content-Type"] = "text/plain"
	if response := f.do(t, "POST", "/app/save-bytes?name=a.png", headers, "x"); response.StatusCode != http.StatusUnsupportedMediaType {
		t.Errorf("a text: %d", response.StatusCode)
	}
}

func TestSaveFileRefuses(t *testing.T) {
	f, _ := saveFixture(t)
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	for _, body := range []string{`{}`, `{"name": "x"}`, `{"text": "a", "from": "/api/x"}`, `not json`} {
		if response := f.do(t, "POST", "/app/save-file", headers, body); response.StatusCode != http.StatusBadRequest {
			t.Errorf("%s: %d, want 400", body, response.StatusCode)
		}
	}
	if response := f.do(t, "POST", "/app/save-file", map[string]string{"Content-Type": "application/json"}, `{"text": "a"}`); response.StatusCode != http.StatusUnauthorized {
		t.Errorf("without the token: %d", response.StatusCode)
	}
	cross := map[string]string{TokenHeader: token, "Content-Type": "application/json", "Origin": "https://evil.example"}
	if response := f.do(t, "POST", "/app/save-file", cross, `{"text": "a"}`); response.StatusCode != http.StatusForbidden {
		t.Errorf("from another page: %d", response.StatusCode)
	}
}
