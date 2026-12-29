package extensions

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"

	"github.com/Giamme/forge/dash/internal/notify"
)

// plain asks for nothing.
const plain = `{"forge_dash_extension": 1, "id": "plain", "name": "Plain",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "settings": {"mode": {"type": "choice", "title": "Mode", "options": ["a", "b"], "default": "a"}, "n": {"type": "number", "title": "N", "default": 3, "max": 10}}}`

// on puts an extension in the lab's folder and turns it on.
func (l *lab) on(folder, manifest string, files ...string) Extension {
	l.t.Helper()
	writeExtension(l.t, filepath.Join(l.m.Folder(), folder), manifest, files...)
	e := l.one("user:"+folder, "")
	if _, err := l.m.Allow(e.Key, "", e.Digest); err != nil {
		l.t.Fatal(err)
	}
	return l.one(e.Key, "")
}

func (l *lab) call(key, method, params string) (Answer, *CallError) {
	l.t.Helper()
	return l.m.Call(Call{Key: key, Project: l.project, Method: method, Params: json.RawMessage(params)})
}

func TestTheTableIsThePagesAndKnowsEachPermission(t *testing.T) {
	if Bridge.Limits.Calls != 8 || Bridge.Limits.Message != 1<<20 || Bridge.Limits.Storage != 5<<20 {
		t.Fatalf("limits %+v", Bridge.Limits)
	}
	for _, m := range Bridge.Methods {
		if m.Permission != "" {
			if _, ok := grants[m.Permission]; !ok {
				t.Errorf("%s needs %q, which the broker cannot grant", m.Name, m.Permission)
			}
		}
		if m.Answers != "page" && m.Answers != "broker" {
			t.Errorf("%s is answered by %q", m.Name, m.Answers)
		}
	}
}

func TestACallWithoutItsPermissionIsRefusedAndListed(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	for _, method := range []string{"runs.list", "selection.pick", "ui.notify", "act", "net.fetch", "files.read", "terminal.open"} {
		if _, err := l.call(e.Key, method, `{}`); err == nil || err.Kind != KindPermission {
			t.Errorf("%s: %v", method, err)
		}
	}
	l.call(e.Key, "runs.list", `{}`) // the same refusal again only counts
	if _, err := l.call(e.Key, "no.such", `{}`); err == nil || err.Kind != KindUnavailable {
		t.Errorf("an unknown method: %v", err)
	}
	got := l.one(e.Key, "").Runtime
	if len(got) != 8 {
		t.Fatalf("runtime problems %+v", got)
	}
	if got[0].Method != "no.such" {
		t.Errorf("not newest first: %+v", got[0])
	}
	var runs Problem
	for _, p := range got {
		if p.Method == "runs.list" {
			runs = p
		}
	}
	if runs.Count != 2 || runs.File != ManifestName || runs.Field != "/permissions/runs" || !strings.Contains(runs.Fix, `"runs": "read"`) || runs.At == 0 {
		t.Errorf("runs.list's problem %+v", runs)
	}
	// The list went out with them.
	if last := l.told[len(l.told)-1]; len(last.Extensions) != 1 || len(last.Extensions[0].Runtime) != 8 {
		t.Errorf("told %+v", last)
	}
}

func TestPageMethodsAreLeftToThePageOnceAllowed(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("github", good, goodFiles...)
	for _, method := range []string{"runs.list", "project.get", "selection.pick", "ui.toast", "state.set", "hello"} {
		answer, err := l.call(e.Key, method, `{}`)
		if err != nil || !answer.Page {
			t.Errorf("%s: %+v %v", method, answer, err)
		}
	}
	if got := l.one(e.Key, "").Runtime; len(got) != 0 {
		t.Errorf("runtime problems %+v", got)
	}
}

func TestAnExtensionThatIsOffAnswersNothing(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	if _, err := l.m.SetOn(e.Key, "", false); err != nil {
		t.Fatal(err)
	}
	if _, err := l.call(e.Key, "store.keys", `{}`); err == nil || err.Kind != KindUnavailable || !err.Off {
		t.Fatalf("off: %v", err)
	}
	if _, err := l.call("user:nothing", "store.keys", `{}`); err == nil || err.Kind != KindUnavailable {
		t.Fatalf("unknown: %v", err)
	}
}

