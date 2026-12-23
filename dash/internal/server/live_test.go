package server

import (
	"strings"
	"testing"
)

func TestAPageInAFrameStartsWithItsScript(t *testing.T) {
	for _, c := range []struct{ name, before, after string }{
		{"a whole page", "<!doctype html>\n<html lang=\"en\">\n  <head>\n    ", "<meta charset=\"utf-8\"><title>A</title></head><body><p>A</p></body></html>"},
		{"no head", "<!DOCTYPE html><html>", "<title>A</title><p>A</p>"},
		{"words alone", "", "Words, and <b>more</b>"},
		{"nothing", "", ""},
		{"a comment that names the head", "<!-- before the <head> -->\n<!doctype html>\n<head data-a=\"a > b\">", "<title>A</title>"},
		{"a mark at its start", "\uFEFF<!doctype html>", "<title>A</title>"},
		{"an element whose name starts like one", "<!doctype html>", "<header>A</header>"},
	} {
		if got, want := string(withLive([]byte(c.before+c.after))), c.before+"<script>"+liveScript+"</script>"+c.after; got != want {
			t.Errorf("%s:\n%s", c.name, strings.ReplaceAll(got, liveScript, "…"))
		}
	}
	if got, want := string(withWatch([]byte("<!doctype html>\n<html><head><title>A</title>"), "/ext/a/KEY/")), `<!doctype html>
<html><head><script>` + watchScript + `</script><script src="/ext/a/KEY/~kit/watch.js"></script><title>A</title>`; got != want {
		t.Errorf("an extension's own page:\n%s", got)
	}
	if strings.Contains(liveScript, "</") || strings.Contains(liveScript, "<!--") {
		t.Error("live.js holds what would end its element")
	}
}
