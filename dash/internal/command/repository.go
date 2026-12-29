package command

// repository.start makes a folder a repository that a run can work in, or gives a repository its first commit: every task of a
// run starts from a copy of the last one. It is git's own work, line by line as a person would type it, so that whoever opened a
// plain folder needs no terminal for it. The app looks first at what git would take in, which changes nothing, and the question
// says it: how many files, how large they are, what stays out, and which of them may hold a password.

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
	"time"

	"github.com/Giamme/forge/dash/internal/proc"
)

// RepositoryKind is the kind of that request. Its other field is dir, the whole path of a folder on this computer.
const RepositoryKind = "repository.start"

// Takes is what the first commit takes in.
type Takes struct {
	Root    string   `json:"root"`              // the folder that is a repository then
	New     bool     `json:"new"`               // it is none yet, not one that only lacks a commit
	Files   int      `json:"files"`             // none in an empty folder, whose first commit is empty too
	Bytes   int64    `json:"bytes"`             // of those files
	Out     []string `json:"out,omitempty"`     // what a new .gitignore keeps out
	Secrets []string `json:"secrets,omitempty"` // those of the files that are called as what holds passwords and keys is
}

// neverIn are what tools fetch or make, and will again, and the settings of one computer. No repository wants them, so a folder
// without a .gitignore gets one that names those it has. One that has a .gitignore is taken as that says.
var neverIn = []string{
	"node_modules/", ".next/", ".nuxt/", ".svelte-kit/", ".venv/", "venv/", "__pycache__/", ".pytest_cache/", ".mypy_cache/",
	".ruff_cache/", ".ipynb_checkpoints/", ".tox/", ".gradle/", ".terraform/", ".DS_Store", "Thumbs.db", ".env", ".env.local", ".env.*.local",
}

var (
	secret   = regexp.MustCompile(`^(\.env(\..+)?|.+\.(pem|p12|pfx)|id_(rsa|ecdsa|ed25519))$`)
	noSecret = regexp.MustCompile(`\.(example|sample|template|dist|defaults)$`)
)

// Every task of a run gets a copy of what is in the repository, so there is an end to what one is made of here. A folder with
// more is likely not that of one project, or it holds what belongs into a .gitignore, and only the person knows which.
var (
	mostFiles       = 20_000
	mostBytes int64 = 1 << 30
	lookTime        = 20 * time.Second
)

const (
	repositoryTimeout = 5 * time.Minute
	firstCommit       = "First commit"
)

func repositoryRequest(body []byte) bool {
	var head struct {
		Kind string `json:"kind"`
	}
	return json.Unmarshal(body, &head) == nil && head.Kind == RepositoryKind
}

func (r *Runner) prepareRepository(ctx context.Context, body []byte) (State, error) {
	var q struct {
		Kind string `json:"kind"`
		Dir  string `json:"dir"`
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&q); err != nil || !filepath.IsAbs(q.Dir) {
		return State{}, invalid("a %s request takes kind and dir only, and dir is the whole path of a folder", RepositoryKind)
	}
	dir := filepath.Clean(q.Dir)
	look, cancel := context.WithTimeout(ctx, lookTime)
	defer cancel()
	takes, steps, err := r.planRepository(look, dir)
	switch {
	case errors.Is(look.Err(), context.DeadlineExceeded):
		return State{}, invalid("%s holds more than git looks through in %s. %s", filepath.Base(dir), lookTime, tooMuch)
	case errors.Is(err, exec.ErrNotFound):
		return State{}, &Unavailable{Detail: "git is not on this computer yet: install it first"}
	case errors.As(err, new(gitSaid)):
		return State{}, invalid("git cannot work in %s: %s", filepath.Base(dir), err)
	case err != nil:
		return State{}, err
	}
	c := &command{
		kind: RepositoryKind, takes: takes, steps: steps, argv: steps[0].argv, lock: takes.Root, timeout: repositoryTimeout, state: Prepared,
	}
	if r.opts.Timeouts > 0 {
		c.timeout = r.opts.Timeouts
	}
	lines := make([]string, len(steps))
	for i, s := range steps {
		lines[i] = s.line
	}
	c.line, c.copy = strings.Join(lines, "\n"), strings.Join(lines, " && ")
	return r.keep(c)
}

