package extensions

import (
	"strings"
	"testing"
	"testing/fstest"
)

// Every refusal the broker keeps for an extension's author says what is wrong and how to fix it, and
// where the manifest decides it when it does. Those a page's literal call would meet, the check finds
// in the code beforehand, in the same words.
func TestEveryRefusalIsAProblemWithAFix(t *testing.T) {
	toolPath(t)
	l := newLab(t, nil)
	refusing := strings.Replace(acting, `"permissions": {"programs": ["forge-test-tool"]},`,
		`"permissions": {"programs": ["forge-test-tool"], "runs": "control", "controls": ["control.answer"], "hosts": ["api.example.com"]},
  "secrets": {"token": {"title": "Token", "header": "Authorization", "hosts": ["api.example.com"]}},`, 1)
	e := l.on("acting", refusing, "index.html")
	plainOne := l.on("plain", plain, "index.html")
	cases := []struct {
		name, key, method, params string
		problem, field            string
		literal                   string // a line of a page that the check finds, or ""
	}{
		{"no such method", e.Key, "nope.nope", `{}`, `there is no method "nope.nope"`, "", ""},
		{"no permission", plainOne.Key, "runs.list", `{}`, "needs the permission runs", "/permissions/runs", ""},
		{"params not an object", e.Key, "store.get", `[1]`, "", "", ""},
		{"no such action", e.Key, "act", `{"name": "deploy"}`, `there is no action "deploy"`, "/actions", `forge.act('deploy')`},
		{"undeclared field", e.Key, "act", `{"name": "echo", "fields": {"word": "a", "n": "1", "colour": "red"}}`, `echo has no field "colour"`, "/actions/echo/fields", `forge.act('echo', {word: 'a', n: 1, colour: 'red'})`},
		{"missing field", e.Key, "act", `{"name": "echo", "fields": {"word": "a"}}`, "echo needs the field n", "/actions/echo/fields", ""},
		{"pattern", e.Key, "act", `{"name": "echo", "fields": {"word": "a", "n": "x"}}`, "the field n does not match its pattern", "/actions/echo/fields/n/pattern", ""},
		{"leading dash", e.Key, "act", `{"name": "echo", "fields": {"word": "-rf", "n": "1"}}`, "may not start with -", "/actions/echo/fields/word/pattern", ""},
		{"host off the list", e.Key, "net.fetch", `{"url": "https://evil.example.com/x"}`, "evil.example.com is not one of the hosts", "/permissions/hosts", `forge.net.fetch({url: 'https://evil.example.com/x'})`},
		{"http", e.Key, "net.fetch", `{"url": "http://api.example.com/x"}`, "over https only", "/permissions/hosts", ""},
		{"no such secret", e.Key, "net.fetch", `{"url": "https://api.example.com/x", "secret": "key"}`, `there is no secret "key"`, "/secrets", `forge.net.fetch({url: 'https://api.example.com/x', secret: 'key'})`},
		{"secret's header", e.Key, "net.fetch", `{"url": "https://api.example.com/x", "secret": "token", "headers": {"Authorization": "x"}}`, "fills the header Authorization", "", ""},
		{"control off the list", e.Key, "runs.control", `{"kind": "control.stop", "run": "r1"}`, "control.stop is not on the extension's controls list", "/permissions/controls", `forge.runs.control({kind: 'control.stop', run})`},
		{"not a control", e.Key, "runs.control", `{"kind": "runs.rm", "run": "r1"}`, `"runs.rm" is not a command`, "/permissions/controls", ""},
		{"store key", e.Key, "store.set", `{"key": "", "value": 1}`, "", "", ""},
	}
	for _, c := range cases {
		if _, err := l.call(c.key, c.method, c.params); err == nil {
			t.Errorf("%s: not refused", c.name)
			continue
		}
		found := false
		for _, p := range l.one(c.key, "").Runtime {
			if p.Method != c.method || !strings.Contains(p.Problem, c.problem) {
				continue
			}
			found = true
			if p.Fix == "" || p.Problem == "" {
				t.Errorf("%s: kept without a fix: %+v", c.name, p)
			}
			if c.field != "" && (p.File != ManifestName || p.Field != c.field) {
				t.Errorf("%s: at %s %s, want %s", c.name, p.File, p.Field, c.field)
			}
		}
		if !found {
			t.Errorf("%s: no runtime problem with %q in %+v", c.name, c.problem, l.one(c.key, "").Runtime)
		}
		if c.literal == "" {
			continue
		}
		m, _ := Check(fstest.MapFS{ManifestName: {Data: []byte(refusing)}, "index.html": {Data: []byte("<!doctype html>")}}, "")
		warnings := Warnings(fstest.MapFS{"main.js": {Data: []byte(c.literal + "\n")}}, m)
		said := false
		for _, w := range warnings {
			if w.File == "main.js" && w.Line == 1 && strings.Contains(w.Problem, c.problem) && w.Fix != "" {
				said = true
			}
		}
		if !said {
			t.Errorf("%s: the check does not find %q in %q: %+v", c.name, c.problem, c.literal, warnings)
		}
	}
}

// A page's own refusals (busy, too large, no click) are kept with a fix too.
func TestThePagesRefusalsHaveAFix(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	for _, kind := range []string{KindBusy, KindTooLarge, KindInvalid, KindPermission} {
		l.m.Report(e.Key, "ui.copy", kind, "refused as "+kind)
	}
	for _, p := range l.one(e.Key, "").Runtime {
		if p.Fix == "" {
			t.Errorf("no fix: %+v", p)
		}
	}
}
