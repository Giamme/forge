package extensions

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"context"
	"crypto/x509"
	"net/netip"
)

// modelLab serves a model's file from models.example.com, breaking off as the test says.
type modelLab struct {
	*lab
	weights []byte
	sum     string
	mu      sync.Mutex
	ranges  []string
	serve   func(w http.ResponseWriter, r *http.Request, body []byte) bool // true: it answered
}

func newModelLab(t *testing.T) *modelLab {
	t.Helper()
	l := &modelLab{weights: bytes.Repeat([]byte("forge weights. "), 60_000)}
	sum := sha256.Sum256(l.weights)
	l.sum = hex.EncodeToString(sum[:])
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		l.mu.Lock()
		l.ranges = append(l.ranges, r.Header.Get("Range"))
		serve := l.serve
		l.mu.Unlock()
		if serve != nil && serve(w, r, l.weights) {
			return
		}
		http.ServeContent(w, r, "weights.onnx", time.Time{}, bytes.NewReader(l.weights))
	}))
	t.Cleanup(srv.Close)
	addr, _ := url.Parse(srv.URL)
	roots := x509.NewCertPool()
	roots.AddCert(srv.Certificate())
	here := netip.MustParseAddr("127.0.0.1")
	l.lab = newLab(t, nil)
	l.m.net = netConfig{
		resolve: func(_ context.Context, host string) ([]netip.Addr, error) {
			if host == "local.example.com" {
				return []netip.Addr{netip.MustParseAddr("127.0.0.2")}, nil
			}
			return []netip.Addr{here}, nil
		},
		allowed: func(a netip.Addr) bool { return a == here || PublicAddress(a) },
		proxy:   func(*http.Request) (*url.URL, error) { return nil, nil },
		roots:   roots,
		port:    addr.Port(),
	}
	l.m.models = newModelStore(t.TempDir(), func() netConfig { return l.m.net }, func() {})
	l.m.models.retry = time.Millisecond
	l.m.models.idle = 300 * time.Millisecond
	return l
}

func (l *modelLab) manifest(id, address string) string {
	return fmt.Sprintf(`{"forge_dash_extension": 1, "id": %q, "name": "Speaks", "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
	  "models": [{"id": "voice", "title": "Voice", "license": "Apache-2.0", "files": [
	    {"path": "config.json"}, {"path": "onnx/weights.onnx", "url": %q, "size": %d, "sha256": %q}]}]}`, id, address, len(l.weights), l.sum)
}

func (l *modelLab) wait(key, state string) ModelState {
	l.t.Helper()
	end := time.Now().Add(10 * time.Second)
	for {
		for _, m := range l.m.Models() {
			if m.Extension == key && m.State == state {
				return m
			}
		}
		if time.Now().After(end) {
			l.t.Fatalf("not %s: %+v", state, l.m.Models())
		}
		time.Sleep(2 * time.Millisecond)
	}
}

func TestAModelIsFetchedOnceAndServed(t *testing.T) {
	l := newModelLab(t)
	e := l.on("speaks", l.manifest("speaks", "https://models.example.com/weights.onnx"), "index.html", "config.json")
	if m := l.wait(e.Key, ModelMissing); m.Size != int64(len(l.weights)) || m.Have != 0 || len(m.Files) != 2 {
		t.Fatalf("before: %+v", m)
	}
	if _, _, err := l.m.OpenModelFile(e, "voice", "onnx/weights.onnx"); err == nil {
		t.Fatal("a file that is not here was opened")
	}
	if err := l.m.GetModel(e.Key, "voice"); err != nil {
		t.Fatal(err)
	}
	l.wait(e.Key, ModelReady)
	for name, want := range map[string][]byte{"onnx/weights.onnx": l.weights, "config.json": []byte("x")} {
		file, _, err := l.m.OpenModelFile(e, "voice", name)
		if err != nil {
			t.Fatal(err)
		}
		got, _ := io.ReadAll(file)
		file.Close()
		if name != "config.json" && !bytes.Equal(got, want) {
			t.Fatalf("%s: %d bytes", name, len(got))
		}
	}
	for _, name := range []string{"weights.onnx", "../config.json", "index.html"} {
		if _, _, err := l.m.OpenModelFile(e, "voice", name); err == nil {
			t.Fatalf("%s is none of the model's files", name)
		}
	}
	// A second extension with the same weights has them at once, and removing one's copy keeps them.
	other := l.on("sings", l.manifest("sings", "https://other.example.com/same.onnx"), "index.html", "config.json")
	l.wait(other.Key, ModelReady)
	if err := l.m.RemoveModel(e.Key, "voice"); err != nil {
		t.Fatal(err)
	}
	l.wait(other.Key, ModelReady)
	if err := l.m.Remove(e.Key); err != nil {
		t.Fatal(err)
	}
	if err := l.m.RemoveModel(other.Key, "voice"); err != nil {
		t.Fatal(err)
	}
	l.wait(other.Key, ModelMissing)
}

