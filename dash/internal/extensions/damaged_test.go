package extensions

import (
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The files beside the extensions: what the user accepted, what the extensions keep, their secrets. A file
// that cannot be read for a while is not empty, and nothing is written in its place.

// away puts a folder where the file is, which cannot be read as one by anybody (root can read a file
// without permissions), and returns what brings the file back.
func away(t *testing.T, path string) (back func()) {
	t.Helper()
	if err := os.Rename(path, path+".away"); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(path, 0o755); err != nil {
		t.Fatal(err)
	}
	return func() {
		t.Helper()
		if err := os.Remove(path); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(path+".away", path); err != nil {
			t.Fatal(err)
		}
	}
}

func reopen(t *testing.T, l *lab) (*Manager, string) {
	t.Helper()
	return Open(l.m.opts)
}

func TestConsentThatCannotBeReadIsNotWrittenOver(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	hi := `{"forge_dash_extension": 1, "id": "hi", "name": "Hi"}`
	writeExtension(t, filepath.Join(l.m.Folder(), "hi"), hi)
	back := away(t, l.m.opts.Consent)

	m, note := reopen(t, l)
	if !strings.Contains(note, "cannot be read") || !strings.HasSuffix(note, "every extension is off") {
		t.Fatalf("note %q", note)
	}
	if got, _ := m.Find(e.Key, ""); got.State != StateConsent {
		t.Fatalf("it is %s without a consent that was read", got.State)
	}
	other, _ := m.Find("user:hi", "")
	if _, err := m.Allow("user:hi", "", other.Digest); err == nil || !strings.Contains(err.Error(), "cannot be read") {
		t.Fatalf("a card was accepted: %v", err)
	}

	back()
	if got, _ := m.Find(e.Key, ""); got.State != StateOn {
		t.Fatalf("it is %s once the file can be read again", got.State)
	}
	if _, err := m.Allow("user:hi", "", other.Digest); err != nil {
		t.Fatal(err)
	}
	if again, _ := reopen(t, l); len(again.consent) != 2 {
		t.Fatalf("holds %v", again.consent)
	}
}

func TestWhatAnotherProgramAcceptedOrTookBackCountsAtOnce(t *testing.T) {
	// forge dash ext writes the file itself when the app does not answer in time.
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	cli, _ := reopen(t, l)
	if _, err := cli.SetOn(e.Key, "", false); err != nil {
		t.Fatal(err)
	}
	if got := l.one(e.Key, ""); got.State != StateOff {
		t.Fatalf("turned off by another, and it is %s here", got.State)
	}
	if err := cli.Remove(e.Key); err != nil {
		t.Fatal(err)
	}
	writeExtension(t, filepath.Join(l.m.Folder(), "plain"), plain, "index.html")
	if got := l.one(e.Key, ""); got.State != StateConsent {
		t.Fatalf("removed by another and added again, it is %s without its card", got.State)
	}
	// A file that went leaves what this app knows, as it is while a sync tool replaces it.
	if _, err := l.m.Allow(e.Key, "", l.one(e.Key, "").Digest); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(l.m.opts.Consent); err != nil {
		t.Fatal(err)
	}
	if got := l.one(e.Key, ""); got.State != StateOn {
		t.Fatalf("the file went for a moment, and it is %s", got.State)
	}
}

func TestAStoreThatCannotBeReadIsNotEmpty(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	found := func(key string) bool {
		t.Helper()
		answer, err := l.call(e.Key, "store.get", `{"key": "`+key+`"}`)
		if err != nil {
			t.Fatal(err)
		}
		return answer.Result.(map[string]any)["found"].(bool)
	}
	if _, err := l.call(e.Key, "store.set", `{"key": "a", "value": 1}`); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(l.config, "extension-data", "plain", "store.json")
	back := away(t, file)
	for _, method := range []string{"store.get", "store.set", "store.remove", "store.keys"} {
		if _, err := l.call(e.Key, method, `{"key": "a", "value": 2}`); err == nil || err.Kind != KindUnavailable || !strings.Contains(err.Message, "cannot be read") {
			t.Errorf("%s: %v", method, err)
		}
	}
	back()
	if !found("a") {
		t.Fatal("it is empty")
	}

	// One that is not valid starts again, and what was in it stays beside it, outside the storage limit.
	broken := `{"a": 1, ` + strings.Repeat(" ", Bridge.Limits.Storage)
	if err := os.WriteFile(file, []byte(broken), 0o600); err != nil {
		t.Fatal(err)
	}
	if found("a") {
		t.Fatal("it was read")
	}
	if _, err := l.call(e.Key, "store.set", `{"key": "b", "value": 3}`); err != nil {
		t.Fatal(err)
	}
	aside, _ := fs.Glob(os.DirFS(filepath.Dir(file)), filepath.Base(file)+".broken-*")
	if len(aside) != 1 {
		t.Fatalf("aside: %v", aside)
	}
	if data, _ := os.ReadFile(filepath.Join(filepath.Dir(file), aside[0])); string(data) != broken {
		t.Fatal("what was in it is lost")
	}
}

func TestSecretsThatCannotBeReadAreNotLost(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("github", good, goodFiles...)
	if _, err := l.m.SetSecret(e.Key, "", "token", "s3cr3t"); err != nil {
		t.Fatal(err)
	}
	back := away(t, l.m.secretsFile(e))
	if _, err := l.m.SetSecret(e.Key, "", "token", "other"); err == nil || !strings.Contains(err.Error(), "cannot be read") || strings.Contains(err.Error(), "other") {
		t.Fatalf("%v", err)
	}
	back()
	if value, ok := l.m.SecretValue(e, "token"); !ok || value != "s3cr3t" {
		t.Fatalf("%q %v", value, ok)
	}
	// A broken one is not kept beside the next: it is secret.
	if err := os.WriteFile(l.m.secretsFile(e), []byte(`{"token": "s3cr`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := l.m.SetSecret(e.Key, "", "token", "new"); err != nil {
		t.Fatal(err)
	}
	if left, _ := fs.Glob(os.DirFS(filepath.Dir(l.m.secretsFile(e))), filepath.Base(l.m.secretsFile(e))+"?*"); len(left) != 0 {
		t.Fatalf("left beside it: %v", left)
	}
}
