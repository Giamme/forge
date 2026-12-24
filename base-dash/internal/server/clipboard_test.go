package server

import (
	"io"
	"strings"
	"testing"
)

func TestTheClipboardTakesTextEvenReadOnly(t *testing.T) {
	var got []string
	f := newFixture(t, nil, func(o *Options) {
		o.ReadOnly = true
		o.Clipboard = func(text string) error { got = append(got, text); return nil }
	})
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	response := f.do(t, "POST", "/app/clipboard", headers, `{"text":"Make a theme: ünïcode"}`)
	if response.StatusCode != 200 || len(got) != 1 || got[0] != "Make a theme: ünïcode" {
		body, _ := io.ReadAll(response.Body)
		t.Fatalf("%d %s %q", response.StatusCode, body, got)
	}
	if response := f.do(t, "POST", "/app/clipboard", headers, `{"nope":1}`); response.StatusCode != 400 {
		t.Errorf("no text: %d", response.StatusCode)
	}
	if response := f.do(t, "POST", "/app/clipboard", headers, `{"text":"`+strings.Repeat("x", 1<<20+1)+`"}`); response.StatusCode == 200 {
		t.Errorf("too long: %d", response.StatusCode)
	}
}