func TestADownloadGoesOnWhereItStopped(t *testing.T) {
	l := newModelLab(t)
	half := len(l.weights) / 2
	broke := 0
	l.serve = func(w http.ResponseWriter, r *http.Request, body []byte) bool {
		if broke++; broke > 1 {
			return false
		}
		w.Header().Set("Content-Length", fmt.Sprint(len(body)))
		_, _ = w.Write(body[:half])
		panic(http.ErrAbortHandler)
	}
	e := l.on("speaks", l.manifest("speaks", "https://models.example.com/weights.onnx"), "index.html", "config.json")
	if err := l.m.GetModel(e.Key, "voice"); err != nil {
		t.Fatal(err)
	}
	l.wait(e.Key, ModelReady)
	if len(l.ranges) != 2 || l.ranges[0] != "" || !strings.HasPrefix(l.ranges[1], "bytes=") || l.ranges[1] == "bytes=0-" {
		t.Fatalf("the ranges asked for: %q", l.ranges)
	}
}

func TestAPausedDownloadKeepsWhatCame(t *testing.T) {
	l := newModelLab(t)
	half := len(l.weights) / 2
	hold := make(chan struct{})
	l.serve = func(w http.ResponseWriter, r *http.Request, body []byte) bool {
		if r.Header.Get("Range") != "" {
			return false
		}
		w.Header().Set("Content-Length", fmt.Sprint(len(body)))
		_, _ = w.Write(body[:half])
		w.(http.Flusher).Flush()
		<-hold
		return true
	}
	l.m.models.idle = time.Minute
	e := l.on("speaks", l.manifest("speaks", "https://models.example.com/weights.onnx"), "index.html", "config.json")
	if err := l.m.GetModel(e.Key, "voice"); err != nil {
		t.Fatal(err)
	}
	for l.wait(e.Key, ModelGetting).Have < int64(half) {
		time.Sleep(time.Millisecond)
	}
	if err := l.m.PauseModel(e.Key, "voice"); err != nil {
		t.Fatal(err)
	}
	close(hold)
	if m := l.wait(e.Key, ModelPaused); m.Have != int64(half) {
		t.Fatalf("paused with %d of %d", m.Have, half)
	}
	if err := l.m.GetModel(e.Key, "voice"); err != nil {
		t.Fatal(err)
	}
	l.wait(e.Key, ModelReady)
}

func TestAnotherFileIsThrownAway(t *testing.T) {
	l := newModelLab(t)
	l.serve = func(w http.ResponseWriter, r *http.Request, body []byte) bool {
		_, _ = w.Write(bytes.Repeat([]byte("z"), len(body)))
		return true
	}
	e := l.on("speaks", l.manifest("speaks", "https://models.example.com/weights.onnx"), "index.html", "config.json")
	if err := l.m.GetModel(e.Key, "voice"); err != nil {
		t.Fatal(err)
	}
	if m := l.wait(e.Key, ModelFailed); !strings.Contains(m.Problem, "onnx/weights.onnx: what came is not the file the extension names") || m.Have != 0 {
		t.Fatalf("another file: %+v", m)
	}
	if entries, _ := os.ReadDir(l.m.models.dir); len(entries) != 0 {
		t.Fatalf("something of it stayed: %v", entries)
	}
}

func TestAModelComesFromAPublicAddressOnly(t *testing.T) {
	l := newModelLab(t)
	l.serve = func(w http.ResponseWriter, r *http.Request, _ []byte) bool {
		switch r.URL.Path {
		case "/moved":
			http.Redirect(w, r, "https://cdn.example.com/weights.onnx", http.StatusFound)
		case "/inside":
			http.Redirect(w, r, "https://local.example.com/weights.onnx", http.StatusFound)
		case "/plain":
			http.Redirect(w, r, "http://models.example.com/weights.onnx", http.StatusFound)
		case "/gone":
			http.NotFound(w, r)
		default:
			return false
		}
		return true
	}
	for path, want := range map[string]string{
		"/inside": "local.example.com leads to 127.0.0.2", "/plain": "which is not https", "/gone": "models.example.com answered 404 Not Found",
	} {
		id := "speaks" + strings.TrimPrefix(path, "/")
		e := l.on(id, l.manifest(id, "https://models.example.com"+path), "index.html", "config.json")
		if err := l.m.GetModel(e.Key, "voice"); err != nil {
			t.Fatal(err)
		}
		if m := l.wait(e.Key, ModelFailed); !strings.Contains(m.Problem, want) {
			t.Fatalf("%s: %q, want %q", path, m.Problem, want)
		}
	}
	e := l.on("moved", l.manifest("moved", "https://models.example.com/moved"), "index.html", "config.json")
	if err := l.m.GetModel(e.Key, "voice"); err != nil {
		t.Fatal(err)
	}
	l.wait(e.Key, ModelReady)
}

func TestWhatNoExtensionNamesIsUnused(t *testing.T) {
	l := newModelLab(t)
	e := l.on("speaks", l.manifest("speaks", "https://models.example.com/weights.onnx"), "index.html", "config.json")
	if err := l.m.GetModel(e.Key, "voice"); err != nil {
		t.Fatal(err)
	}
	l.wait(e.Key, ModelReady)
	if n, _ := l.m.UnusedModels(); n != 0 {
		t.Fatalf("%d unused while the extension is here", n)
	}
	if err := l.m.Remove(e.Key); err != nil {
		t.Fatal(err)
	}
	if n, size := l.m.UnusedModels(); n != 1 || size != int64(len(l.weights)) {
		t.Fatalf("%d unused, %d bytes", n, size)
	}
	if err := l.m.RemoveUnusedModels(); err != nil {
		t.Fatal(err)
	}
	if n, _ := l.m.UnusedModels(); n != 0 {
		t.Fatalf("%d unused after they were removed", n)
	}
}
