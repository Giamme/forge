package extensions

import (
	"context"
	"errors"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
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
		// GitHub's own spellings: a repository's page, what its clone key copies, a link to a folder in it.
		"https://github.com/acme/board":                                          {Repo: "acme/board", URL: "https://github.com/acme/board.git"},
		"https://github.com/acme/board.git@v1":                                   {Repo: "acme/board", URL: "https://github.com/acme/board.git", Ref: "v1"},
		"github.com/acme/board/":                                                 {Repo: "acme/board", URL: "https://github.com/acme/board.git"},
		"git@github.com:acme/board.git":                                          {Repo: "acme/board", URL: "https://github.com/acme/board.git"},
		"https://github.com/acme/board/tree/dev":                                 {Repo: "acme/board", URL: "https://github.com/acme/board.git", Ref: "dev"},
		"https://github.com/acme/board/tree/main/ext/tides/":                     {Repo: "acme/board", URL: "https://github.com/acme/board.git", Ref: "main", Path: "ext/tides"},
		"https://github.com/acme/board/blob/main/ext/tides/forge-extension.json": {Repo: "acme/board", URL: "https://github.com/acme/board.git", Ref: "main", Path: "ext/tides"},
	} {
		got, err := ParseRepo(spec)
		if err != nil || got != want {
			t.Errorf("%s: %+v %v", spec, got, err)
		}
	}
	for _, bad := range []string{
		"-acme/board", "acme/board@--upload-pack=touch", "acme/board@a..b", "acme/board@", "ssh://host/a/b", "git@host:a/b",
		"file:///tmp/repo", "/tmp/repo", "http://host/a/b", "https://user@host/a/b", "https://host/a/../b", "https://host",
		"https://github.com/acme/board/tree/main/../x", "https://github.com/acme/board/tree/--x", "https://github.com/acme/board/tree/main/.git", "https://github.com/acme",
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

func newRepo(t *testing.T, how ...string) *repoLab {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("no git")
	}
	allowLocal.Store(true)
	t.Cleanup(func() { allowLocal.Store(false) })
	r := &repoLab{t: t, dir: t.TempDir()}
	r.git(append([]string{"init", "--quiet", "--initial-branch=main"}, how...)...)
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

// A host that takes the connection and never says a word: git's own helper holds it, and waits as long.
func TestAHostThatNeverAnswersIsGivenUp(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	let := make(chan struct{}, 8) // a connection that git let go
	go func() {
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go func() {
				_, _ = io.Copy(io.Discard, conn)
				conn.Close()
				let <- struct{}{}
			}()
		}
	}()
	o, err := ParseRepo("https://" + listener.Addr().String() + "/a/b")
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("NO_PROXY", "127.0.0.1")
	t.Setenv("no_proxy", "127.0.0.1")
	scratch := t.TempDir()
	for what, ask := range map[string]func(ctx context.Context) error{
		"fetch":  func(ctx context.Context) error { _, err := FetchRepo(ctx, &o, scratch); return err },
		"latest": func(ctx context.Context) error { _, err := Latest(ctx, o); return err },
	} {
		ctx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
		answered := make(chan error, 1)
		go func() { answered <- ask(ctx) }()
		select {
		case err := <-answered:
			if err == nil || !strings.Contains(err.Error(), "did not end in time") {
				t.Errorf("%s: %v", what, err)
			}
		case <-time.After(20 * time.Second):
			t.Fatalf("%s still waits for the host", what)
		}
		cancel()
		select {
		case <-let:
		case <-time.After(10 * time.Second):
			t.Errorf("%s left a program that holds the connection", what)
		}
	}
	if left, _ := os.ReadDir(scratch); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := Latest(ctx, o); err == nil || !strings.Contains(err.Error(), "was stopped") {
		t.Errorf("a call that was given up: %v", err)
	}
}

