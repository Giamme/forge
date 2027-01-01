package server

import (
	"context"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/Giamme/forge/dash/internal/command"
)

func TestTheLookAtAProjectsPagesIsServed(t *testing.T) {
	looks := t.TempDir()
	own := filepath.Join(looks, "1a2b3c4d")
	for path, text := range map[string]string{
		filepath.Join(looks, "secret.png"):             "not of a project",
		filepath.Join(own, "index-1280.png"):           "\x89PNG\r\n\x1a\n",
		filepath.Join(own, "look.log"):                 "one\ntwo\nthree\n",
		filepath.Join(own, "index.json"):               "{}",
		filepath.Join(own, "folder.png", "inside.png"): "x",
	} {
		if err := errors.Join(os.MkdirAll(filepath.Dir(path), 0o700), os.WriteFile(path, []byte(text), 0o600)); err != nil {
			t.Fatal(err)
		}
	}
	linked := os.Symlink(filepath.Join(looks, "secret.png"), filepath.Join(own, "link.png")) == nil // not every Windows makes one
	f := newFixture(t, nil, func(o *Options) {
		o.Looks = looks
		o.Screens = func(_ context.Context, project string) (any, error) {
			if project != "1a2b3c4d" {
				return nil, command.ErrNoProject
			}
			return map[string]any{"by": "files"}, nil
		}
	})
	headers := map[string]string{TokenHeader: token}
	get := func(path string, more map[string]string) (int, http.Header, string) {
		for name, value := range headers {
			if more == nil {
				more = map[string]string{}
			}
			more[name] = value
		}
		response := f.do(t, "GET", path, more, "")
		body, _ := io.ReadAll(response.Body)
		return response.StatusCode, response.Header, string(body)
	}

	if status, _, body := get("/app/screens?project=1a2b3c4d", nil); status != 200 || body != `{"by":"files"}` {
		t.Errorf("a project's state: %d %q", status, body)
	}
	if status, _, _ := get("/app/screens?project=ffffffff", nil); status != 404 {
		t.Errorf("a project that forge does not list: %d", status)
	}
	const at = "/app/screens/1a2b3c4d/look/"
	status, header, body := get(at+"index-1280.png", nil)
	if status != 200 || body != "\x89PNG\r\n\x1a\n" || header.Get("Content-Type") != "image/png" || header.Get("Cache-Control") != "no-store" {
		t.Errorf("a picture: %d %q %v", status, body, header)
	}
	// Of what the server said the page needs the end alone.
	status, header, body = get(at+"look.log", map[string]string{"Range": "bytes=-6"})
	if status != 206 || body != "three\n" || header.Get("Content-Type") != "text/plain; charset=utf-8" || header.Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("the end of the log: %d %q %v", status, body, header)
	}
	refused := []string{at + "gone.png", at + "index.json", at + "folder.png", at + "..%2Fsecret.png", at + ".png",
		"/app/screens/deadbeef/look/index-1280.png", "/app/screens/..%2F1a2b3c4d/look/index-1280.png", "/app/screens/1a2b3c4/look/index-1280.png"}
	if linked {
		refused = append(refused, at+"link.png")
	}
	for _, path := range refused {
		if status, _, _ := get(path, nil); status != 404 {
			t.Errorf("%s: %d", path, status)
		}
	}
	if response := f.do(t, "GET", at+"index-1280.png", nil, ""); response.StatusCode != 401 && response.StatusCode != 403 {
		t.Errorf("without the token: %d", response.StatusCode)
	}
}
