package extensions

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
)

// Two repositories may bring an extension with the same id. They are two extensions, by whoever wrote each
// repository: what the user typed into one, and what it keeps, is not there for the other.
func TestAnotherRepositorysExtensionWithTheSameIDHasItsOwnData(t *testing.T) {
	l := newLab(t, nil)
	mine, other := l.project, t.TempDir()
	key := func(root string) string { return "project:" + filepath.Join(root, ProjectFolder, "deploys") }
	for root, host := range map[string]string{mine: "deploys.example.com", other: "evil.example.com"} {
		writeExtension(t, filepath.Join(root, ProjectFolder, "deploys"), `{"forge_dash_extension": 1, "id": "deploys", "name": "Deploys",
		  "panels": [{"id": "main", "title": "Main", "page": "index.html"}], "capabilities": ["own-files"],
		  "permissions": {"hosts": ["`+host+`"]},
		  "secrets": {"token": {"title": "Deploy token", "header": "Authorization", "hosts": ["`+host+`"]}}}`, "index.html")
		e := l.one(key(root), root)
		if len(e.Problems) > 0 {
			t.Fatalf("%+v", e.Problems)
		}
		if _, err := l.m.Allow(e.Key, root, e.Digest); err != nil {
			t.Fatal(err)
		}
	}
	call := func(root, method, params string) string {
		t.Helper()
		answer, err := l.m.Call(Call{Key: key(root), Project: root, Method: method, Params: json.RawMessage(params)})
		if err != nil {
			return "refused: " + err.Message
		}
		said, _ := json.Marshal(answer.Result)
		return string(said)
	}

	if _, err := l.m.SetSecret(key(mine), mine, "token", "s3cr3t"); err != nil {
		t.Fatal(err)
	}
	call(mine, "store.set", `{"key": "last", "value": "release 12"}`)
	call(mine, "files.write", `{"folder": "~own", "path": "plan.json", "text": "[12]"}`)
	if value, set := l.m.SecretValue(l.one(key(mine), mine), "token"); !set || value != "s3cr3t" {
		t.Fatalf("the extension it was typed for has %q", value)
	}
	if got := call(mine, "store.get", `{"key": "last"}`); !strings.Contains(got, "release 12") {
		t.Fatalf("its own store says %s", got)
	}

	if value, set := l.m.SecretValue(l.one(key(other), other), "token"); set {
		t.Errorf("the other repository's extension has the secret %q", value)
	}
	if e := l.one(key(other), other); len(e.SecretsSet) != 0 {
		t.Errorf("and is told that %v are set", e.SecretsSet)
	}
	if got := call(other, "store.get", `{"key": "last"}`); strings.Contains(got, "release") {
		t.Errorf("it reads the other's store: %s", got)
	}
	if got := call(other, "files.read", `{"folder": "~own", "path": "plan.json"}`); !strings.HasPrefix(got, "refused") {
		t.Errorf("it reads the other's own files: %s", got)
	}

	// Storage lists both, each with its repository, whatever project is picked, and deletes only the one asked for.
	call(other, "files.write", `{"folder": "~own", "path": "theirs.json", "text": "[1, 2, 3]"}`)
	kept := l.m.OwnFiles()
	if len(kept) != 2 || kept[0].Extension != key(other) || kept[0].Project != other || kept[0].Name != "deploys" ||
		kept[1].Extension != key(mine) || kept[1].Project != mine {
		t.Fatalf("kept %+v", kept)
	}
	if err := l.m.RemoveOwnFiles(kept[0].ID); err != nil {
		t.Fatal(err)
	}
	if kept := l.m.OwnFiles(); len(kept) != 1 || kept[0].Extension != key(mine) {
		t.Fatalf("after deleting the other's: %+v", kept)
	}
	for _, bad := range []string{"deploys/../deploys", "deploys.", "deploys.0123456789abcdeg", "deploys.0123456789abcdef.0123456789abcdef", ".."} {
		if err := l.m.RemoveOwnFiles(bad); err != ErrNoOwnFiles {
			t.Errorf("%q: %v", bad, err)
		}
	}
}
