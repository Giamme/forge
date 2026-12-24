package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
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

func TestASecondOpenReachesTheWindowThatIsOpen(t *testing.T) {
	dir := t.TempDir()
	var shown []string
	d := &desktop{o: options{stateDir: dir}, stderr: io.Discard}
	d.forward = func(link *url.URL) {
		if link == nil {
			shown = append(shown, "")
		} else {
			shown = append(shown, link.String())
		}
	}
	stop, err := d.listen()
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
	link := "http://127.0.0.1:8766/?token=new#/runs/r1"
	if code, answer := post(t, live.Port, "/show", live.Token, map[string]string{"link": link}); code != 200 {
		t.Fatalf("show: %d %s", code, answer)
	}
	if len(shown) != 1 || shown[0] != link {
		t.Fatalf("shown %q", shown)
	}
	stop()
	if _, err := os.Stat(filepath.Join(dir, liveFile)); !os.IsNotExist(err) {
		t.Error("window.json stayed after the window closed")
	}
}
