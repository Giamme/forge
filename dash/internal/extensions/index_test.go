package extensions

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"testing/iotest"
)

// indexLab is a repository on disk standing for GitHub's acme/tools, and an index file naming it.
func indexLab(t *testing.T, entries ...map[string]any) (*repoLab, string) {
	t.Helper()
	r := newRepo(t)
	saved := githubURL
	githubURL = func(repo string) string { return r.dir }
	t.Cleanup(func() { githubURL = saved })
	file := filepath.Join(t.TempDir(), "extensions.json")
	writeIndex(t, file, entries...)
	t.Setenv(IndexVariable, file)
	return r, file
}

// noName is a computer without a network: it cannot even look a name up.
type noName struct{}

func (noName) RoundTrip(r *http.Request) (*http.Response, error) {
	return nil, &net.OpError{Op: "dial", Net: "tcp", Err: &net.DNSError{Err: "no such host", Name: r.URL.Hostname(), IsNotFound: true}}
}

// breaksOff is a server that begins to answer and then falls silent.
type breaksOff struct{}

func (breaksOff) RoundTrip(*http.Request) (*http.Response, error) {
	body := io.MultiReader(strings.NewReader(`{"version": 1,`), iotest.ErrReader(context.DeadlineExceeded))
	return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(body)}, nil
}

