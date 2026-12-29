package server

import (
	"crypto/sha256"
	"encoding/base64"
	"io"
	"os"
	"path/filepath"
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
	found := regexp.MustCompile(`(?s)^<!doctype html><!----><script>(.*?)</script><script src="[^"]+/~kit/watch\.js"></script><title>hello</title>`).FindStringSubmatch(body)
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

// What the app's script tells of the person it tells with a word, or the page could say it too. So no page may read the
// word: it is in what a frame loads, and in no answer to a request of the page's own, which the browser says of each.
func TestOnlyWhatAFrameLoadsHasTheWordOfItsScript(t *testing.T) {
	l := newExtLab(t)
	word := l.manager.HeadWord()
	if len(word) < 32 {
		t.Fatalf("the word is %q", word)
	}
	page := "GET " + l.hello.Frame + "index.html"
	if _, _, body := raw(t, l.f, page, "Sec-Fetch-Dest: iframe"); !strings.Contains(body, "<!doctype html><!--"+word+"--><script>") {
		t.Errorf("a frame's page has no word: %.90s", body)
	}
	for _, dest := range []string{"", "empty", "document", "script", "object"} {
		if _, _, body := raw(t, l.f, page, "Sec-Fetch-Dest: "+dest); strings.Contains(body, word) {
			t.Errorf("a request for %q may read the word", dest)
		}
	}
	list, _ := io.ReadAll(l.f.do(t, "GET", "/app/extensions", map[string]string{"X-Forge-Dash-Token": token}, "").Body)
	if !strings.Contains(string(list), `"heads":"`+word+`"`) {
		t.Error("the app's page does not have the word")
	}
}

// The app takes a page that never answers its question for gone, so each page has what answers it, a heavy one too: an
// extension may hold its models and pictures in its one page.
func TestAHeavyPageOfAnExtensionAnswersTheAppToo(t *testing.T) {
	l := newExtLab(t)
	heavy := "<!doctype html><title>heavy</title><!--" + strings.Repeat("x", mostSchemed) + "-->"
	if err := os.WriteFile(filepath.Join(l.dir, "heavy.html"), []byte(heavy), 0o600); err != nil {
		t.Fatal(err)
	}
	_, _, body := raw(t, l.f, "GET "+l.hello.Frame+"heavy.html")
	if !strings.HasPrefix(body, "<!doctype html><!----><script>"+watchScript+"</script>") || !strings.HasSuffix(body, "x-->") {
		t.Errorf("the page of %d bytes came as %d bytes that begin with %.80q", len(heavy), len(body), body)
	}
	if !strings.Contains(watchScript, "tell('there')") {
		t.Error("watch.js does not answer the app's question")
	}
}
