package server

import (
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"net/http"
)

// A page of an extension can come without a file of it, or not at all, although the app runs: a browser drops what it
// asks for while the computer's network changes. The app's page cannot see that, since the frame's origin is opaque,
// and would show an empty panel for good. The script in watch.js has each page say, with window.parent.postMessage:
//
//	{forge: 'here'}                 it came
//	{forge: 'lost', file, sheet}    a script it starts with, or a stylesheet, did not
//	{forge: 'there'}                it is still there: the answer to {forge: 'there?'}
//	{forge: 'head', word, what}     a press or a key in it, or its window got the keys or lost them
//
// and the app's page loads it again (web/src/workbench/whole-page.ts, pulse.ts). The last is for web/src/lib/frame-heads.ts,
// and the word is what the page itself cannot say it with: only the script has it, which runs before any of the page's.

//go:embed watch.js
var watchScript string

// watchSource lets the script run, in the policy of a page that otherwise runs only its own files.
var watchSource = func() string {
	sum := sha256.Sum256([]byte(watchScript))
	return "'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) + "'"
}()

// withWatch puts the script at the head of an extension's own page, which is under base, with its word, if it gets one, in
// a comment before it, and after it the kit's watch.js: when the page came whole and still does not run, that one tells
// the app why.
func withWatch(page []byte, base, word string) []byte {
	return atHead(page, "<!--"+word+"--><script>"+watchScript+`</script><script src="`+base+`~kit/watch.js"></script>`)
}

// headWord is the word for the script of the page that r asks for: only a frame's page gets it. A page may ask for itself
// as well, and read the answer. Which of the two it is says the browser, in a header that no script can set.
func (s *Server) headWord(r *http.Request) string {
	if r.Header.Get("Sec-Fetch-Dest") != "iframe" {
		return ""
	}
	return s.opts.Extensions.HeadWord()
}
