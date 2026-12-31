package extensions

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
)

const own = "built-in:github"

// comesWith is an extension of the app's own, as one version of forge has it.
func comesWith(manifest string) fstest.MapFS {
	files := fstest.MapFS{"github/" + ManifestName: {Data: []byte(manifest)}}
	for _, name := range goodFiles {
		files["github/"+name] = &fstest.MapFile{Data: []byte("<!doctype html>")}
	}
	return files
}

// updated is the lab's app after an update of forge, which brings its extension in another version.
func (l *lab) updated(manifest string) Extension {
	l.t.Helper()
	opts := l.m.opts
	opts.BuiltIn = comesWith(manifest)
	m, note := Open(opts)
	if note != "" {
		l.t.Fatal(note)
	}
	l.t.Cleanup(m.Close)
	l.m = m
	e := l.one(own, "")
	if len(e.Problems) > 0 {
		l.t.Fatalf("the new version has problems: %+v", e.Problems)
	}
	return e
}

// allowed is a lab whose user accepted the card of the app's own extension.
func allowed(t *testing.T, manifest string) *lab {
	t.Helper()
	l := newLab(t, comesWith(manifest))
	if e, err := l.m.Allow(own, "", l.one(own, "").Digest); err != nil || !e.On() {
		t.Fatalf("allow: %v, %+v", err, e)
	}
	return l
}

// What nearly every version of forge changes in its own extensions: words, a tool, a command, a panel.
func nextVersion(manifest string) string {
	return strings.NewReplacer(`"background"`, withTools, `"title": "Comment"`, `"title": "Write a comment"`, `"--json", "title"`, `"--json", "title,body"`,
		`"actions": {`, `"actions": {"list": {"title": "List them", "run": ["gh", "pr", "list"]},`,
		`"title": "Show the pull request"}]`, `"title": "Open the pull request"}]`,
		`"home": "right"`, `"role": "tool", "scope": "project"`).Replace(manifest)
}

func TestAnUpdateOfForgeLeavesItsOwnExtensionsOn(t *testing.T) {
	l := allowed(t, good)
	first := l.one(own, "")
	e := l.updated(nextVersion(good))
	if e.Digest == first.Digest || !e.On() || !e.FilesChanged || e.Frame == "" {
		t.Fatalf("after the update: %s, files changed %v, frame %q", e.State, e.FilesChanged, e.Frame)
	}
	if !strings.Contains(string(e.Asks), "Write a comment") || strings.Contains(string(e.Allowed), "Write a comment") || len(l.m.Tools("")) != 2 {
		t.Fatalf("what is new is not told: asks %s, allowed %s", e.Asks, e.Allowed)
	}
	// It goes off and on as ever, and stays off over an update.
	if e, err := l.m.SetOn(own, "", false); err != nil || e.State != StateOff {
		t.Fatalf("off: %v %s", err, e.State)
	}
	if e = l.updated(good); e.State != StateOff || e.Allowed != nil {
		t.Fatalf("one that was off after an update: %s, allowed %s", e.State, e.Allowed)
	}
	l.updated(nextVersion(good))
	if e, err := l.m.SetOn(own, "", true); err != nil || !e.On() {
		t.Fatalf("on: %v %s", err, e.State)
	}

	// One that the user put in has its code from elsewhere: there each of these asks again.
	writeExtension(t, filepath.Join(l.m.Folder(), "mine"), strings.Replace(good, `"id": "github"`, `"id": "mine"`, 1), goodFiles...)
	if _, err := l.m.Allow("user:mine", "", l.one("user:mine", "").Digest); err != nil {
		t.Fatal(err)
	}
	writeExtension(t, filepath.Join(l.m.Folder(), "mine"), strings.Replace(nextVersion(good), `"id": "github"`, `"id": "mine"`, 1))
	if e := l.one("user:mine", ""); e.State != StateChanged {
		t.Fatalf("one of the user's: %s", e.State)
	}
}