// What an install that a crash cut short left in the folder goes at the next start, and an extension that was being
// replaced is not lost.
func TestWhatAnInstallThatWasCutShortLeftIsCleared(t *testing.T) {
	l := newLab(t, nil)
	folder := l.m.Folder()
	now := l.m.opts.Now()
	at := func(name string) string { return filepath.Join(folder, name) }
	for _, name := range []string{".fetching-123", ".adding-shared-0123456789ab", ".removing-shared-0123456789ab", ".removing-lost-0123456789ab", ".fetching-456", ".mine", ".adding-notes"} {
		writeExtension(t, at(name), fromRepo, "index.html")
		made := now.Add(-2 * time.Hour)
		if name == ".fetching-456" {
			made = now.Add(-time.Minute)
		}
		if err := os.Chtimes(at(name), made, made); err != nil {
			t.Fatal(err)
		}
	}
	writeExtension(t, at("shared"), fromRepo, "index.html")
	l.m.Tidy()
	var left []string
	entries, _ := os.ReadDir(folder)
	for _, entry := range entries {
		left = append(left, entry.Name())
	}
	// The one that a command may be fetching right now stays, and what is not the app's.
	if want := ".adding-notes .fetching-456 .mine lost shared"; strings.Join(left, " ") != want {
		t.Errorf("left %v, not %s", left, want)
	}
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

// A repository names its commits by SHA-1, as all on GitHub do, or by SHA-256, and git fetches only between two of a
// kind. Which one it begins by itself is up to its version (SHA-256 from 3.0 on) and to the user's settings.
func TestAnExtensionComesFromARepositoryOfEitherKind(t *testing.T) {
	for kind, letters := range map[string]int{"sha1": 40, "sha256": 64} {
		for _, own := range []string{"sha1", "sha256"} {
			t.Run(kind+" to a git that begins "+own, func(t *testing.T) {
				home := t.TempDir()
				if err := os.WriteFile(filepath.Join(home, ".gitconfig"), []byte("[init]\n\tdefaultObjectFormat = "+own+"\n"), 0o600); err != nil {
					t.Fatal(err)
				}
				t.Setenv("HOME", home)
				r := newRepo(t, "--object-format="+kind)
				commit := r.commit("", fromRepo)
				for _, ref := range []string{"", "main", commit} {
					o := Origin{Repo: "acme/shared", URL: r.dir, Ref: ref}
					dir, err := FetchRepo(context.Background(), &o, t.TempDir())
					if err != nil {
						t.Errorf("%q: %v", ref, err)
						continue
					}
					if _, err := os.Stat(filepath.Join(dir, "forge-extension.json")); err != nil || o.Commit != commit || len(commit) != letters {
						t.Errorf("%q: %v, %q of %q", ref, err, o.Commit, commit)
					}
				}
			})
		}
	}
}

func TestAnExtensionInAFolderOfARepositoryIsFound(t *testing.T) {
	r := newRepo(t)
	githubURL = func(string) string { return r.dir }
	t.Cleanup(func() { githubURL = func(repo string) string { return "https://github.com/" + repo + ".git" } })
	r.commit("ext/tides", fromRepo)
	l := newLab(t, nil)
	ctx := context.Background()
	// It has one, so that is the one meant; its folder is kept, and an update follows it when it moves.
	e, _, err := l.m.InstallFrom(ctx, " https://github.com/acme/tides ", "", false)
	if err != nil || e.ID != "shared" || e.State != StateConsent || e.Origin.Path != "ext/tides" || e.Origin.Repo != "acme/tides" {
		t.Fatalf("the one in a folder: %+v %v", e, err)
	}
	if _, _, err := l.m.InstallFrom(ctx, "acme/tides", "", false); !errors.Is(err, ErrInstalled) {
		t.Errorf("twice: %v", err)
	}
	if _, _, err := l.m.InstallFrom(ctx, "acme/tides", "", true); err != nil {
		t.Errorf("in its place: %v", err)
	}
	r.git("mv", "ext", "extensions")
	r.commit("extensions/other", strings.Replace(fromRepo, `"shared"`, `"other"`, 1))
	if u, _, err := Update(ctx, e.Dir, "", false, time.Now()); err != nil || !u.Updated || l.one(e.Key, "").Origin.Path != "extensions/tides" {
		t.Errorf("after its folder moved: %+v %v", u, err)
	}
	// Of two, neither is taken by itself: both are named.
	var elsewhere *ElsewhereError
	_, _, err = l.m.InstallFrom(ctx, "acme/tides", "", true)
	if want := []Found{{Path: "extensions/other", ID: "other", Name: "Shared"}, {Path: "extensions/tides", ID: "shared", Name: "Shared"}}; !errors.As(err, &elsewhere) || !reflect.DeepEqual(elsewhere.Found, want) {
		t.Errorf("of two: %v", err)
	}
	if _, _, err := l.m.InstallFrom(ctx, "acme/tides", "extensions/none", false); !errors.As(err, &elsewhere) || err.Error() != "acme/tides has no extension in extensions/none; it has 2: extensions/other, extensions/tides" {
		t.Errorf("a folder that is not there: %v", err)
	}
	if e, _, err := l.m.InstallFrom(ctx, "acme/tides/tree/main/extensions/other", "", false); err == nil {
		t.Errorf("a link without its host was taken: %+v", e)
	}
	if e, _, err := l.m.InstallFrom(ctx, "github.com/acme/tides/tree/main/extensions/other", "", false); err != nil || e.ID != "other" || e.Origin.Ref != "main" {
		t.Errorf("a link to the folder: %+v %v", e.Origin, err)
	}
	// A folder of this computer, by its whole path; and what is neither.
	writeExtension(t, filepath.Join(r.dir, "local"), strings.Replace(fromRepo, `"shared"`, `"local"`, 1), "index.html")
	if e, _, err := l.m.InstallFrom(ctx, filepath.Join(r.dir, "local"), "", false); err != nil || e.ID != "local" || e.Origin != nil {
		t.Errorf("a folder: %+v %v", e, err)
	}
	if _, _, err := l.m.InstallFrom(ctx, filepath.Join(r.dir, "gone"), "", false); err == nil || !strings.Contains(err.Error(), "there is no folder") {
		t.Errorf("a folder that is not there: %v", err)
	}
	for _, neither := range []string{"tides", "./local", "", "ssh://host/a/b"} {
		if _, _, err := l.m.InstallFrom(ctx, neither, "", false); !errors.Is(err, ErrNoPlace) {
			t.Errorf("%q: %v", neither, err)
		}
	}
	// What git says of a repository or a ref that is not there is said of them.
	for ref, want := range map[string]string{"none": "acme/tides has no branch, tag or commit named none", "44d331d": "a commit is given in full"} {
		if _, _, err := l.m.InstallFrom(ctx, "acme/tides@"+ref, "", false); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v", ref, err)
		}
	}
	for said, want := range map[string]string{
		"fatal: could not read Username for 'https://github.com': terminal prompts disabled": "there is no public repository acme/tides",
		"remote: Repository not found.\nfatal: repository 'https://github.com/x/' not found": "there is no public repository acme/tides",
		"fatal: unable to access 'https://x/': Could not resolve host: github.com":           "acme/tides could not be fetched: GitHub cannot be reached. This computer seems to be offline, or GitHub is down (could not resolve host)",
		"fatal: unable to access 'https://x/': Failed to connect to github.com port 443":     "GitHub is down (failed to connect)",
	} {
		if err := notFetched(Origin{Repo: "acme/tides", URL: "https://github.com/acme/tides"}, errors.New(said)); !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v", said, err)
		}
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
