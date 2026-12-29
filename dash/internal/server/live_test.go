package server

import (
	"strings"
	"testing"
)

func TestAPageInAFrameStartsWithItsScript(t *testing.T) {
	const own = `<script src="own.js"></script>`
	for _, c := range []struct{ name, before, after string }{
		{"a whole page", "<!doctype html>\n<html lang=\"en\">\n  <head>\n    ", "<meta charset=\"utf-8\"><title>A</title></head><body><p>A</p></body></html>"},
		{"no head", "<!DOCTYPE html><html>", "<title>A</title><p>A</p>"},
		{"words alone", "", "Words, and <b>more</b>"},
		{"nothing", "", ""},
		{"a comment that names the head", "<!-- before the <head> -->\n<!doctype html>\n<head data-a=\"a > b\">", "<title>A</title>"},
		{"a mark at its start", "\uFEFF<!doctype html>", "<title>A</title>"},
		{"an element whose name starts like one", "<!doctype html>", "<header>A</header>"},
		{"attributes in every way of writing them", "<!DOCTYPE HTML>\n<HTML lang=en\n  data-a='b \"c\"' hidden >\n<head>", "<title>A</title>"},
		// A page could hide a script of its own at its start, where browsers run it first.
		{"a comment that ends at once", "<!-->", own + "<!-- --><!doctype html>"},
		{"a comment that ends at once, with one dash more", "<!--->", own + "<!-- --><!doctype html>"},
		{"a comment that ends with a mark", "<!-- a --!>", own + "<!-- --><!doctype html>"},
		{"a comment that never ends", "<!doctype html>", "<!-- " + own},
		{"a doctype with a quote", `<!doctype html ">`, own + `">`},
		{"a quote in the name of an attribute", "<!doctype html>", `<html a">` + own + `<p title=">">`},
		{"a quote in a value without quotes", "<!doctype html>", `<html a=b">` + own + `<p title=">">`},
		{"a value that is not there", "<!doctype html>", `<head a=>` + own + `<p title=">">`},
		{"an attribute right after another one", "<!doctype html>", `<html a="b"c">` + own + `<p title=">">`},
	} {
		if got, want := string(withLive([]byte(c.before+c.after))), c.before+"<script>"+liveScript+"</script>"+c.after; got != want {
			t.Errorf("%s:\n%s", c.name, strings.ReplaceAll(got, liveScript, "…"))
		}
	}
	if got, want := string(withWatch([]byte("<!doctype html>\n<html><head><title>A</title>"), "/ext/a/KEY/", "WORD")), `<!doctype html>
<html><head><!--WORD--><script>`+watchScript+`</script><script src="/ext/a/KEY/~kit/watch.js"></script><title>A</title>`; got != want {
		t.Errorf("an extension's own page:\n%s", got)
	}
	if strings.Contains(liveScript, "</") || strings.Contains(liveScript, "<!--") {
		t.Error("live.js holds what would end its element")
	}
}