// planRepository looks at a folder, and answers what its first commit takes in and the steps that make it.
func (r *Runner) planRepository(ctx context.Context, dir string) (*Takes, []step, error) {
	if err := r.mayBegin(dir); err != nil {
		return nil, nil, err
	}
	root, err := r.unborn(ctx, dir)
	if err != nil {
		return nil, nil, err
	}
	takes := &Takes{Root: root}
	var steps []step
	git := func(args ...string) {
		argv := append([]string{"git"}, args...)
		steps = append(steps, step{argv: argv, line: Line(argv)})
	}

	// Before the folder is a repository, git tells what it would take in by an empty one that stands somewhere else.
	var by []string
	if root == "" {
		takes.Root, takes.New = dir, true
		away, err := os.MkdirTemp("", "forge-dash-look-")
		if err != nil {
			return nil, nil, fmt.Errorf("there is no folder to look at it from: %w", err)
		}
		defer func() { _ = os.RemoveAll(away) }()
		begin, err := r.beginning(ctx, away)
		if err != nil {
			return nil, nil, err
		}
		git(append(begin, dir)...)
		by = []string{"--git-dir=" + filepath.Join(away, ".git"), "--work-tree=" + dir}
	} else if err := r.mayBegin(root); err != nil {
		return nil, nil, err
	}
	names := func(args ...string) ([]string, error) {
		out, err := r.git(ctx, takes.Root, append(append(slices.Clone(by), "ls-files", "-z", "--others"), args...)...)
		return slices.DeleteFunc(strings.Split(out, "\x00"), func(name string) bool { return name == "" }), err
	}

	var without []string // what stays out, as git is told it
	ignore := filepath.Join(takes.Root, ".gitignore")
	if _, err := os.Lstat(ignore); errors.Is(err, fs.ErrNotExist) {
		for _, pattern := range neverIn {
			without = append(without, "--exclude="+pattern)
		}
		out, err := names(append([]string{"--ignored", "--directory"}, without...)...)
		if err != nil {
			return nil, nil, err
		}
		if takes.Out = matched(neverIn, out); len(takes.Out) > 0 {
			steps = append(steps, ignoring(ignore, takes.Out))
		}
	}
	files, err := names(append([]string{"--cached", "--exclude-standard"}, without...)...)
	if err != nil {
		return nil, nil, err
	}
	if err := takes.measure(files); err != nil {
		return nil, nil, err
	}
	git("-C", takes.Root, "add", "--all")
	git(r.committing(ctx, takes)...)
	return takes, steps, nil
}

// mayBegin refuses what is no folder, and one that is not to be a repository: the home folder holds all that is somebody's.
func (r *Runner) mayBegin(dir string) error {
	if info, err := os.Stat(dir); err != nil || !info.IsDir() {
		return invalid("%s is not a folder on this computer", dir)
	}
	if r.opts.HoldsHome != nil && r.opts.HoldsHome(dir) {
		return invalid("%s holds all that is yours. Pick the folder of one project.", dir)
	}
	return nil
}

// unborn is the repository without a commit that a folder is in, or "" where the folder is in none.
func (r *Runner) unborn(ctx context.Context, dir string) (string, error) {
	top, err := r.git(ctx, dir, "rev-parse", "--show-toplevel")
	if err != nil {
		_, broken := os.Lstat(filepath.Join(dir, ".git"))
		if said := gitSaid(""); errors.As(err, &said) && strings.Contains(string(said), "not a git repository") && broken != nil {
			return "", nil
		}
		return "", err
	}
	root := filepath.Clean(filepath.FromSlash(strings.TrimRight(top, "\r\n")))
	if _, err := r.git(ctx, root, "rev-parse", "--verify", "--quiet", "HEAD^{commit}"); err == nil {
		return "", invalid("%s is a repository already. A run can start there.", filepath.Base(root))
	}
	if some, err := r.git(ctx, root, "rev-list", "--all", "--max-count=1"); err != nil || some != "" {
		return "", invalid("%s has commits, but none on the branch that is checked out. Check out one that has.", filepath.Base(root))
	}
	return root, nil
}

// beginning is how git init is called here: with the branch main, where neither the person's settings name another nor git is
// too old to be told (2.27). It leaves an empty repository in the folder away.
func (r *Runner) beginning(ctx context.Context, away string) ([]string, error) {
	const main = "--initial-branch=main"
	if name, _ := r.git(ctx, away, "config", "--get", "init.defaultBranch"); strings.TrimSpace(name) == "" {
		if _, err := r.git(ctx, away, "init", "--quiet", main); err == nil {
			return []string{"init", main}, nil
		}
	}
	_, err := r.git(ctx, away, "init", "--quiet")
	return []string{"init"}, err
}

// committing is how the first commit is made: under forge's name where git does not know the person yet, as forge's own commits
// are, and unsigned, since nobody could give a key's password here.
func (r *Runner) committing(ctx context.Context, takes *Takes) []string {
	args := []string{"-C", takes.Root}
	if _, err := r.git(ctx, takes.Root, "var", "GIT_COMMITTER_IDENT"); err != nil {
		args = append(args, "-c", "user.name=forge", "-c", "user.email=forge@local")
	}
	args = append(args, "commit")
	if signs, _ := r.git(ctx, takes.Root, "config", "--type=bool", "--get", "commit.gpgsign"); strings.TrimSpace(signs) == "true" {
		args = append(args, "--no-gpg-sign")
	}
	if takes.Files == 0 && len(takes.Out) == 0 {
		args = append(args, "--allow-empty")
	}
	return append(args, "--quiet", "--message", firstCommit)
}

const tooMuch = "Pick the folder of one project, or name what is no part of it in a .gitignore."