func writeIndex(t *testing.T, file string, entries ...map[string]any) {
	t.Helper()
	data, _ := json.Marshal(map[string]any{"version": 1, "extensions": entries})
	if err := os.WriteFile(file, data, 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestTheIndexListsWhatCanBeInstalledAndKeepsACopy(t *testing.T) {
	r, file := indexLab(t)
	commit := r.commit("ext", fromRepo)
	writeIndex(t, file,
		map[string]any{"id": "shared", "name": "Shared", "repo": "acme/tools", "path": "ext", "commit": commit, "permissions": map[string]any{"runs": "read"}, "changes": []string{}},
		map[string]any{"id": "unpinned", "repo": "acme/tools", "path": "ext"},
		map[string]any{"id": "Bad", "repo": "acme/tools", "path": "ext", "commit": commit},
		map[string]any{"id": "escapes", "repo": "acme/tools", "path": "../x", "commit": commit},
		map[string]any{"id": "rooted", "repo": "acme/tools", "path": ".", "commit": commit},
	)
	l := newLab(t, nil)
	l.m.opts.Data = t.TempDir()
	x, err := l.m.Index(context.Background(), false)
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, e := range x.Extensions {
		ids = append(ids, e.ID)
	}
	if strings.Join(ids, ",") != "shared,rooted" || x.URL != file {
		t.Fatalf("listed %v from %s", ids, x.URL)
	}
	// Unreadable now: the copy kept answers, and says so.
	if err := os.WriteFile(file, []byte("{nope"), 0o600); err != nil {
		t.Fatal(err)
	}
	x, err = l.m.Index(context.Background(), true)
	if err != nil || x.Note == "" || len(x.Extensions) != 2 {
		t.Fatalf("from the copy: %+v %v", x, err)
	}
	// With no copy, it says the index could not be read.
	l.m.opts.Data = t.TempDir()
	if _, err := l.m.Index(context.Background(), false); !errors.Is(err, ErrNoIndex) {
		t.Fatalf("no index: %v", err)
	}
	// Without a network it says so in words, and not in Go's. So it does when the answer breaks off.
	t.Setenv(IndexVariable, "https://index.invalid/extensions.json")
	real := indexHTTPClient
	for network, why := range map[http.RoundTripper]string{noName{}: "no such host", breaksOff{}: "no answer in time"} {
		indexHTTPClient = &http.Client{Transport: network}
		_, err = l.m.Index(context.Background(), false)
		if want := "the index of extensions could not be read: index.invalid cannot be reached. This computer seems to be offline, or index.invalid is down (" + why + ")"; err == nil || err.Error() != want {
			t.Errorf("%T: %v, want %s", network, err, want)
		}
	}
	indexHTTPClient = real
	t.Setenv(IndexVariable, file)
	if err := os.WriteFile(file, []byte(`{"version": 2, "extensions": []}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := l.m.Index(context.Background(), true); err == nil || !strings.Contains(err.Error(), "version 2") {
		t.Fatalf("another version: %v", err)
	}
}

func TestTheIndexSaysWhenAnInstalledOneCameFromElsewhere(t *testing.T) {
	r, file := indexLab(t)
	writeIndex(t, file, map[string]any{"id": "shared", "repo": "acme/tools", "path": ".", "commit": r.commit("ext", fromRepo)})
	l := newLab(t, nil)
	l.m.opts.Data = t.TempDir()
	if _, problems, err := l.m.InstallFrom(context.Background(), filepath.Join(r.dir, "ext"), "", false); err != nil || problems != nil {
		t.Fatalf("%v %v", err, problems)
	}
	x, err := l.m.Index(context.Background(), true)
	if err != nil || !x.Extensions[0].Elsewhere || x.Extensions[0].Current || x.Extensions[0].Installed != "user:shared" {
		t.Fatalf("marked %+v %v", x.Extensions[0], err)
	}
	if got := x.Extensions[0].Place(); got != "acme/tools" {
		t.Fatalf("its place is %q", got)
	}
}

func TestAnInstallFromTheIndexIsPinnedAndFollowsTheIndex(t *testing.T) {
	r, file := indexLab(t)
	first := r.commit("ext", fromRepo)
	entry := map[string]any{"id": "shared", "repo": "acme/tools", "path": "ext", "commit": first}
	writeIndex(t, file, entry)
	l := newLab(t, nil)
	l.m.opts.Data = t.TempDir()

	e, problems, err := l.m.InstallFromIndex(context.Background(), "shared")
	if err != nil || problems != nil {
		t.Fatalf("%v %v", err, problems)
	}
	if e.State != StateConsent || e.Trust != TrustIndex || e.Origin == nil || e.Origin.Commit != first || e.Origin.Index != "shared" {
		t.Fatalf("installed %+v %+v", e, e.Origin)
	}
	if _, _, err := l.m.InstallFromIndex(context.Background(), "shared"); !errors.Is(err, ErrInstalled) {
		t.Fatalf("twice: %v", err)
	}
	if _, _, err := l.m.InstallFromIndex(context.Background(), "nothing"); !errors.Is(err, ErrNotInIndex) {
		t.Fatalf("not in the index: %v", err)
	}
	if x, _ := l.m.Index(context.Background(), false); !x.Extensions[0].Current || x.Extensions[0].Installed != "user:shared" {
		t.Fatalf("marked %+v", x.Extensions[0])
	}
	if _, err := l.m.Allow(e.Key, "", e.Digest); err != nil {
		t.Fatal(err)
	}

	// A newer commit upstream is not taken until the index pins it.
	newer := r.commit("ext", strings.Replace(fromRepo, `"panels"`, `"permissions": {"runs": true}, "panels"`, 1))
	if u, _, err := l.m.Update(context.Background(), e.Key, "", false); err != nil || u.Updated {
		t.Fatalf("before the index moved: %+v %v", u, err)
	}
	if _, _, err := l.m.Update(context.Background(), e.Key, "main", false); err == nil {
		t.Fatal("a ref of the user's own replaced the index's")
	}
	entry["commit"] = newer
	writeIndex(t, file, entry)
	if u, _, err := l.m.Update(context.Background(), e.Key, "", true); err != nil || u.Updated || u.To != newer {
		t.Fatalf("looked: %+v %v", u, err)
	}
	if x, _ := l.m.Index(context.Background(), true); x.Extensions[0].Current || x.Extensions[0].Elsewhere || x.Extensions[0].Installed == "" {
		t.Fatalf("marked, with an update in the index: %+v", x.Extensions[0])
	}
	if u, _, err := l.m.Update(context.Background(), e.Key, "", false); err != nil || !u.Updated || u.To != newer {
		t.Fatalf("updated: %+v %v", u, err)
	}
	if got := l.one(e.Key, ""); got.State != StateChanged || got.Origin.Commit != newer || got.Trust != TrustIndex {
		t.Fatalf("after the index moved to a commit asking for more: %s %+v", got.State, got.Origin)
	}
}

func TestAnExtensionForANewerForgeWaitsForIt(t *testing.T) {
	r, file := indexLab(t)
	first := r.commit("ext", fromRepo)
	later := r.commit("ext", strings.Replace(fromRepo, `"forge_dash_extension": 1`, `"forge_dash_extension": `+strconv.Itoa(Version+1)+`, "holograms": []`, 1))
	list := func(commit string, contract int) {
		entry := map[string]any{"id": "shared", "repo": "acme/tools", "path": "ext", "commit": commit}
		if contract > 0 {
			entry["contract"] = contract
		}
		writeIndex(t, file, entry)
	}
	l := newLab(t, nil)
	l.m.opts.Data = t.TempDir()
	marked := func() IndexEntry {
		t.Helper()
		x, err := l.m.Index(context.Background(), true)
		if err != nil || len(x.Extensions) != 1 {
			t.Fatalf("%+v %v", x, err)
		}
		return x.Extensions[0]
	}

	list(later, Version+1)
	if !marked().Newer {
		t.Fatal("the index does not say that it needs a newer forge")
	}
	if _, _, err := l.m.InstallFromIndex(context.Background(), "shared"); !errors.Is(err, ErrNewer) {
		t.Fatalf("installed: %v", err)
	}
	// Where the index does not say it, the extension does.
	list(later, 0)
	if marked().Newer {
		t.Fatal("the index says what it does not know")
	}
	_, problems, err := l.m.InstallFromIndex(context.Background(), "shared")
	if said := Why(err, problems); !strings.HasPrefix(said, "it is made for a newer forge") || !strings.HasSuffix(said, "Update forge first (forge update)") {
		t.Fatalf("said %q", said)
	}
	if entries, _ := os.ReadDir(l.m.opts.Dir); len(entries) != 0 {
		t.Fatalf("put in all the same: %v", entries)
	}

	// The one that is here goes on when the index moves past this app.
	list(first, 1)
	if marked().Newer {
		t.Fatal("one for this app is called newer")
	}
	e, _, err := l.m.InstallFromIndex(context.Background(), "shared")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := l.m.Allow(e.Key, "", e.Digest); err != nil {
		t.Fatal(err)
	}
	list(later, Version+1)
	for _, look := range []bool{true, false} {
		if u, _, err := l.m.Update(context.Background(), e.Key, "", look); !errors.Is(err, ErrNewer) || u.Updated {
			t.Fatalf("look %v: %+v %v", look, u, err)
		}
	}
	if x := marked(); !x.Newer || x.Current || x.Installed != e.Key {
		t.Fatalf("marked %+v", x)
	}
	if got := l.one(e.Key, ""); got.State != StateOn || got.Origin.Commit != first {
		t.Fatalf("after the index moved: %s %+v", got.State, got.Origin)
	}
}