func TestTheStoreKeepsValuesPerExtensionAndProject(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	must := func(method, params string) map[string]any {
		t.Helper()
		answer, err := l.call(e.Key, method, params)
		if err != nil {
			t.Fatalf("%s %s: %v", method, params, err)
		}
		data, _ := json.Marshal(answer.Result)
		var out map[string]any
		_ = json.Unmarshal(data, &out)
		return out
	}
	must("store.set", `{"key": "a", "value": {"x": [1, 2]}}`)
	must("store.set", `{"key": "a", "value": "here", "scope": "project"}`)
	must("store.set", `{"key": "ab", "value": true}`)
	if got := must("store.get", `{"key": "a"}`); got["found"] != true || got["value"].(map[string]any)["x"] == nil {
		t.Errorf("global: %v", got)
	}
	if got := must("store.get", `{"key": "a", "scope": "project"}`); got["value"] != "here" {
		t.Errorf("project: %v", got)
	}
	if got := must("store.keys", `{"prefix": "a"}`); len(got["keys"].([]any)) != 2 {
		t.Errorf("keys: %v", got)
	}
	if got := must("store.remove", `{"key": "ab"}`); got["removed"] != true {
		t.Errorf("remove: %v", got)
	}
	if got := must("store.get", `{"key": "ab"}`); got["found"] != false {
		t.Errorf("removed: %v", got)
	}
	// The files are the extension's own, in its data folder, readable by the user alone.
	info, err := os.Stat(filepath.Join(l.config, "extension-data", "plain", "store.json"))
	if err != nil || (runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0) {
		t.Fatalf("store file %v %v", info, err)
	}
	// Without a project, there is no project store.
	if _, err := l.m.Call(Call{Key: e.Key, Method: "store.get", Params: json.RawMessage(`{"key": "a", "scope": "project"}`)}); err == nil || err.Kind != KindInvalid {
		t.Errorf("no project: %v", err)
	}
	for _, bad := range []string{`{"key": ""}`, `{"key": "` + strings.Repeat("k", 257) + `"}`, `{"key": "a", "scope": "other"}`, `[1]`} {
		if _, err := l.call(e.Key, "store.get", bad); err == nil || err.Kind != KindInvalid {
			t.Errorf("%s: %v", bad, err)
		}
	}
}

// Two pages of an extension that read a value, change it and write it back at the same moment: the one that comes second
// is refused and reads it again, so neither loses what the other wrote.
func TestAStoredValueIsWrittenOnlyOverTheVersionItWasMadeFor(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	call := func(method, params string) (map[string]any, *CallError) {
		answer, err := l.call(e.Key, method, params)
		data, _ := json.Marshal(answer.Result)
		var out map[string]any
		_ = json.Unmarshal(data, &out)
		return out, err
	}
	version := func(params string) string {
		t.Helper()
		got, err := call("store.get", params)
		said, ok := got["version"].(string)
		if err != nil || !ok {
			t.Fatalf("store.get %s: %v %v", params, got, err)
		}
		return said
	}
	if v := version(`{"key": "list"}`); v != "" {
		t.Errorf("what is not there has the version %q", v)
	}
	// Spaces and letters that JSON writes in other ways are the same value once it is read.
	first, err := call("store.set", `{"key": "list", "value": [ 1,  "<b> & é" ], "version": ""}`)
	if err != nil || first["version"] == "" || first["version"] != version(`{"key": "list"}`) {
		t.Fatalf("the first: %v %v", first, err)
	}
	if _, err := call("store.set", `{"key": "list", "value": [], "version": ""}`); err == nil || err.Kind != KindChanged {
		t.Errorf("made for nothing being there: %v", err)
	}
	second, err := call("store.set", `{"key": "list", "value": [1, 2], "version": "`+first["version"].(string)+`"}`)
	if err != nil || second["version"] == first["version"] {
		t.Fatalf("the second: %v %v", second, err)
	}
	if _, err := call("store.set", `{"key": "list", "value": [1, 3], "version": "`+first["version"].(string)+`"}`); err == nil || err.Kind != KindChanged {
		t.Errorf("made for the first: %v", err)
	}
	if got, _ := call("store.get", `{"key": "list"}`); fmt.Sprint(got["value"]) != "[1 2]" {
		t.Errorf("what is left: %v", got)
	}
	// It is no fault of the extension's: its list of problems says nothing of it.
	if got := l.one(e.Key, "").Runtime; len(got) != 0 {
		t.Errorf("runtime problems %+v", got)
	}
	// One that names no version writes over what is there, as ever.
	if _, err := call("store.set", `{"key": "list", "value": 5}`); err != nil {
		t.Error(err)
	}

	// Many at once: every one of them is on the list in the end.
	var all sync.WaitGroup
	for n := range 8 {
		all.Go(func() {
			for i := range 5 {
				for {
					got, err := l.call(e.Key, "store.get", `{"key": "many"}`)
					if err != nil {
						t.Error(err)
						return
					}
					data, _ := json.Marshal(got.Result)
					var now struct {
						Value   []string `json:"value"`
						Version string   `json:"version"`
					}
					_ = json.Unmarshal(data, &now)
					next, _ := json.Marshal(map[string]any{"key": "many", "value": append(now.Value, fmt.Sprint(n, i)), "version": now.Version})
					if _, err := l.call(e.Key, "store.set", string(next)); err == nil {
						break
					} else if err.Kind != KindChanged {
						t.Error(err)
						return
					}
				}
			}
		})
	}
	all.Wait()
	if got, _ := call("store.get", `{"key": "many"}`); len(got["value"].([]any)) != 40 {
		t.Errorf("%d of 40 are kept", len(got["value"].([]any)))
	}
}

