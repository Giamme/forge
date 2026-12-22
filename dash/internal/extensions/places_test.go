package extensions

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// A panel's role and scope (Z18) are on the consent card only when it gives them: an extension that
// says neither keeps its digest, so it does not ask again.
func TestPlacesAreInTheDigestOnlyWhenSet(t *testing.T) {
	const plain = `{"forge_dash_extension": 1, "id": "plain", "name": "Plain",
		"panels": [{"id": "main", "title": "Plain", "page": "index.html", "home": "right"}]}`
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	if strings.Contains(string(e.Asks), "places") {
		t.Fatalf("asks without a role or scope: %s", e.Asks)
	}
	// home alone changes nothing the user allowed.
	writeExtension(t, filepath.Join(l.m.Folder(), "plain"), strings.Replace(plain, `"home": "right"`, `"home": "bottom"`, 1), "index.html")
	if again := l.one(e.Key, ""); again.Digest != e.Digest || again.State != StateOn {
		t.Fatalf("home changed: digest %s -> %s, state %s", e.Digest, again.Digest, again.State)
	}
	// A scope is: the tab is given the project.
	writeExtension(t, filepath.Join(l.m.Folder(), "plain"), strings.Replace(plain, `"home": "right"`, `"role": "main", "scope": "project"`, 1), "index.html")
	again := l.one(e.Key, "")
	if again.Digest == e.Digest || again.State != StateChanged {
		t.Fatalf("a scope: digest %s -> %s, state %s", e.Digest, again.Digest, again.State)
	}
	var asks struct {
		Places map[string]Place `json:"places"`
	}
	if err := json.Unmarshal(again.Asks, &asks); err != nil {
		t.Fatal(err)
	}
	if want := map[string]Place{"main": {Role: "main", Scope: "project"}}; !reflect.DeepEqual(asks.Places, want) {
		t.Fatalf("places %v, want %v", asks.Places, want)
	}
}

func TestPlacesAreChecked(t *testing.T) {
	dir := t.TempDir()
	manifest := func(panels string) *Manifest {
		t.Helper()
		text := `{"forge_dash_extension": 1, "id": "probe", "name": "Probe", "panels": [` + panels + `]}`
		if err := os.WriteFile(filepath.Join(dir, ManifestName), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html>"), 0o600); err != nil {
			t.Fatal(err)
		}
		m, problems := Check(os.DirFS(dir), dir)
		if m == nil {
			t.Fatalf("no manifest: %v", problems)
		}
		return m
	}
	// A role or scope the app does not know is a problem.
	_ = manifest(`{"id": "a", "title": "A", "page": "index.html"}`)
	if err := os.WriteFile(filepath.Join(dir, ManifestName), []byte(`{"forge_dash_extension": 1, "id": "probe", "name": "Probe",
		"panels": [{"id": "a", "title": "A", "page": "index.html", "role": "side", "scope": "task"}]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, problems := Check(os.DirFS(dir), dir); len(problems) != 2 || problems[0].Field != "/panels/0/role" || problems[1].Field != "/panels/0/scope" {
		t.Fatalf("problems %v", problems)
	}

	m := manifest(`{"id": "a", "title": "A", "page": "index.html", "home": "right"},
		{"id": "b", "title": "B", "page": "index.html", "role": "detail", "scope": "run"},
		{"id": "c", "title": "C", "page": "index.html", "scope": "project"},
		{"id": "d", "title": "D", "page": "index.html", "role": "main", "scope": "project"}`)
	var got []string
	for _, w := range placeWarnings(m) {
		got = append(got, w.String())
	}
	want := []string{
		`forge-extension.json /panels/0/home: panel a says where it opens with home, which the app reads as role "detail" (say "role": "detail" instead)`,
		`forge-extension.json /panels/1/scope: panel b has scope run but is a detail panel: only a main panel is a tab of a run page, so the scope is not used (give it "role": "main", or leave the scope out)`,
		`forge-extension.json /panels/2/scope: panel c has scope project without a role (say "role": "main": a scope is for a tab of a page)`,
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("warnings:\n%s", strings.Join(got, "\n"))
	}
}
