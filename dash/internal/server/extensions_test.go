package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/extensions"
)

type extensionsAnswer struct {
	Dir        string                 `json:"dir"`
	Project    string                 `json:"project"`
	Extensions []extensions.Extension `json:"extensions"`
	ReadOnly   bool                   `json:"read_only"`
}

func TestTheExtensionsRoutesKeepConsentAndReadOnly(t *testing.T) {
	config, project := t.TempDir(), t.TempDir()
	prefsPath := filepath.Join(config, "prefs.json")
	for dir, manifest := range map[string]string{
		filepath.Join(extensions.Dir(prefsPath), "hello"):         `{"forge_dash_extension": 1, "id": "hello", "name": "<b>Hello</b>"}`,
		filepath.Join(project, extensions.ProjectFolder, "board"): `{"forge_dash_extension": 1, "id": "board", "name": "Board"}`,
		filepath.Join(extensions.Dir(prefsPath), "broken"):        `{"forge_dash_extension": 1, "id": "broken"}`,
	} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, extensions.ManifestName), []byte(manifest), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	manager, _ := extensions.Open(extensions.Options{Dir: extensions.Dir(prefsPath), Consent: extensions.ConsentPath(prefsPath)})
	locked := false
	f := newFixture(t, nil, func(o *Options) { o.Extensions = manager; o.Locked = func() bool { return locked } })
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	list := func(query string) extensionsAnswer {
		t.Helper()
		response := f.do(t, "GET", "/app/extensions"+query, headers, "")
		data, _ := io.ReadAll(response.Body)
		var answer extensionsAnswer
		if response.StatusCode != 200 || json.Unmarshal(data, &answer) != nil {
			t.Fatalf("GET: %d %s", response.StatusCode, data)
		}
		return answer
	}
	got := list("?project=" + url.QueryEscape(project))
	states := map[string]string{}
	for _, e := range got.Extensions {
		states[e.ID] = e.State
	}
	if len(got.Extensions) != 3 || states["hello"] != extensions.StateConsent || states["board"] != extensions.StateConsent ||
		states["broken"] != extensions.StateProblems || got.Dir != extensions.Dir(prefsPath) {
		t.Fatalf("listed %+v", got)
	}
	if response := f.do(t, "GET", "/app/extensions?project=relative/dir", headers, ""); response.StatusCode != 400 {
		t.Fatalf("a relative project: %d", response.StatusCode)
	}

	hello, _ := manager.Find("user:hello", "")
	post := func(path, body string) int {
		t.Helper()
		return f.do(t, "POST", path, headers, body).StatusCode
	}
	if status := post("/app/extensions/allow", `{"key": "user:hello", "digest": "old"}`); status != 409 {
		t.Fatalf("allowed with a stale card: %d", status)
	}
	if status := post("/app/extensions/allow", `{"key": "user:broken", "digest": ""}`); status != 409 {
		t.Fatalf("allowed a broken one: %d", status)
	}
	if status := post("/app/extensions/allow", `{"key": "user:nope", "digest": ""}`); status != 404 {
		t.Fatalf("allowed a missing one: %d", status)
	}
	locked = true
	if status := post("/app/extensions/allow", `{"key": "user:hello", "digest": "`+hello.Digest+`"}`); status != 403 {
		t.Fatalf("read-only allowed: %d", status)
	}
	if !list("").ReadOnly {
		t.Fatal("the list does not say read-only")
	}
	locked = false
	if status := post("/app/extensions/allow", `{"key": "user:hello", "digest": "`+hello.Digest+`"}`); status != 200 {
		t.Fatalf("allow: %d", status)
	}
	if e, _ := manager.Find("user:hello", ""); e.State != extensions.StateOn {
		t.Fatalf("after allow: %s", e.State)
	}
	if status := post("/app/extensions/disable", `{"key": "user:hello"}`); status != 200 {
		t.Fatalf("disable: %d", status)
	}
	if e, _ := manager.Find("user:hello", ""); e.State != extensions.StateOff {
		t.Fatalf("after disable: %s", e.State)
	}
	if status := post("/app/extensions/enable", `{"key": "user:hello"}`); status != 200 {
		t.Fatalf("enable: %d", status)
	}
	// A probe needs an extension that is on and has panels; pages start from the snapshot {last: 0}.
	if status := post("/app/extensions/probe", `{"key": "user:hello"}`); status != 409 {
		t.Fatalf("probed one with no panel: %d", status)
	}
	if status := post("/app/extensions/probe", `{}`); status != 400 {
		t.Fatalf("probed nothing: %d", status)
	}
	f.hub.mu.Lock()
	snapshot := string(f.hub.retained[ProbeTopic])
	f.hub.mu.Unlock()
	if snapshot != `{"last":0}` {
		t.Fatalf("the probes' snapshot: %q", snapshot)
	}
	if status := post("/app/extensions/settings", `{"key": "user:hello", "values": {"x": 1}}`); status != 400 {
		t.Fatalf("a setting it does not have: %d", status)
	}
	if status := post("/app/extensions/settings", `{"key": "user:hello", "values": {}}`); status != 200 {
		t.Fatalf("settings: %d", status)
	}
	if status := post("/app/extensions/settings", `{"key": "user:broken", "values": {}}`); status != 409 {
		t.Fatalf("settings of a broken one: %d", status)
	}
	// The "Run without asking" switch: only for a trigger whose action changes something (hello has none).
	if status := post("/app/extensions/trigger", `{"key": "user:hello", "index": 0, "on": true}`); status != 409 {
		t.Fatalf("a switch of no trigger: %d", status)
	}
	if status := post("/app/extensions/trigger", `{"key": "user:hello", "index": 0}`); status != 400 {
		t.Fatalf("a switch with no on: %d", status)
	}
	if status := post("/app/extensions/trigger", `{"key": "user:nobody", "index": 0, "on": false}`); status != 404 {
		t.Fatalf("a switch of no extension: %d", status)
	}
	locked = true
	if status := post("/app/extensions/settings", `{"key": "user:hello", "values": {}}`); status != 403 {
		t.Fatalf("read-only settings: %d", status)
	}
	if status := post("/app/extensions/trigger", `{"key": "user:hello", "index": 0, "on": true}`); status != 403 {
		t.Fatalf("a read-only switch: %d", status)
	}
	locked = false
	key := "project:" + filepath.Join(project, extensions.ProjectFolder, "board")
	body, _ := json.Marshal(map[string]string{"key": key, "project": project})
	if status := post("/app/extensions/enable", string(body)); status != 409 {
		t.Fatalf("enabled a project's extension without its card: %d", status)
	}

	// dev loads a folder by its absolute path and lets it go; remove deletes only the folder's own.
	dev := filepath.Join(t.TempDir(), "draft")
	_ = os.MkdirAll(dev, 0o755)
	_ = os.WriteFile(filepath.Join(dev, extensions.ManifestName), []byte(`{"forge_dash_extension": 1, "id": "draft", "name": "Draft"}`), 0o644)
	devBody, _ := json.Marshal(map[string]any{"dir": dev})
	dropBody, _ := json.Marshal(map[string]any{"dir": dev, "drop": true})
	if status := post("/app/extensions/dev", `{"dir": "relative"}`); status != 400 {
		t.Fatalf("dev with a relative folder: %d", status)
	}
	locked = true
	for path, body := range map[string]string{"/app/extensions/dev": string(devBody), "/app/extensions/remove": `{"key": "user:hello"}`, "/app/extensions/update": `{"key": "user:hello", "check": true}`} {
		if status := post(path, body); status != 403 {
			t.Fatalf("read-only %s: %d", path, status)
		}
	}
	locked = false
	if status := post("/app/extensions/update", `{"key": "user:hello", "check": true}`); status != 409 {
		t.Fatalf("update one copied from a folder: %d", status)
	}
	// What the user named to install: neither a repository nor a folder, one that is there already, and a folder.
	more := filepath.Join(t.TempDir(), "more")
	_ = os.MkdirAll(more, 0o755)
	_ = os.WriteFile(filepath.Join(more, extensions.ManifestName), []byte(`{"forge_dash_extension": 1, "id": "more", "name": "More"}`), 0o644)
	from := func(what map[string]any) string {
		body, _ := json.Marshal(what)
		return string(body)
	}
	for _, c := range []struct {
		body string
		want int
	}{
		{`{}`, 400}, {`{"id": "x", "from": "a/b"}`, 400}, {`{"from": "just words"}`, 400},
		{from(map[string]any{"from": filepath.Join(more, "gone")}), 502},
		{from(map[string]any{"from": more}), 200}, {from(map[string]any{"from": more}), 409}, {from(map[string]any{"from": more, "replace": true}), 200},
	} {
		if status := post("/app/extensions/install", c.body); status != c.want {
			t.Errorf("install %s: %d, want %d", c.body, status, c.want)
		}
	}
	if e, ok := manager.Find("user:more", ""); !ok || e.State != extensions.StateConsent {
		t.Errorf("installed from a folder: %v %+v", ok, e)
	}
	_ = os.WriteFile(filepath.Join(more, extensions.ManifestName), []byte(`{"forge_dash_extension": 1, "id": "more"}`), 0o644)
	refused := f.do(t, "POST", "/app/extensions/install", headers, from(map[string]any{"from": more, "replace": true}))
	said, _ := io.ReadAll(refused.Body)
	if refused.StatusCode != 422 || !strings.Contains(string(said), "it has a problem, so it cannot run: forge-extension.json /name: it is missing") {
		t.Errorf("one with a problem: %d %s", refused.StatusCode, said)
	}
	// One for a newer app: the index says so beforehand, and a folder says it itself.
	index := filepath.Join(t.TempDir(), "extensions.json")
	_ = os.WriteFile(index, []byte(`{"version": 1, "extensions": [{"id": "later", "repo": "acme/later", "path": ".", "commit": "`+strings.Repeat("c", 40)+`", "contract": `+fmt.Sprint(extensions.Version+1)+`}]}`), 0o600)
	t.Setenv(extensions.IndexVariable, index)
	_ = os.WriteFile(filepath.Join(more, extensions.ManifestName), []byte(`{"forge_dash_extension": `+fmt.Sprint(extensions.Version+1)+`, "id": "more", "name": "More"}`), 0o644)
	for _, body := range []string{`{"id": "later"}`, from(map[string]any{"from": more, "replace": true})} {
		refused := f.do(t, "POST", "/app/extensions/install", headers, body)
		said, _ := io.ReadAll(refused.Body)
		if refused.StatusCode != 422 || !strings.Contains(string(said), "it is made for a newer forge") || !strings.Contains(strings.ToLower(string(said)), "update forge first") {
			t.Errorf("one for a newer forge, %s: %d %s", body, refused.StatusCode, said)
		}
	}
	if status := post("/app/extensions/dev", string(devBody)); status != 200 {
		t.Fatalf("dev: %d", status)
	}
	if e, ok := manager.Find("dev:"+dev, ""); !ok || e.State != extensions.StateConsent {
		t.Fatalf("the dev folder: %v %+v", ok, e)
	}
	if status := post("/app/extensions/dev", string(dropBody)); status != 200 {
		t.Fatalf("drop: %d", status)
	}
	if _, ok := manager.Find("dev:"+dev, ""); ok {
		t.Fatal("the dev folder is still loaded")
	}
	if status := post("/app/extensions/remove", string(body)); status == 200 {
		t.Fatalf("removed a project's extension: %d", status)
	}
	if status := post("/app/extensions/remove", `{"key": "user:hello"}`); status != 200 {
		t.Fatalf("remove: %d", status)
	}
	if _, err := os.Stat(filepath.Join(extensions.Dir(prefsPath), "hello")); err == nil {
		t.Fatal("remove left the folder")
	}
	if status := post("/app/extensions/remove", `{"key": "user:hello"}`); status != 404 {
		t.Fatalf("remove again: %d", status)
	}
}