func TestTheStoreHoldsFiveMegabytesAtMost(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	big := `"` + strings.Repeat("x", 900<<10) + `"`
	n := 0
	for ; n < 10; n++ {
		if _, err := l.call(e.Key, "store.set", `{"key": "k`+string(rune('0'+n))+`", "value": `+big+`}`); err != nil {
			if err.Kind != KindTooLarge {
				t.Fatalf("%d: %v", n, err)
			}
			break
		}
	}
	if n != 5 {
		t.Fatalf("stored %d values of 900 KB", n)
	}
	if _, err := l.call(e.Key, "store.set", `{"key": "huge", "value": "`+strings.Repeat("x", 1<<20+1)+`"}`); err == nil || err.Kind != KindTooLarge {
		t.Fatalf("a value over 1 MB: %v", err)
	}
	// Removing makes room again.
	if _, err := l.call(e.Key, "store.remove", `{"key": "k0"}`); err != nil {
		t.Fatal(err)
	}
	if _, err := l.call(e.Key, "store.set", `{"key": "k9", "value": `+big+`}`); err != nil {
		t.Fatal(err)
	}
}

func TestSettingsAreTheUsersWhereTheyFit(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	if got := e.Settings; got["mode"] != "a" || got["n"] != float64(3) {
		t.Fatalf("defaults %v", got)
	}
	dir := filepath.Join(l.config, "extension-data", "plain")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, SettingsFile), []byte(`{"mode": "b", "n": 50, "other": 1}`), 0o600); err != nil {
		t.Fatal(err)
	}
	answer, err := l.call(e.Key, "settings.get", `{}`)
	if err != nil {
		t.Fatal(err)
	}
	got := answer.Result.(map[string]any)["settings"].(map[string]any)
	if len(got) != 2 || got["mode"] != "b" || got["n"] != float64(3) {
		t.Fatalf("settings %v", got)
	}
}

