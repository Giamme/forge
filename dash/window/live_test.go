package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
)

func post(t *testing.T, port int, path, token string, body any) (int, []byte) {
	t.Helper()
	data, _ := json.Marshal(body)
	request, _ := http.NewRequest(http.MethodPost, "http://127.0.0.1:"+strconv.Itoa(port)+path, bytes.NewReader(data))
	request.Header.Set("X-Forge-Window-Token", token)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	answer, _ := io.ReadAll(response.Body)
	return response.StatusCode, answer
}

func TestAnotherOpenReachesTheWindowThatIsOpen(t *testing.T) {
	dir := t.TempDir()
	w := tryDesktop("linux")
	w.o.stateDir = dir
	stop, err := w.listen()
	if err != nil {
		t.Fatal(err)
	}
	var live Live
	data, err := os.ReadFile(filepath.Join(dir, liveFile))
	if err != nil || json.Unmarshal(data, &live) != nil || live.PID != os.Getpid() || live.Token == "" {
		t.Fatalf("window.json: %s %v", data, err)
	}
	// Windows keeps no Unix mode bits: the file sits in the user's own state folder there.
	if info, _ := os.Stat(filepath.Join(dir, liveFile)); info.Mode().Perm()&0o077 != 0 && os.PathSeparator == '/' {
		t.Errorf("window.json is readable by others: %v", info.Mode())
	}

	nonce := "0123456789abcdef0123"
	code, answer := post(t, live.Port, "/hello", live.Token, map[string]string{"nonce": nonce})
	mac := hmac.New(sha256.New, []byte(live.Token))
	mac.Write([]byte(nonce))
	var hello struct{ Proof string }
	if code != 200 || json.Unmarshal(answer, &hello) != nil || hello.Proof != hex.EncodeToString(mac.Sum(nil)) {
		t.Fatalf("hello: %d %s", code, answer)
	}
	if code, _ := post(t, live.Port, "/show", "wrong", map[string]string{"link": ""}); code != http.StatusForbidden {
		t.Errorf("a wrong token: %d", code)
	}
	if code, _ := post(t, live.Port, "/show", live.Token, map[string]string{"link": "http://evil.example/?token=x"}); code != http.StatusBadRequest {
		t.Errorf("a link that is not the app's: %d", code)
	}
	if got := w.done(); got != "" {
		t.Errorf("the window did %q for them", got)
	}
	link, _ := url.Parse("http://127.0.0.1:8766/?token=new#/runs/r1")
	t.Setenv(startupVariable, "a word")
	if !openInOther(dir, link, nil) {
		t.Fatal("it is not found")
	}
	if got := w.done(); got != "load 127.0.0.1:8766#/runs/r1 | let forward by a word | forward" {
		t.Errorf("did %q", got)
	}

	// Another program that has come to that port has no proof, and hears no link.
	heard := ""
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		words, _ := io.ReadAll(r.Body)
		heard += string(words)
		writeAnswer(w, map[string]any{"proof": "none", "pid": live.PID})
	}))
	defer other.Close()
	stop()
	if _, err := os.Stat(filepath.Join(dir, liveFile)); !os.IsNotExist(err) {
		t.Error("window.json stayed after the window closed")
	}
	at, _ := url.Parse(other.URL)
	for port, talks := range map[int]bool{live.Port: false, number(t, at.Port()): true} {
		if err := writeJSON(filepath.Join(dir, liveFile), Live{PID: live.PID, Port: port, Token: live.Token}); err != nil {
			t.Fatal(err)
		}
		heard = ""
		if openInOther(dir, link, nil) || (heard != "") != talks || strings.Contains(heard, "token") {
			t.Errorf("a window that is gone was asked at port %d, which heard %q", port, heard)
		}
	}
}

func number(t *testing.T, s string) int {
	t.Helper()
	n, err := strconv.Atoi(s)
	if err != nil {
		t.Fatal(err)
	}
	return n
}

// What the person is at stays: another open brings the window forward, and loads the app's page only when it is not there.
func TestAnotherOpenLeavesThePageAsItIs(t *testing.T) {
	const goes = `location.href.startsWith("http://127.0.0.1:1/") && (location.hash = "/runs/r1"); | forward`
	for link, want := range map[string]struct{ loading, there string }{
		"http://127.0.0.1:1/?token=old":                                   {"forward", "forward"},
		"http://127.0.0.1:1/?token=old#/runs/r1":                          {"load 127.0.0.1:1#/runs/r1 | forward", goes},
		"http://127.0.0.1:1/?token=new":                                   {"load 127.0.0.1:1 | forward", "load 127.0.0.1:1 | forward"},
		"http://127.0.0.1:2/?token=old":                                   {"load 127.0.0.1:2 | forward", "load 127.0.0.1:2 | forward"},
		"http://127.0.0.1:1/?token=old&extensions=off#/extensions/manage": {"load 127.0.0.1:1#/extensions/manage | forward", "load 127.0.0.1:1#/extensions/manage | forward"},
	} {
		at, err := parseLink(link)
		if err != nil {
			t.Fatal(err)
		}
		w := tryDesktop("linux")
		w.takeOpen(at, "", nil)
		if got := w.done(); got != want.loading {
			t.Errorf("%s, while the page is on its way: did %q", link, got)
		}
		w.was.Store(true)
		w.takeOpen(at, "", nil)
		if got := w.done(); got != want.there {
			t.Errorf("%s: did %q", link, got)
		}
	}
}

// Whoever presses the icon wants the app, one that has stopped too.
func TestAPressOnTheIconIsAnotherOpen(t *testing.T) {
	w := tryDesktop("linux")
	w.starter = fakeStarter(t, "opens")
	w.takeOpen(nil, "a word", nil)
	w.waitFor(t, "let forward by a word", "forward", "load 127.0.0.1:8766")

	w = tryDesktop("linux")
	w.up = make(chan struct{})
	w.takeOpen(nil, "a word", nil)
	if got := w.done(); got != "" {
		t.Errorf("a window that is about to come up did %q", got)
	}
}

// A folder that is let go of on the icon starts a second program too, and opens in the window that is there.
func TestAnotherOpenBringsItsFolders(t *testing.T) {
	dir := t.TempDir()
	w := tryDesktop("linux")
	w.starter = fakeStarter(t, "opens")
	w.o.stateDir = dir
	stop, err := w.listen()
	if err != nil {
		t.Fatal(err)
	}
	defer stop()
	if !openInOther(dir, nil, []string{"/work/shop", "/work/my notes"}) {
		t.Fatal("it is not found")
	}
	w.waitFor(t, "forward", "load 127.0.0.1:8766#/projects/my-notes")
}

// Two presses on the icon, one right after the other, start two programs, and open one window.
func TestTwoPressesOpenOneWindow(t *testing.T) {
	dir := t.TempDir()
	var windows, others atomic.Int32
	var all sync.WaitGroup
	for range 8 {
		all.Go(func() {
			letIn := alone(dir)
			defer letIn()
			if openInOther(dir, nil, nil) {
				others.Add(1)
				return
			}
			windows.Add(1)
			w := tryDesktop("linux")
			w.o.stateDir = dir
			stop, err := w.listen()
			if err != nil {
				t.Error(err)
				return
			}
			t.Cleanup(stop)
		})
	}
	all.Wait()
	if windows.Load() != 1 || others.Load() != 7 {
		t.Errorf("%d windows, and %d presses came to an open one", windows.Load(), others.Load())
	}
}
