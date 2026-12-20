package extensions

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestARepositoryIsNamedPlainly(t *testing.T) {
	for spec, want := range map[string]Origin{
		"acme/board":                       {Repo: "acme/board", URL: "https://github.com/acme/board.git"},
		"acme/board.git@v1.2.0":            {Repo: "acme/board", URL: "https://github.com/acme/board.git", Ref: "v1.2.0"},
		"acme/board@feat/x":                {Repo: "acme/board", URL: "https://github.com/acme/board.git", Ref: "feat/x"},
		"https://git.example.com/a/b":      {Repo: "https://git.example.com/a/b", URL: "https://git.example.com/a/b"},
		"https://git.example.com/a/b@main": {Repo: "https://git.example.com/a/b", URL: "https://git.example.com/a/b", Ref: "main"},
	} {
		got, err := ParseRepo(spec)
		if err != nil || got != want {
			t.Errorf("%s: %+v %v", spec, got, err)
		}
	}
	for _, bad := range []string{
		"-acme/board", "acme/board@--upload-pack=touch", "acme/board@a..b", "acme/board@", "ssh://host/a/b", "git@github.com:a/b",
		"file:///tmp/repo", "/tmp/repo", "http://host/a/b", "https://user@host/a/b", "https://host/a/../b", "https://host",
	} {
		if _, err := ParseRepo(bad); err == nil {
			t.Errorf("%q was taken", bad)
		}
	}
	for _, bad := range []string{"../x", ".git", "a/.hidden", "/abs", "a//b"} {
		if CheckPath(bad) == nil {
			t.Errorf("the path %q was taken", bad)
		}
	}
}

// repoLab is a git repository on disk with an extension in it, for tests that install from one.
type repoLab struct {
	t   *testing.T
	dir string
}

func newRepo(t *testing.T) *repoLab {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("no git")
	}
	allowLocal = true
	t.Cleanup(func() { allowLocal = false })
	r := &repoLab{t: t, dir: t.TempDir()}
	r.git("init", "--quiet", "--initial-branch=main")
	return r
}

func (r *repoLab) git(args ...string) string {
	r.t.Helper()
	cmd := exec.Command("git", append([]string{"-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false"}, args...)...)
	cmd.Dir = r.dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		r.t.Fatalf("git %v: %v %s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

// commit writes the extension's manifest (in sub, when given) and commits it; it returns the commit.
func (r *repoLab) commit(sub, manifest string) string {
	r.t.Helper()
	writeExtension(r.t, filepath.Join(r.dir, sub), manifest, "index.html")
	r.git("add", "-A")
	r.git("commit", "--quiet", "-m", "change")
	return r.git("rev-parse", "HEAD")
}

const fromRepo = `{"forge_dash_extension": 1, "id": "shared", "name": "Shared", "panels": [{"id": "main", "title": "Main", "page": "index.html"}]}`

func TestAnExtensionComesFromARepositoryPinnedToACommit(t *testing.T) {
	r := newRepo(t)
	first := r.commit("", fromRepo)
	l := newLab(t, nil)
	o, err := ParseRepo(r.dir + "@main")
	if err != nil {
		t.Fatal(err)
	}
	done, problems, err := AddFromRepo(context.Background(), o, l.m.Folder(), false, time.Now())
	if err != nil || problems != nil {
		t.Fatalf("%v %v", err, problems)
	}
	if done.ID != "shared" || done.Origin == nil || done.Origin.Commit != first || done.Origin.Ref != "main" {
		t.Fatalf("added %+v", done)
	}
	e := l.one("user:shared", "")
	if e.State != StateConsent || e.Origin == nil || e.Origin.Commit != first || e.Trust != TrustFolder {
		t.Fatalf("listed %+v", e)
	}
	// What it was installed from is the app's note, not the extension's file: not hashed, not served.
	if _, err := os.Stat(filepath.Join(e.Dir, ".git")); err == nil {
		t.Error("the repository's .git came along")
	}
	writeExtension(t, filepath.Join(l.m.Folder(), "copy"), fromRepo, "index.html")
	if copied := l.one("user:copy", ""); copied.Hash != e.Hash {
		t.Error("the origin file is part of the extension's hash")
	}
	entries, _ := os.ReadDir(l.m.Folder())
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".") {
			t.Errorf("left behind: %s", entry.Name())
		}
	}
	if _, _, err := AddFromRepo(context.Background(), o, l.m.Folder(), false, time.Now()); err == nil {
		t.Error("added twice without --replace")
	}

	// A commit pinned is a commit kept: there is nothing newer to look for.
	pinned := o
	pinned.Ref = first
	if latest, err := Latest(context.Background(), pinned); err != nil || latest != first {
		t.Errorf("pinned: %s %v", latest, err)
	}
}

