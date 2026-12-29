package browser

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"testing"
)

// fakeWindow answers as window/live.go does; honest false gives a wrong proof.
func fakeWindow(t *testing.T, honest bool, got *[]string) (port int, token string) {
	t.Helper()
	token = "window-token-0123456789"
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /hello", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Nonce string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		key := token
		if !honest {
			key = "another"
		}
		mac := hmac.New(sha256.New, []byte(key))
		mac.Write([]byte(body.Nonce))
		_ = json.NewEncoder(w).Encode(map[string]string{"proof": hex.EncodeToString(mac.Sum(nil))})
	})
	mux.HandleFunc("POST /show", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Link string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		*got = append(*got, r.Header.Get("X-Forge-Window-Token")+" "+body.Link)
		_ = json.NewEncoder(w).Encode(map[string]int{"pid": os.Getpid()})
	})
	server := &http.Server{Handler: mux}
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() { _ = server.Close() })
	return listener.Addr().(*net.TCPAddr).Port, token
}

func writeLive(t *testing.T, dir string, pid, port int, token string) {
	t.Helper()
	data, _ := json.Marshal(map[string]any{"pid": pid, "port": port, "token": token})
	if err := os.WriteFile(filepath.Join(dir, LiveWindow), data, 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestASecondOpenBringsTheOpenWindowForward(t *testing.T) {
	var got []string
	port, token := fakeWindow(t, true, &got)
	dir := t.TempDir()
	if ShowOpen(dir, "http://127.0.0.1:1/?token=x") {
		t.Fatal("no window file, and yet a window was shown")
	}
	writeLive(t, dir, os.Getpid(), port, token)
	link := "http://127.0.0.1:8766/?token=new#/runs/r1"
	if !ShowOpen(dir, link) {
		t.Fatal("the open window was not asked")
	}
	if len(got) != 1 || got[0] != token+" "+link {
		t.Fatalf("the window got %q", got)
	}
}

func TestTheLinkGoesOnlyToTheWindowThatProvesItself(t *testing.T) {
	var got []string
	port, token := fakeWindow(t, false, &got)
	dir := t.TempDir()
	writeLive(t, dir, os.Getpid(), port, token)
	if ShowOpen(dir, "http://127.0.0.1:8766/?token=secret") || len(got) != 0 {
		t.Fatalf("a program without the window's token got the link: %q", got)
	}
	// a pid that is gone: the file is stale, nothing is asked
	var honest []string
	port, token = fakeWindow(t, true, &honest)
	writeLive(t, dir, 1<<30, port, token)
	if ShowOpen(dir, "http://127.0.0.1:8766/?token=secret") || len(honest) != 0 {
		t.Fatal("a window file of a process that is gone was believed")
	}
}
