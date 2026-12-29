package extensions

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"github.com/Giamme/forge/dash/internal/proc"
	"github.com/Giamme/forge/dash/internal/reach"
)

// OriginName is the file an extension installed from a repository keeps beside its manifest: which
// repository, which ref and which commit it came from. A dot file, so it is not part of the
// extension's hash, is never served to its frames, and no install copies it.
const OriginName = ".forge-origin.json"

// Origin is where an installed extension came from.
type Origin struct {
	// Repo is what was asked for: owner/repo (on GitHub) or an https address of a git repository.
	Repo string `json:"repo"`
	// URL is the address fetched; Path the extension's folder inside the repository ("" for its root).
	URL  string `json:"url"`
	Path string `json:"path,omitempty"`
	// Ref is what was asked for ("" for the repository's default branch); Commit what it was then.
	Ref    string    `json:"ref,omitempty"`
	Commit string    `json:"commit"`
	At     time.Time `json:"at"`
	// Index is the extension's id in the index (Giamme/forge-skills) when it was installed from
	// there: its updates follow the commit the index pins.
	Index string `json:"index,omitempty"`
}

var (
	// owner/repo[@ref], as GitHub spells its names.
	repoSpec = regexp.MustCompile(`^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/([A-Za-z0-9._-]{1,100})(?:@(.+))?$`)
	// A ref is a branch, a tag or a commit: no option, no "..", nothing a shell or git reads otherwise.
	refName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/+-]{0,199}$`)
	// An extension's id, as the manifest's schema has it.
	idPattern = regexp.MustCompile(`^[a-z][a-z0-9-]{1,31}$`)
	// A commit as git spells it in full.
	commitName = regexp.MustCompile(`^[0-9a-f]{40}([0-9a-f]{24})?$`)
	// The start of a commit, as git and GitHub show it: a fetch does not take it.
	shortCommit = regexp.MustCompile(`^[0-9a-f]{7,39}$`)
	// The folder inside the repository: plain names, no dot part.
	pathName = regexp.MustCompile(`^[A-Za-z0-9_-][A-Za-z0-9._-]*(/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$`)
	// A repository on GitHub as its page, its clone key and a link into it spell it: with what stands after
	// owner/repo in a link ("/tree/main/extensions/x"), when something does.
	onGitHub = regexp.MustCompile(`^(?:(?:https://)?(?:www\.)?github\.com/|git@github\.com:|ssh://git@github\.com/)([^/@]+/[^/@]+?)(?:\.git)?/*(?:@(.*)|/(?:tree|blob)/([^/]+)/*(.*?)/*)?$`)
)

// ErrNotARepository says that a name is neither owner/repo[@ref] nor an https address.
var ErrNotARepository = errors.New("not a repository: give owner/repo, owner/repo@ref or an https address")

// allowLocal lets tests fetch from a repository on disk; the app and the command never do. It is read by every git,
// also by one that looks at a project in the background while the next test sets it.
var allowLocal atomic.Bool

// ParseRepo reads owner/repo[@ref] or https://host/path[@ref] into an Origin to fetch: Repo, URL
// and Ref set. A repository on GitHub may also be given as its page's address, as the address its clone key
// copies, or as a link to a folder in it, which sets Path (a ref with a / in it goes after an @).
func ParseRepo(spec string) (Origin, error) {
	spec = strings.TrimSpace(spec)
	inside := ""
	if m := onGitHub.FindStringSubmatch(spec); m != nil {
		spec = m[1]
		if ref := m[2] + m[3]; ref != "" {
			spec += "@" + ref
		}
		inside = strings.TrimSuffix(strings.TrimSuffix(m[4], ManifestName), "/")
		if err := CheckPath(inside); err != nil {
			return Origin{}, err
		}
	}
	if m := repoSpec.FindStringSubmatch(spec); m != nil {
		o := Origin{Repo: m[1] + "/" + strings.TrimSuffix(m[2], ".git"), Ref: m[3], Path: inside}
		o.URL = githubURL(o.Repo)
		return o, checkRef(o.Ref)
	}
	address, ref := spec, ""
	if at := strings.LastIndex(spec, "@"); at > strings.LastIndex(spec, "/") {
		address, ref = spec[:at], spec[at+1:]
	}
	switch {
	case strings.HasPrefix(address, "https://"):
		rest := strings.TrimPrefix(address, "https://")
		host, _, _ := strings.Cut(rest, "/")
		if strings.ContainsAny(rest, "@?#\\ \t") || host == rest || strings.Contains(rest, "..") || strings.TrimPrefix(host, "www.") == "github.com" {
			return Origin{}, ErrNotARepository
		}
	case allowLocal.Load() && filepath.IsAbs(address):
	default:
		return Origin{}, ErrNotARepository
	}
	return Origin{Repo: address, URL: address, Ref: ref}, checkRef(ref)
}

func checkRef(ref string) error {
	if ref != "" && (!refName.MatchString(ref) || strings.Contains(ref, "..") || strings.HasSuffix(ref, ".lock")) {
		return fmt.Errorf("%q is not a branch, tag or commit", ref)
	}
	return nil
}

// CheckPath checks the folder of the extension inside a repository.
func CheckPath(p string) error {
	if p != "" && !pathName.MatchString(p) {
		return fmt.Errorf("%q is not a folder inside the repository (plain names joined by /)", p)
	}
	return nil
}

// git runs git as gitOutput does, and answers what it says without the blanks around it.
func git(ctx context.Context, dir string, args ...string) (string, error) {
	out, err := gitOutput(ctx, dir, args...)
	return strings.TrimSpace(out), err
}

// gitOutput runs git with no prompt, no config of the user's that runs programs, and no hooks. When ctx ends,
// so does git with the programs it started: one of them holds the connection, and waits for as long as the
// other side is silent.
func gitOutput(ctx context.Context, dir string, args ...string) (string, error) {
	full := append([]string{
		"-c", "core.hooksPath=" + os.DevNull, "-c", "protocol.allow=never", "-c", "protocol.https.allow=always",
		"-c", "protocol.file.allow=" + map[bool]string{true: "always", false: "never"}[allowLocal.Load()],
		"-c", "credential.helper=", "-c", "core.fsmonitor=false", "-c", "advice.detachedHead=false",
	}, args...)
	cmd := exec.Command("git", full...)
	cmd.Dir = dir
	cmd.Env = append(ActionEnv(os.Environ()), "GIT_CONFIG_NOSYSTEM=1", "GIT_ASKPASS=", "SSH_ASKPASS=", "GIT_LFS_SKIP_SMUDGE=1", "GIT_DEFAULT_HASH=sha1")
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	cmd.WaitDelay = stopGrace
	proc.Group(cmd)
	err := ctx.Err()
	if err == nil {
		err = proc.Start(cmd)
	}
	if err == nil {
		done := make(chan struct{})
		go func() {
			err = proc.Wait(cmd)
			close(done)
		}()
		select {
		case <-done:
		case <-ctx.Done():
			proc.Stop(cmd, done, stopGrace)
			<-done
		}
	}
	switch {
	case err == nil:
		return stdout.String(), nil
	case errors.Is(err, exec.ErrNotFound):
		return "", errors.New("installing from a repository needs git, and PATH has none")
	case errors.Is(ctx.Err(), context.DeadlineExceeded):
		return "", fmt.Errorf("git %s did not end in time: the repository's host answers too slowly, or not at all", args[0])
	case ctx.Err() != nil:
		return "", fmt.Errorf("git %s was stopped", args[0])
	}
	said := strings.TrimSpace(stderr.String())
	if len(said) > 400 {
		said = said[:400]
	}
	if said == "" {
		said = err.Error()
	}
	return "", fmt.Errorf("git %s: %s", args[0], said)
}

// FetchRepo gets o's repository at o.Ref (its default branch when empty) into a new folder under
// scratch, with no history, and fills in o.Commit. The caller removes the folder.
func FetchRepo(ctx context.Context, o *Origin, scratch string) (string, error) {
	if o.URL == "" {
		return "", ErrNotARepository
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	dir, err := os.MkdirTemp(scratch, ".fetching-")
	if err != nil {
		return "", err
	}
	fail := func(err error) (string, error) {
		_ = os.RemoveAll(dir)
		return "", err
	}
	want := o.Ref
	if want == "" {
		want = "HEAD"
	}
	get := func(how ...string) error {
		if _, err := git(ctx, dir, append([]string{"init", "--quiet"}, how...)...); err != nil {
			return err
		}
		// "--" ends the options: the URL and the ref are never read as one.
		if _, err := git(ctx, dir, "fetch", "--quiet", "--depth=1", "--no-tags", "--no-recurse-submodules", "--", o.URL, want); err != nil {
			return notFetched(*o, err)
		}
		return nil
	}
	// A repository names its commits by SHA-1, as all on GitHub do, or by SHA-256, and git fetches only between two of a
	// kind. The one here is of SHA-1 first (gitOutput sees to it: git begins with SHA-256 by itself from 3.0 on).
	err = get()
	if err != nil && (len(want) == 64 && commitName.MatchString(want) || strings.Contains(err.Error(), "mismatched algorithms")) {
		_ = os.RemoveAll(filepath.Join(dir, ".git"))
		err = get("--object-format=sha256")
	}
	if err != nil {
		return fail(err)
	}
	if _, err := git(ctx, dir, "checkout", "--quiet", "--detach", "FETCH_HEAD"); err != nil {
		return fail(err)
	}
	commit, err := git(ctx, dir, "rev-parse", "HEAD")
	if err != nil || !commitName.MatchString(commit) {
		return fail(fmt.Errorf("the fetched commit is unreadable: %v", err))
	}
	o.Commit = commit
	_ = os.RemoveAll(filepath.Join(dir, ".git"))
	return dir, nil
}

// Latest is the commit o.Ref names now in its repository, read without fetching any file.
func Latest(ctx context.Context, o Origin) (string, error) {
	if commitName.MatchString(o.Ref) {
		return o.Ref, nil // pinned to a commit: there is nothing newer to find
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	want := o.Ref
	if want == "" {
		want = "HEAD"
	}
	out, err := git(ctx, os.TempDir(), "ls-remote", "--", o.URL, want, "refs/heads/"+want, "refs/tags/"+want+"^{}", "refs/tags/"+want)
	if err != nil {
		return "", notFetched(o, err)
	}
	// A tag's own commit (^{}) wins over the tag object; otherwise the first line.
	first := ""
	for _, line := range strings.Split(out, "\n") {
		fields := strings.Fields(line)
		if len(fields) != 2 || !commitName.MatchString(fields[0]) {
			continue
		}
		if strings.HasSuffix(fields[1], "^{}") {
			return fields[0], nil
		}
		if first == "" {
			first = fields[0]
		}
	}
	if first == "" {
		return "", noRef(o)
	}
	return first, nil
}

// notFetched is why git did not reach o, in a sentence about the repository rather than about git.
func notFetched(o Origin, err error) error {
	said := err.Error()
	has := func(words ...string) bool {
		return slices.ContainsFunc(words, func(w string) bool { return strings.Contains(said, w) })
	}
	switch {
	case has("couldn't find remote ref", "not our ref"):
		return noRef(o)
	case has("could not read Username", "Authentication failed", "' not found", "terminal prompts disabled", "error: 403", "error: 401"):
		// Asked for a repository it does not show, GitHub asks for a password: it does not say which it is.
		return fmt.Errorf("there is no public repository %s: its name is another, or it is private (clone it, and add the folder)", o.Repo)
	}
	for _, why := range []string{"Could not resolve host", "Failed to connect", "Could not connect", "timed out"} {
		if has(why) {
			return fmt.Errorf("%s could not be fetched: %s", o.Repo, reach.Say(host(o.URL), strings.ToLower(why)))
		}
	}
	return fmt.Errorf("%s: %w", o.Repo, err)
}

func noRef(o Origin) error {
	switch {
	case o.Ref == "":
		return fmt.Errorf("%s has no commit yet", o.Repo)
	case shortCommit.MatchString(o.Ref):
		return fmt.Errorf("%s has no branch or tag named %s; a commit is given in full, with its 40 letters and digits", o.Repo, o.Ref)
	}
	return fmt.Errorf("%s has no branch, tag or commit named %s", o.Repo, o.Ref)
}

// Found is an extension in a repository: the folder it is in, and what its manifest calls it.
type Found struct {
	Path string `json:"path"`
	ID   string `json:"id,omitempty"`
	Name string `json:"name,omitempty"`
}

// ElsewhereError says that the folder asked for holds no extension, with those the repository has.
type ElsewhereError struct {
	Repo  string
	Path  string
	Found []Found
}

func (e *ElsewhereError) Error() string {
	where := e.Repo + " has no extension at its root"
	if e.Path != "" {
		where = fmt.Sprintf("%s has no extension in %s", e.Repo, e.Path)
	}
	folders := make([]string, len(e.Found))
	for i, f := range e.Found {
		folders[i] = f.Path
		if f.Path == "" {
			folders[i] = "its root"
		}
	}
	switch len(folders) {
	case 0:
		return where + ", and in no folder of it: there is no " + ManifestName
	case 1:
		return where + "; it has one in " + folders[0]
	}
	return fmt.Sprintf("%s; it has %d: %s", where, len(folders), strings.Join(folders, ", "))
}

// How far extensionsIn looks: folders inside folders, files and folders in all, and extensions listed.
const (
	lookDepth   = 4
	lookEntries = 20_000
	lookFound   = 20
)

// extensionsIn lists the extensions in the folder root, by their manifests.
func extensionsIn(root string) []Found {
	found := []Found{}
	seen := 0
	_ = filepath.WalkDir(root, func(name string, d fs.DirEntry, err error) error {
		if seen++; seen > lookEntries || len(found) >= lookFound {
			return fs.SkipAll
		}
		rel, relErr := filepath.Rel(root, name)
		if err != nil || relErr != nil {
			return nil
		}
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			if rel != "." && (strings.HasPrefix(d.Name(), ".") || d.Name() == "node_modules" || strings.Count(rel, "/") >= lookDepth) {
				return fs.SkipDir
			}
			return nil
		}
		if d.Name() != ManifestName || !d.Type().IsRegular() {
			return nil
		}
		f := Found{Path: strings.TrimSuffix(strings.TrimSuffix(rel, ManifestName), "/")}
		if data, err := readLimited(os.DirFS(filepath.Dir(name)), ManifestName, MaxManifest); err == nil {
			_ = json.Unmarshal(data, &f) // what it says of itself; the check of the one installed is strict
			f.Path = strings.TrimSuffix(strings.TrimSuffix(rel, ManifestName), "/")
		}
		if CheckPath(f.Path) == nil {
			found = append(found, f)
		}
		return nil
	})
	return found
}

// holdsManifest says that dir, a plain folder and no link to one, has a manifest at its root.
func holdsManifest(dir string) bool {
	if info, err := os.Lstat(dir); err != nil || !info.IsDir() {
		return false
	}
	_, err := os.Lstat(filepath.Join(dir, ManifestName))
	return err == nil
}

// ReadOrigin reads the origin an installed extension keeps; nil when it came from a folder.
func ReadOrigin(dir string) *Origin {
	data, err := readLimited(os.DirFS(dir), OriginName, 64<<10)
	if err != nil {
		return nil
	}
	var o Origin
	if json.Unmarshal(data, &o) != nil || o.URL == "" || !commitName.MatchString(o.Commit) {
		return nil
	}
	return &o
}

// Short is a commit as people read it.
func Short(commit string) string {
	if len(commit) > 7 {
		return commit[:7]
	}
	return commit
}

// AddFromRepo fetches o and installs the extension in its folder (o.Path) into dir, keeping o
// beside it. replace puts it in place of an installed one with the same id.
func AddFromRepo(ctx context.Context, o Origin, dir string, replace bool, now time.Time) (Installed, []Problem, error) {
	return addFromRepo(ctx, o, dir, replace, now, "")
}

// addFromRepo installs only when the extension's id is id, when id is given.
func addFromRepo(ctx context.Context, o Origin, dir string, replace bool, now time.Time, id string) (Installed, []Problem, error) {
	if err := CheckPath(o.Path); err != nil {
		return Installed{}, nil, err
	}
	if dir == "" {
		return Installed{}, nil, errors.New("there is no extensions folder")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return Installed{}, nil, err
	}
	fetched, err := FetchRepo(ctx, &o, dir)
	if err != nil {
		return Installed{}, nil, err
	}
	defer os.RemoveAll(fetched)
	inside := func(folder string) string { return filepath.Join(fetched, filepath.FromSlash(path.Clean(folder))) }
	from := inside(o.Path)
	if !holdsManifest(from) {
		// The one it has is the one meant, when no folder was named or it has the id looked for; else its folders
		// are named, to choose from.
		all := extensionsIn(fetched)
		fits := slices.DeleteFunc(slices.Clone(all), func(f Found) bool { return id != "" && f.ID != id })
		if len(fits) != 1 || (id == "" && o.Path != "") {
			return Installed{}, nil, &ElsewhereError{Repo: o.Repo, Path: o.Path, Found: all}
		}
		o.Path, from = fits[0].Path, inside(fits[0].Path)
	}
	if id != "" {
		if manifest, _ := Check(os.DirFS(from), from); manifest != nil && manifest.ID != id {
			return Installed{}, nil, fmt.Errorf("the repository's extension is now %q, not %q: add it as a new one", manifest.ID, id)
		}
	}
	o.At = now.UTC()
	return install(from, dir, replace, &o)
}

// UpdateResult says what Update found, and did.
type UpdateResult struct {
	ID      string `json:"id"`
	Repo    string `json:"repo"`
	Ref     string `json:"ref,omitempty"`
	From    string `json:"from"`
	To      string `json:"to"`
	Updated bool   `json:"updated"`
}

// Update looks for a newer commit of the ref the extension in folder was installed from (ref, when
// given, takes its place) and, unless only looking, installs that commit in place. The consent file is
// not touched: when the new commit asks for nothing new the extension stays on, and when it does, the
// app shows its card again with only the difference.
func Update(ctx context.Context, folder, ref string, look bool, now time.Time) (UpdateResult, []Problem, error) {
	o := ReadOrigin(folder)
	if o == nil {
		return UpdateResult{}, nil, ErrNoOrigin
	}
	if ref != "" {
		if err := checkRef(ref); err != nil {
			return UpdateResult{}, nil, err
		}
		o.Ref = ref
	}
	r := UpdateResult{ID: filepath.Base(folder), Repo: o.Repo, Ref: o.Ref, From: o.Commit}
	latest, err := Latest(ctx, *o)
	if err != nil {
		return r, nil, err
	}
	r.To = latest
	if latest == o.Commit || look {
		return r, nil, nil
	}
	if _, problems, err := addFromRepo(ctx, *o, filepath.Dir(folder), true, now, r.ID); err != nil {
		return r, problems, err
	}
	if o2 := ReadOrigin(folder); o2 != nil {
		r.To = o2.Commit
	}
	r.Updated = true
	return r, nil, nil
}

// ErrNoPlace says that what was typed names neither a repository nor a folder of this computer.
var ErrNoPlace = errors.New("name a repository (owner/repo, or its address) or a folder of this computer by its whole path")

// InstallFrom installs what a person named: a repository, as ParseRepo reads it, with the extension's folder in it
// (inside, which wins over a link's), or a folder of this computer by its whole path ("~" is the home folder). It is
// off until its card is accepted, as any other; replace lets it take the place of an installed one with the same id.
func (m *Manager) InstallFrom(ctx context.Context, from, inside string, replace bool) (Extension, []Problem, error) {
	from = strings.TrimSpace(from)
	if m.opts.Dir == "" {
		return Extension{}, nil, errors.New("there is no extensions folder")
	}
	folder := from
	if rest, ok := strings.CutPrefix(from, "~"); ok && (rest == "" || os.IsPathSeparator(rest[0])) {
		if home, err := os.UserHomeDir(); err == nil {
			folder = filepath.Join(home, rest)
		}
	}
	var done Installed
	var problems []Problem
	var err error
	if filepath.IsAbs(folder) {
		done, problems, err = Install(folder, m.opts.Dir, replace)
	} else {
		var o Origin
		if o, err = ParseRepo(from); errors.Is(err, ErrNotARepository) {
			return Extension{}, nil, ErrNoPlace
		} else if err != nil {
			return Extension{}, nil, err
		}
		if inside != "" {
			o.Path = inside
		}
		done, problems, err = AddFromRepo(ctx, o, m.opts.Dir, replace, m.opts.Now())
	}
	if err != nil {
		return Extension{}, problems, err
	}
	m.publish()
	e, ok := m.Find(done.Key, "")
	if !ok {
		return Extension{}, nil, ErrNotFound
	}
	return e, nil, nil
}

// ErrNoOrigin says an extension was not installed from a repository.
var ErrNoOrigin = errors.New("it was not installed from a repository, so there is nothing to update it from")

// Update looks for, or puts in, the newest commit of the ref the extension key was installed from (ref,
// when given, takes its place), or for one from the index, the commit the index pins now.
// The fetch runs without the manager's lock; the list goes out again once it is in.
func (m *Manager) Update(ctx context.Context, key, ref string, look bool) (UpdateResult, []Problem, error) {
	m.mu.Lock()
	e, ok := m.find(key, "")
	m.mu.Unlock()
	if !ok {
		return UpdateResult{}, nil, ErrNotFound
	}
	if e.Source != SourceUser || e.Origin == nil || m.opts.Dir == "" || filepath.Dir(e.Dir) != filepath.Clean(m.opts.Dir) {
		return UpdateResult{}, nil, ErrNoOrigin
	}
	if e.Origin.Index != "" && ref != "" {
		return UpdateResult{}, nil, fmt.Errorf("%s follows the commit the index pins; add it from its repository to follow a ref of your own", e.Name)
	}
	if e.Origin.Index != "" {
		// From the index: the commit the index pins now is the one to have.
		x, err := ReadIndex(ctx, m.opts.Data, true, m.opts.Now())
		if err != nil {
			return UpdateResult{}, nil, err
		}
		entry, ok := x.Find(e.Origin.Index)
		if !ok {
			return UpdateResult{}, nil, fmt.Errorf("%w: the index no longer lists %s", ErrNotInIndex, e.Origin.Index)
		}
		if entry.Newer && entry.Commit != e.Origin.Commit {
			return UpdateResult{}, nil, fmt.Errorf("there is an update, but %w. What is here stays as it is", ErrNewer)
		}
		ref = entry.Commit
	}
	r, problems, err := Update(ctx, e.Dir, ref, look, m.opts.Now())
	if err == nil && r.Updated {
		m.publish()
	}
	return r, problems, err
}