func TestAnUpdateThatAsksForMoreIsOffUntilItsCardIsAccepted(t *testing.T) {
	r := newRepo(t)
	first := r.commit("ext", fromRepo)
	l := newLab(t, nil)
	o, _ := ParseRepo(r.dir)
	o.Path = "ext"
	if _, _, err := AddFromRepo(context.Background(), o, l.m.Folder(), false, time.Now()); err != nil {
		t.Fatal(err)
	}
	e := l.one("user:shared", "")
	if _, err := l.m.Allow(e.Key, "", e.Digest); err != nil {
		t.Fatal(err)
	}

	// Nothing new: up to date, and looking changes nothing.
	if u, _, err := Update(context.Background(), e.Dir, "", false, time.Now()); err != nil || u.Updated || u.From != first || u.To != first {
		t.Fatalf("up to date: %+v %v", u, err)
	}
	// A new commit that asks for nothing new: put in, and it stays on.
	second := r.commit("ext", strings.Replace(fromRepo, `"Shared"`, `"Shared, again"`, 1))
	if u, _, err := Update(context.Background(), e.Dir, "", true, time.Now()); err != nil || u.Updated || u.To != second {
		t.Fatalf("looked: %+v %v", u, err)
	}
	if got := l.one(e.Key, ""); got.Origin.Commit != first || got.Name != "Shared" {
		t.Fatalf("looking changed it: %+v", got.Origin)
	}
	if u, _, err := Update(context.Background(), e.Dir, "", false, time.Now()); err != nil || !u.Updated || u.To != second {
		t.Fatalf("updated: %+v %v", u, err)
	}
	if got := l.one(e.Key, ""); got.State != StateOn || got.Name != "Shared, again" || got.Origin.Commit != second || got.Origin.Path != "ext" {
		t.Fatalf("after an update asking for nothing new: %s %+v", got.State, got.Origin)
	}
	// One that asks for more: off, with what was allowed beside what it asks now.
	third := r.commit("ext", strings.Replace(fromRepo, `"panels"`, `"permissions": {"runs": true}, "panels"`, 1))
	if u, _, err := Update(context.Background(), e.Dir, "", false, time.Now()); err != nil || !u.Updated || u.To != third {
		t.Fatalf("updated: %+v %v", u, err)
	}
	got := l.one(e.Key, "")
	if got.State != StateChanged || got.Allowed == nil || !strings.Contains(string(got.Asks), `"runs":"read"`) || strings.Contains(string(got.Allowed), `"runs"`) {
		t.Fatalf("after an update asking for more: %s allowed %s asks %s", got.State, got.Allowed, got.Asks)
	}
	// A ref named for the update; an update that has problems, or is another extension, is not put in.
	r.git("tag", "v1", second)
	if u, _, err := Update(context.Background(), e.Dir, "v1", false, time.Now()); err != nil || u.To != second || l.one(e.Key, "").Origin.Ref != "v1" {
		t.Fatalf("to a tag: %+v %v", u, err)
	}
	r.commit("ext", `{"forge_dash_extension": 1, "id": "shared", "name": "Shared", "unknown": true}`)
	if _, problems, err := Update(context.Background(), e.Dir, "main", false, time.Now()); err == nil || len(problems) == 0 {
		t.Fatalf("an update with problems: %v %v", err, problems)
	}
	r.commit("ext", strings.Replace(fromRepo, `"shared"`, `"other"`, 1))
	if _, _, err := Update(context.Background(), e.Dir, "main", false, time.Now()); err == nil || !strings.Contains(err.Error(), `"other"`) {
		t.Fatalf("another extension: %v", err)
	}
	if got := l.one(e.Key, ""); got.Origin.Commit != second {
		t.Fatalf("a refused update left %+v", got.Origin)
	}
	// One copied from a folder has nothing to be updated from.
	writeExtension(t, filepath.Join(l.m.Folder(), "plain"), plain, "index.html")
	if _, _, err := Update(context.Background(), filepath.Join(l.m.Folder(), "plain"), "", false, time.Now()); err == nil {
		t.Error("a folder's extension was updated")
	}
}