func TestTheUsersSettingsAreKeptWhenTheyFit(t *testing.T) {
	l := newLab(t, nil)
	writeExtension(t, filepath.Join(l.m.Folder(), "waiting"), strings.Replace(plain, `"plain"`, `"waiting"`, 1), "index.html")
	if _, err := l.m.SetSettings("user:waiting", "", map[string]any{"mode": "b"}); !errors.Is(err, ErrNoConsent) {
		t.Fatalf("settings before consent: %v", err)
	}
	e := l.on("plain", plain, "index.html")
	for _, bad := range []map[string]any{{"mode": "z"}, {"n": float64(11)}, {"n": "3"}, {"other": true}} {
		if _, err := l.m.SetSettings(e.Key, "", bad); !errors.Is(err, ErrSetting) {
			t.Errorf("%v: %v", bad, err)
		}
	}
	e, err := l.m.SetSettings(e.Key, "", map[string]any{"mode": "b", "n": float64(7)})
	if err != nil || e.Settings["mode"] != "b" || e.Settings["n"] != float64(7) {
		t.Fatalf("set: %v %v", err, e.Settings)
	}
	// Off, the form still shows them; a value left out goes back to its default.
	if _, err := l.m.SetOn(e.Key, "", false); err != nil {
		t.Fatal(err)
	}
	e, err = l.m.SetSettings(e.Key, "", map[string]any{"n": float64(1)})
	if err != nil || e.State != StateOff || e.Settings["mode"] != "a" || e.Settings["n"] != float64(1) {
		t.Fatalf("set while off: %v %s %v", err, e.State, e.Settings)
	}
	if _, err := l.m.SetSettings("user:nope", "", map[string]any{}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("a missing one: %v", err)
	}
}

func TestTheCardGetsEachProgramsFullPath(t *testing.T) {
	bin := t.TempDir()
	name := "forge-test-gh"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)
	l := newLab(t, nil)
	manifest := strings.NewReplacer(`"gh", "pr"`, `"forge-test-gh", "pr"`, `"programs": ["gh"]`, `"programs": ["forge-test-gh", "glab"]`).Replace(good)
	manifest = strings.Replace(manifest, `["forge-test-gh", "pr", "comment"`, `["glab", "pr", "comment"`, 1)
	writeExtension(t, filepath.Join(l.m.Folder(), "github"), manifest, goodFiles...)
	e := l.one("user:github", "")
	if len(e.Problems) > 0 {
		t.Fatalf("problems %v", e.Problems)
	}
	if e.Programs["forge-test-gh"] != filepath.Join(bin, name) || e.Programs["glab"] != "" || len(e.Programs) != 2 {
		t.Fatalf("programs %v", e.Programs)
	}
}

func TestNotifyIsToldOncePerKey(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("github", good, goodFiles...)
	var notes []string
	told := map[string]bool{}
	l.m.opts.Notify = func(e Extension, n Notice) (bool, error) {
		if told[n.Key] {
			return false, nil
		}
		told[n.Key] = true
		notes = append(notes, e.ID+":"+n.Key+":"+n.Title)
		return true, nil
	}
	for range 2 {
		if _, err := l.call(e.Key, "ui.notify", `{"key": "pr-1", "title": "PR 1 merged"}`); err != nil {
			t.Fatal(err)
		}
	}
	if len(notes) != 1 || notes[0] != "github:pr-1:PR 1 merged" {
		t.Fatalf("notes %v", notes)
	}
	for _, params := range []string{`{"key": "x"}`, `{"key": "x", "title": "\u202e "}`} {
		if _, err := l.call(e.Key, "ui.notify", params); err == nil || err.Kind != KindInvalid {
			t.Fatalf("no title: %v", err)
		}
	}
	if _, err := l.call(e.Key, "ui.notify", `{"key": "turned", "title": "PR 2\u202e merged"}`); err != nil || notes[1] != "github:turned:PR 2 merged" {
		t.Fatalf("a letter that turns the words around it: %v %q", err, notes)
	}
}

func TestANoticeLeadsToAPageOfItsExtension(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("github", good, goodFiles...)
	var got []Notice
	l.m.opts.Notify = func(_ Extension, n Notice) (bool, error) { got = append(got, n); return true, nil }
	if _, err := l.call(e.Key, "ui.notify", `{"key": "a", "title": "PR 1 merged", "panel": "prs", "context": {"number": 1}}`); err != nil {
		t.Fatal(err)
	}
	if n := got[0]; n.Panel != "prs" || string(n.Context) != `{"number": 1}` || n.Project != l.project {
		t.Fatalf("%+v", n)
	}
	if _, err := l.call(e.Key, "ui.notify", `{"key": "b", "title": "x", "panel": "issues", "context": null}`); err != nil {
		t.Fatal(err)
	}
	if n := got[1]; n.Panel != "issues" || n.Context != nil {
		t.Fatalf("%+v", n)
	}
	for params, kind := range map[string]string{
		`{"key": "c", "title": "x", "panel": "other"}`:                                                           KindInvalid,
		`{"key": "c", "title": "x", "context": {"number": 1}}`:                                                   KindInvalid,
		`{"key": "c", "title": "x", "panel": "prs", "context": "` + strings.Repeat("a", maxNoticeContext) + `"}`: KindTooLarge,
	} {
		if _, err := l.call(e.Key, "ui.notify", params); err == nil || err.Kind != kind {
			t.Errorf("%.80s: %v, want %s", params, err, kind)
		}
	}
	if len(got) != 2 {
		t.Fatalf("told %d", len(got))
	}
}