// measure counts the files that git would take in. It refuses a folder that holds repositories of its own, of which git takes
// in no more than their names, and one that is too large.
func (t *Takes) measure(files []string) error {
	var inside []string
	large, most := map[string]int64{}, ""
	for _, name := range files {
		if folder, ok := strings.CutSuffix(name, "/"); ok {
			inside = append(inside, folder)
			continue
		}
		info, err := os.Lstat(filepath.Join(t.Root, filepath.FromSlash(name)))
		if err != nil {
			continue // it was there only just now
		}
		t.Files++
		t.Bytes += info.Size()
		if called := path.Base(name); secret.MatchString(called) && !noSecret.MatchString(called) {
			t.Secrets = append(t.Secrets, name)
		}
		first, _, _ := strings.Cut(name, "/")
		large[first] += info.Size()
		if most == "" || large[first] > large[most] {
			most = first
		}
	}
	here := filepath.Base(t.Root)
	if len(inside) > 0 {
		// Those of a hidden folder come last: beside a person's projects lie forge's own copies of them, in .forge-worktrees.
		slices.SortStableFunc(inside, func(a, b string) int { return hidden(a) - hidden(b) })
		return invalid("%s holds repositories of its own: %s. Open one of them, or pick another folder.", here, firstOf(inside, 3))
	}
	if t.Files > mostFiles || t.Bytes > mostBytes {
		return invalid("%s holds %s, most of it in %s. Every task of a run gets a copy, so that is too much. %s", here, t.sized(), most, tooMuch)
	}
	return nil
}

// hidden is 1 for what lies in a folder whose name begins with a dot, else 0.
func hidden(name string) int {
	if strings.HasPrefix(name, ".") || strings.Contains(name, "/.") {
		return 1
	}
	return 0
}

// matched are those of the patterns that name something there: only they go into the .gitignore.
func matched(patterns, names []string) []string {
	return slices.DeleteFunc(slices.Clone(patterns), func(pattern string) bool {
		return !slices.ContainsFunc(names, func(name string) bool {
			fits, _ := path.Match(strings.TrimSuffix(pattern, "/"), path.Base(name))
			return fits && strings.HasSuffix(pattern, "/") == strings.HasSuffix(name, "/")
		})
	})
}

// ignoring is the step that writes a new .gitignore. No program does that on every computer, so the app does it itself, and
// never over one that somebody put there meanwhile.
func ignoring(file string, patterns []string) step {
	return step{
		line: Line(append([]string{"printf", `%s\n`}, patterns...)) + " > " + Quote(file),
		do: func() error {
			f, err := os.OpenFile(file, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
			if err != nil {
				return err
			}
			_, err = f.WriteString(strings.Join(patterns, "\n") + "\n")
			return errors.Join(err, f.Close())
		},
	}
}

// gitSaid is what git said where it could not do what it was asked.
type gitSaid string

func (said gitSaid) Error() string {
	lines := strings.Split(strings.TrimSpace(string(said)), "\n")
	for _, line := range lines {
		if reason, ok := strings.CutPrefix(line, "fatal: "); ok {
			return reason
		}
	}
	return lines[len(lines)-1]
}

// git asks git about a folder, in English whatever the person's language is, for the app reads some of what it says.
func (r *Runner) git(ctx context.Context, dir string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, "git", append([]string{"-C", dir}, args...)...)
	cmd.Env = append(slices.Clone(r.opts.Env), "LC_ALL=C", "GIT_OPTIONAL_LOCKS=0")
	proc.Group(cmd)
	var out, said bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &said
	err := cmd.Run()
	if errors.As(err, new(*exec.ExitError)) {
		return "", gitSaid(said.String())
	}
	return out.String(), err
}

// ofGit are what git hands to the programs that it starts, a hook for one. With them every git would work in the repository of
// that one, whatever folder it is told: so no command of the app gets them, as forge drops them for its own
// (scripts/forge-lib-env.sh).
var ofGit = []string{
	"GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES",
	"GIT_NAMESPACE", "GIT_PREFIX",
}

func withoutGit(env []string) []string {
	return slices.DeleteFunc(slices.Clone(env), func(entry string) bool {
		name, _, _ := strings.Cut(entry, "=")
		return slices.Contains(ofGit, name)
	})
}

// firstOf are the first of some names, and how many more there are.
func firstOf(names []string, most int) string {
	if len(names) <= most {
		return strings.Join(names, ", ")
	}
	return fmt.Sprintf("%s and %d more", strings.Join(names[:most], ", "), len(names)-most)
}

// sized is how many files there are, and how large, for a folder with too much in it.
func (t *Takes) sized() string {
	files := "one file"
	if t.Files > 1 {
		files = fmt.Sprintf("%d files", t.Files)
	}
	if t.Bytes >= 1e9 {
		return fmt.Sprintf("%s, %.1f GB", files, float64(t.Bytes)/1e9)
	}
	return fmt.Sprintf("%s, %d MB", files, t.Bytes/1e6)
}