func TestTheBrokerAnswersThroughThePage(t *testing.T) {
	config, project := t.TempDir(), t.TempDir()
	prefsPath := filepath.Join(config, "prefs.json")
	dir := filepath.Join(extensions.Dir(prefsPath), "hello")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, extensions.ManifestName), []byte(`{"forge_dash_extension": 1, "id": "hello", "name": "Hello"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	manager, _ := extensions.Open(extensions.Options{Dir: extensions.Dir(prefsPath), Consent: extensions.ConsentPath(prefsPath)})
	hello, _ := manager.Find("user:hello", "")
	if _, err := manager.Allow(hello.Key, "", hello.Digest); err != nil {
		t.Fatal(err)
	}
	f := newFixture(t, nil, func(o *Options) { o.Extensions = manager; o.Locked = func() bool { return true } })
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	call := func(body string) (int, map[string]any) {
		t.Helper()
		response := f.do(t, "POST", "/app/extensions/call", headers, body)
		data, _ := io.ReadAll(response.Body)
		var answer map[string]any
		_ = json.Unmarshal(data, &answer)
		return response.StatusCode, answer
	}
	// The store works in read-only mode too: it is the extension's own, as the app's settings are.
	// forge names a project as git writes its path, with / on Windows too, and a terminal as the system does: it is one.
	status, answer := call(`{"key": "user:hello", "project": ` + quoted(filepath.ToSlash(project)) + `, "method": "store.set", "params": {"key": "a", "value": 1, "scope": "project"}}`)
	if status != 200 || answer["error"] != nil {
		t.Fatalf("store.set: %d %v", status, answer)
	}
	status, answer = call(`{"key": "user:hello", "project": ` + quoted(project) + `, "method": "store.get", "params": {"key": "a", "scope": "project"}}`)
	if kept, _ := answer["result"].(map[string]any); status != 200 || kept["value"] != 1.0 {
		t.Fatalf("store.get, the project written the other way: %d %v", status, answer)
	}
	status, answer = call(`{"key": "user:hello", "method": "runs.list"}`)
	if status != 200 || answer["error"].(map[string]any)["kind"] != "permission" {
		t.Fatalf("runs.list: %d %v", status, answer)
	}
	status, answer = call(`{"key": "user:hello", "method": "ui.toast", "params": {"title": "hi"}}`)
	if status != 200 || answer["page"] != true {
		t.Fatalf("ui.toast: %d %v", status, answer)
	}
	// A project whose folder went is a refusal the page can read, not a bad request.
	gone := filepath.Join(project, "gone")
	status, answer = call(`{"key": "user:hello", "project": ` + quoted(gone) + `, "method": "store.get", "params": {"key": "a", "scope": "project"}}`)
	if refused, _ := answer["error"].(map[string]any); status != 200 || refused["kind"] != "unavailable" || refused["gone"] != true || !strings.Contains(fmt.Sprint(refused["message"]), gone) {
		t.Fatalf("a project that is gone: %d %v", status, answer)
	}
	if status, _ := call(`{"key": "user:hello"}`); status != 400 {
		t.Fatalf("no method: %d", status)
	}
	if status, _ := call(`{"key": "user:hello", "method": "store.get", "project": "relative"}`); status != 400 {
		t.Fatalf("a relative project: %d", status)
	}
	big := `{"key": "user:hello", "method": "store.set", "params": {"key": "a", "value": "` + strings.Repeat("x", 1200<<10) + `"}}`
	if status, answer := call(big); status != 200 || answer["error"].(map[string]any)["kind"] != "too_large" {
		t.Fatalf("too large: %d %v", status, answer)
	}
	report := func(body string) int {
		t.Helper()
		return f.do(t, "POST", "/app/extensions/report", headers, body).StatusCode
	}
	if status := report(`{"key": "user:hello", "method": "ui.toast", "kind": "busy", "problem": "9 calls at once"}`); status != 200 {
		t.Fatalf("report: %d", status)
	}
	if status := report(`{"key": "user:hello", "method": "ui.toast", "kind": "whatever", "problem": "x"}`); status != 400 {
		t.Fatalf("report of another kind: %d", status)
	}
	if status := report(`{"key": "user:nobody", "method": "ui.toast", "kind": "busy", "problem": "x"}`); status != 404 {
		t.Fatalf("report for no extension: %d", status)
	}
	e, _ := manager.Find("user:hello", "")
	if len(e.Runtime) != 2 {
		t.Fatalf("runtime %+v", e.Runtime)
	}
}

func TestNewExtensionStartsADraft(t *testing.T) {
	prefsPath := filepath.Join(t.TempDir(), "prefs.json")
	manager, _ := extensions.Open(extensions.Options{Dir: extensions.Dir(prefsPath), Consent: extensions.ConsentPath(prefsPath), Drafts: extensions.DraftsDir(prefsPath)})
	locked := false
	f := newFixture(t, nil, func(o *Options) { o.Extensions = manager; o.Locked = func() bool { return locked } })
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	response := f.do(t, "POST", "/app/extensions/new", headers, `{"name": "CI board"}`)
	var e extensions.Extension
	data, _ := io.ReadAll(response.Body)
	if response.StatusCode != 200 || json.Unmarshal(data, &e) != nil || e.Key != "dev:"+filepath.Join(extensions.DraftsDir(prefsPath), "ci-board") || e.State != extensions.StateConsent {
		t.Fatalf("new: %d %s", response.StatusCode, data)
	}
	if response := f.do(t, "POST", "/app/extensions/new", headers, `{"name": "Notes", "template": "app"}`); response.StatusCode != 200 {
		t.Fatalf("an app: %d", response.StatusCode)
	}
	if e, ok := manager.Find("dev:"+filepath.Join(extensions.DraftsDir(prefsPath), "notes"), ""); !ok || e.Manifest == nil || e.Manifest.App == nil {
		t.Fatalf("the app's draft: %+v", e)
	}
	if got := f.do(t, "POST", "/app/extensions/new", headers, `{"name": "Game", "template": "game"}`).StatusCode; got != 400 {
		t.Fatalf("a starter there is none of: %d", got)
	}
	if got := f.do(t, "POST", "/app/extensions/new", headers, `{"name": ""}`).StatusCode; got != 400 {
		t.Fatalf("no name: %d", got)
	}
	locked = true
	if got := f.do(t, "POST", "/app/extensions/new", headers, `{"name": "Other"}`).StatusCode; got != 403 {
		t.Fatalf("read-only: %d", got)
	}
}

// quoted is s as a JSON string: a Windows path's backslashes are escaped.
func quoted(s string) string {
	data, _ := json.Marshal(s)
	return string(data)
}

// The page reads where the skills of an extension would go, in read-only mode too, and hears why it cannot.
func TestTheSkillsOfAnExtensionAreRead(t *testing.T) {
	project := t.TempDir()
	manager, _ := extensions.Open(extensions.Options{Dir: t.TempDir(), Consent: filepath.Join(t.TempDir(), "extensions.json")})
	var asked []string
	skills := func(_ context.Context, key, root string) (any, error) {
		asked = append(asked, key+" "+root)
		switch key {
		case "user:draw":
			return map[string]string{"extension": "draw"}, nil
		case "user:old":
			return nil, errors.New("forge skills install: exit status 2")
		}
		return nil, extensions.ErrNotFound
	}
	f := newFixture(t, nil, func(o *Options) { o.Extensions = manager; o.Skills = skills; o.ReadOnly = true })
	headers := map[string]string{TokenHeader: token}
	for query, want := range map[string]int{
		"?key=user:draw&project=" + url.QueryEscape(project): 200, "?key=user:nobody": 404, "?key=user:old": 500, "?key=user:draw&project=here": 400,
	} {
		if response := f.do(t, "GET", "/app/extensions/skills"+query, headers, ""); response.StatusCode != want {
			body, _ := io.ReadAll(response.Body)
			t.Errorf("%s: %d %s, not %d", query, response.StatusCode, body, want)
		}
	}
	if !slices.Contains(asked, "user:draw "+filepath.ToSlash(project)) { // as the app names each folder, on Windows too
		t.Errorf("asked %q", asked)
	}
	without := newFixture(t, nil, func(o *Options) { o.Extensions = manager })
	if response := without.do(t, "GET", "/app/extensions/skills?key=user:draw", headers, ""); response.StatusCode != 501 {
		t.Errorf("without forge: %d", response.StatusCode)
	}
}
