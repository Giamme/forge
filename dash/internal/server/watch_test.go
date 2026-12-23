package server

import (
	"crypto/sha256"
	"encoding/base64"
	"regexp"
	"strings"
	"testing"
)

// A page of an extension says that it came, and what of it did not: its first script does, and its policy names that
// one script by its hash, since it runs no other that is written in it.
func TestAPageOfAnExtensionTellsWhatOfItDidNotCome(t *testing.T) {
	l := newExtLab(t)
	_, headers, body := raw(t, l.f, "GET "+l.hello.Frame+"index.html")
	// The kit's watch.js comes after it, which says why a page that came does not run.
	found := regexp.MustCompile(`(?s)^<!doctype html><script>(.*?)</script><script src="[^"]+/~kit/watch\.js"></script><title>hello</title>`).FindStringSubmatch(body)
	if found == nil || !strings.Contains(found[1], "tell('here')") {
		t.Fatalf("the page: %s", body)
	}
	sum := sha256.Sum256([]byte(found[1]))
	if csp, want := headers.Get("Content-Security-Policy"), "'sha256-"+base64.StdEncoding.EncodeToString(sum[:])+"'"; !strings.Contains(csp, want) {
		t.Errorf("the policy does not let it run, want %s: %s", want, csp)
	}
	// Nothing else of it changes.
	if _, _, script := raw(t, l.f, "GET "+l.hello.Frame+"app.js"); script != `import { connect } from './~kit/forge-kit.js'` {
		t.Errorf("a script of it: %s", script)
	}
	if strings.Contains(watchScript, "</") || strings.Contains(watchScript, "<!--") {
		t.Error("watch.js holds what would end its element")
	}
}
