package launcher

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// A command line can be read by every user of the machine: the browser gets a page that only this user
// can read, never the link with the token.
func TestTheBrowserGetsAPrivatePageNotTheLink(t *testing.T) {
	dir := t.TempDir()
	saw := filepath.Join(dir, "browser-args")
	browser := filepath.Join(dir, "browser")
	script := "#!/bin/sh\nprintf '%s\\n' \"$@\" > " + saw + ".tmp && mv " + saw + ".tmp " + saw + "\n"
	if err := os.WriteFile(browser, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("BROWSER", browser)
	state := filepath.Join(dir, "state")
	if err := os.Mkdir(state, 0o700); err != nil {
		t.Fatal(err)
	}
	const link = "http://127.0.0.1:8766/?token=secret-token-value#/runs/0123456789ab"
	if err := OpenBrowser(state, link); err != nil {
		t.Fatal(err)
	}
	var args []byte
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
		if data, err := os.ReadFile(saw); err == nil {
			args = data
			break
		}
	}
	page := filepath.Join(state, "open.html")
	if got := strings.TrimSpace(string(args)); got != "file://"+page {
		t.Fatalf("the browser was given %q, want the page %q", got, "file://"+page)
	}
	info, err := os.Stat(page)
	if err != nil {
		t.Fatal(err)
	}
	if mode := info.Mode().Perm(); mode != 0o600 {
		t.Errorf("the page is %o, want 600", mode)
	}
	body, _ := os.ReadFile(page)
	// html/template writes the link's & and # as they are in an attribute, and the token as it is.
	if !strings.Contains(string(body), `http-equiv="refresh"`) || !strings.Contains(string(body), "token=secret-token-value") {
		t.Errorf("the page: %s", body)
	}
}