func TestAnUpdateThatReachesFurtherAsksAgain(t *testing.T) {
	good := strings.NewReplacer(`["api.github.com"], "folders"`, `["api.github.com", "uploads.github.com"], "folders"`,
		`"background"`, `"local": [{"id": "ollama", "title": "Ollama", "port": 11434, "probe": {"path": "/api/version", "has": "version"},
		"calls": [{"method": "GET", "path": "/api/tags"}, {"method": "POST", "path": "/api/pull", "changes": true}]}], "background"`).Replace(good)
	for what, change := range map[string][2]string{
		"the runs":              {`"runs": true`, `"runs": "control", "controls": ["control.answer"]`},
		"the other projects":    {`"notify": true`, `"notify": true, "projects": "read"`},
		"a terminal":            {`"notify": true`, `"notify": true, "terminal": true`},
		"a program":             {`"programs": ["gh"]`, `"programs": ["gh", "git"]`},
		"a host":                {`"uploads.github.com"], "folders"`, `"uploads.github.com", "example.com"], "folders"`},
		"a folder":              {`"folders": ["docs"]`, `"folders": ["docs", "design"]`},
		"files to read":         {`"folders": ["docs"]`, `"folders": ["docs"], "files": {"read": ["svg"]}`},
		"files to write":        {`"folders": ["docs"]`, `"folders": ["docs"], "files": {"write": ["svg"]}`},
		"a part of the browser": {`"background"`, `"capabilities": ["wasm"], "background"`},
		"the secret elsewhere":  {`"prefix": "Bearer ", "hosts": ["api.github.com"]`, `"prefix": "Bearer ", "hosts": ["uploads.github.com"]`},
		"another secret":        {`"secrets": {`, `"secrets": {"more": {"title": "More", "header": "X-More", "hosts": ["api.github.com"]}, `},
		"at another moment":     {`"event": "run.ended", "when": {"outcome": "done"}`, `"event": "task.failed"`},
		"in more cases":         {`"when": {"outcome": "done"}, `, ``},
		"another call":          {`"path": "/api/tags"`, `"path": "/api/ps"`},
		"without asking":        {`, "changes": true}]}]`, `}]}]`},
		"another port":          {`"port": 11434`, `"port": 11435`},
	} {
		further := strings.Replace(good, change[0], change[1], 1)
		if what == "a program" {
			further = strings.Replace(further, `"actions": {`, `"actions": {"branch": {"title": "Its branch", "run": ["git", "branch"]},`, 1)
		}
		if further == good {
			t.Fatalf("%s: nothing changed", what)
		}
		l := allowed(t, good)
		if e := l.updated(further); e.State != StateChanged || e.On() || e.Allowed == nil {
			t.Errorf("%s: %s", what, e.State)
		}
		if _, err := l.m.SetOn(own, "", true); !errors.Is(err, ErrStale) {
			t.Errorf("%s: turned on without the card: %v", what, err)
		}
		if e, err := l.m.Allow(own, "", l.one(own, "").Digest); err != nil || !e.On() || e.Allowed != nil {
			t.Errorf("%s: allowed: %v %s", what, err, e.State)
		}
		// Back to less than what was allowed.
		if what == "the secret elsewhere" || what == "at another moment" || what == "another call" || what == "another port" {
			continue // neither is less than the other
		}
		if e := l.updated(good); what != "without asking" && what != "in more cases" && !e.On() {
			t.Errorf("%s: %s when it no longer asks for it", what, e.State)
		}
	}
}

func TestARecordWithoutWhatWasAllowedAsksAgain(t *testing.T) {
	l := allowed(t, good)
	path := ConsentPath(filepath.Join(l.config, "prefs.json"))
	for _, damaged := range []string{`null`, `"x"`, `{"permissions": 1}`} {
		var file map[string]any
		data, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(data, &file); err != nil {
			t.Fatal(err)
		}
		file["extensions"].(map[string]any)[own].(map[string]any)["allowed"] = json.RawMessage(damaged)
		if data, err = json.Marshal(file); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, data, 0o600); err != nil {
			t.Fatal(err)
		}
		if e := l.updated(nextVersion(good)); e.State != StateChanged {
			t.Errorf("allowed is %s: %s", damaged, e.State)
		}
	}
}

func TestAProgramThatComesLaterLeavesTheAppsOwnOn(t *testing.T) {
	toolPath(t)
	manifest := strings.ReplaceAll(good, `"gh"`, `"`+tool+`"`)
	path := os.Getenv("PATH")
	t.Setenv("PATH", t.TempDir()) // the program is not installed yet
	l := allowed(t, manifest)
	if e := l.one(own, ""); e.Programs[tool] != "" {
		t.Fatalf("it was found: %v", e.Programs)
	}
	t.Setenv("PATH", path)
	if _, err := l.act(own, `{"name": "pr-view", "fields": {"number": "1"}}`); err != nil && err.Kind == KindPermission {
		t.Fatalf("asked about right after: %v", err)
	}
	if e := l.one(own, ""); !e.On() || e.Programs[tool] == "" {
		t.Fatalf("once it is there: %s, %v", e.State, e.Programs)
	}
}