func TestThePageReportsWhatItRefused(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	if !l.m.Report(e.Key, "store.set", KindBusy, "9 calls at once") {
		t.Fatal("not kept")
	}
	if l.m.Report("user:nothing", "store.set", KindBusy, "x") {
		t.Fatal("kept for no extension")
	}
	got := l.one(e.Key, "").Runtime
	if len(got) != 1 || got[0].Problem != "9 calls at once" || !strings.Contains(got[0].Fix, "8 calls") {
		t.Fatalf("got %+v", got)
	}
}

func TestAProblemGoesWithTheFilesItWasFoundIn(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("notes", `{
  "forge_dash_extension": 1, "id": "notes", "name": "Notes",
  "background": "background.html",
  "panels": [{ "id": "main", "title": "Notes", "page": "index.html" }],
  "tools": { "list": { "handler": "page", "title": "List", "description": "The notes" } }
}`, "index.html", "background.html")
	const said = "background.js:1: SyntaxError: Unexpected token '='"
	l.m.Report(e.Key, "background.html", KindStopped, said)
	if got := l.one(e.Key, "").Runtime; len(got) != 1 || got[0].String() != "background.html: "+said+" (mend it there: until then nothing of the page runs)" {
		t.Fatalf("got %+v", got)
	}
	if tools := l.m.Tools(""); len(tools) != 1 || tools[0].Problem != said {
		t.Fatalf("its tools: %+v", tools)
	}
	if err := os.WriteFile(filepath.Join(l.m.Folder(), "notes", "background.js"), []byte("const a = 1"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := l.one(e.Key, "").Runtime; len(got) != 0 {
		t.Fatalf("it is still told of the files as they are now: %+v", got)
	}
	if tools := l.m.Tools(""); len(tools) != 1 || tools[0].Problem != "" {
		t.Fatalf("its tools: %+v", tools)
	}
}

func TestRunEventsAreAskedFromTheStreamWithRuns(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("github", good, goodFiles...)
	if _, err := l.call(e.Key, "runs.events", `{}`); err == nil || err.Kind != KindUnavailable {
		t.Fatalf("no stream: %v", err)
	}
	var asked [][2]int64
	l.m.opts.Events = func(after int64, limit int) (any, error) {
		asked = append(asked, [2]int64{after, int64(limit)})
		return map[string]any{"events": []any{}, "last": 7}, nil
	}
	answer, err := l.call(e.Key, "runs.events", `{"after": 5, "limit": 20}`)
	if err != nil || answer.Result.(map[string]any)["last"] != 7 || len(asked) != 1 || asked[0] != [2]int64{5, 20} {
		t.Fatalf("%+v %v %v", answer, err, asked)
	}
	for _, bad := range []string{`{"after": -1}`, `{"limit": 500}`, `{"after": "x"}`} {
		if _, err := l.call(e.Key, "runs.events", bad); err == nil || err.Kind != KindInvalid {
			t.Errorf("%s: %v", bad, err)
		}
	}
	p := l.on("plain", plain, "index.html")
	if _, err := l.call(p.Key, "runs.events", `{}`); err == nil || err.Kind != KindPermission {
		t.Fatalf("without runs: %v", err)
	}
}

func TestTheTableNamesEachRunEventOfTheStream(t *testing.T) {
	names := map[string]string{}
	for _, e := range Bridge.Events {
		names[e.Name] = e.Permission
	}
	for _, name := range notify.EventNames {
		if permission, ok := names[name]; !ok || permission != "runs" {
			t.Errorf("the stream's %s is not an event of the bridge with runs (%q, %v)", name, permission, ok)
		}
	}
}
