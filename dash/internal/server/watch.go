package server

import (
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
)

// A page of an extension can come without a file of it, or not at all, although the app runs: a browser drops what it
// asks for while the computer's network changes. The app's page cannot see that, since the frame's origin is opaque,
// and would show an empty panel for good. The script in watch.js has each page say, with window.parent.postMessage:
//
//	{forge: 'here'}                 it came, with a channel on which it tells of each press in it
//	{forge: 'lost', file, sheet}    a script it starts with, or a stylesheet, did not
//	{forge: 'there'}                it is still there: the answer to {forge: 'there?'}
//
// and the app's page loads it again (web/src/workbench/whole-page.ts, pulse.ts). The presses are for web/src/lib/frame-input.ts.

//go:embed watch.js
var watchScript string

// watchSource lets the script run, in the policy of a page that otherwise runs only its own files.
var watchSource = func() string {
	sum := sha256.Sum256([]byte(watchScript))
	return "'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) + "'"
}()

// withWatch puts the script at the head of an extension's own page, which is under base, and after it the kit's watch.js:
// when the page came whole and still does not run, that one tells the app why.
func withWatch(page []byte, base string) []byte {
	return atHead(page, "<script>"+watchScript+`</script><script src="`+base+`~kit/watch.js"></script>`)
}
