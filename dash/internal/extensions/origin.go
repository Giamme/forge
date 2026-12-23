package extensions

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/proc"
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
	// The folder inside the repository: plain names, no dot part.
	pathName = regexp.MustCompile(`^[A-Za-z0-9_-][A-Za-z0-9._-]*(/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$`)
)

// ErrNotARepository says that a name is neither owner/repo[@ref] nor an https address.
var ErrNotARepository = errors.New("not a repository: give owner/repo, owner/repo@ref or an https address")

// allowLocal lets tests fetch from a repository on disk; the app and the command never do.
var allowLocal = false

// ParseRepo reads owner/repo[@ref] or https://host/path[@ref] into an Origin to fetch: Repo, URL
// and Ref set.
func ParseRepo(spec string) (Origin, error) {
	spec = strings.TrimSpace(spec)
	if m := repoSpec.FindStringSubmatch(spec); m != nil {
		o := Origin{Repo: m[1] + "/" + strings.TrimSuffix(m[2], ".git"), Ref: m[3]}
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
		if strings.ContainsAny(rest, "@?#\\ \t") || !strings.Contains(rest, "/") || strings.Contains(rest, "..") {
			return Origin{}, ErrNotARepository
		}
	case allowLocal && filepath.IsAbs(address):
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
		"-c", "protocol.file.allow=" + map[bool]string{true: "always", false: "never"}[allowLocal],
		"-c", "credential.helper=", "-c", "core.fsmonitor=false", "-c", "advice.detachedHead=false",
	}, args...)
	cmd := exec.Command("git", full...)
	cmd.Dir = dir
	cmd.Env = append(ActionEnv(os.Environ()), "GIT_CONFIG_NOSYSTEM=1", "GIT_ASKPASS=", "SSH_ASKPASS=", "GIT_LFS_SKIP_SMUDGE=1")
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	cmd.WaitDelay = stopGrace
	proc.Group(cmd)
	err := ctx.Err()
	if err == nil {
		err = cmd.Start()
	}
	if err == nil {
		done := make(chan struct{})
		go func() {
			err = cmd.Wait()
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
	if _, err := git(ctx, dir, "init", "--quiet"); err != nil {
		return fail(err)
	}
	want := o.Ref
	if want == "" {
		want = "HEAD"
	}
	// "--" ends the options: the URL and the ref are never read as one.
	if _, err := git(ctx, dir, "fetch", "--quiet", "--depth=1", "--no-tags", "--no-recurse-submodules", "--", o.URL, want); err != nil {
		return fail(fmt.Errorf("%s at %s: %w", o.Repo, want, err))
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
		return "", fmt.Errorf("%s: %w", o.Repo, err)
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
		return "", fmt.Errorf("%s has no %s", o.Repo, want)
	}
	return first, nil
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
	from := fetched
	if o.Path != "" {
		from = filepath.Join(fetched, filepath.FromSlash(path.Clean(o.Path)))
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
		ref = entry.Commit
	}
	r, problems, err := Update(ctx, e.Dir, ref, look, m.opts.Now())
	if err == nil && r.Updated {
		m.publish()
	}
	return r, problems, err
}
