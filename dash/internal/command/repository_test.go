package command

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// gitLab is a runner whose git knows no settings but those in its own home, and a folder to work in.
type gitLab struct {
	*harness
	env []string
	dir string
}

func newGitLab(t *testing.T, settings string) gitLab {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("no git here")
	}
	top, err := filepath.EvalSymlinks(t.TempDir()) // git answers with the real path
	if err != nil {
		t.Fatal(err)
	}
	home := filepath.Join(top, "home")
	// Nobody is known unless the settings say so: on a Mac git makes up a name and an address from the account's.
	put(t, home, map[string]string{".gitconfig": "[user]\nuseConfigOnly = true\n" + settings})
	env := append(os.Environ(), "HOME="+home, "USERPROFILE="+home, "XDG_CONFIG_HOME="+home, "GIT_CONFIG_NOSYSTEM=1")
	lab := gitLab{env: env, dir: filepath.Join(top, "my shop")}
	lab.harness = newHarness(t, "", func(o *Options) {
		o.Env = append(slices.Clone(env), "GIT_DIR="+filepath.Join(top, "elsewhere")) // as in a hook of git's
		o.HoldsHome = func(dir string) bool { return dir == home }
	})
	return lab
}

// put writes files into a folder, and makes it.
func put(t *testing.T, dir string, files map[string]string) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	for name, text := range files {
		file := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func (l gitLab) git(args ...string) string {
	l.t.Helper()
	cmd := exec.Command("git", append([]string{"-C", l.dir}, args...)...)
	cmd.Env = l.env
	out, err := cmd.CombinedOutput()
	if err != nil {
		l.t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

func repositoryOf(dir string) string {
	body, _ := json.Marshal(map[string]string{"kind": RepositoryKind, "dir": dir})
	return string(body)
}

// makes prepares and runs the request for a folder, and answers how it was shown.
func (l gitLab) makes(dir string) State {
	l.t.Helper()
	shown := l.prepare(repositoryOf(dir))
	if _, err := l.runner.Start(shown.ID); err != nil {
		l.t.Fatal(err)
	}
	if end := l.finished(shown.ID); end.State != Done {
		l.t.Fatalf("%s: %+v", shown.Line, end)
	}
	return shown
}

func (l gitLab) refuses(dir, why string) {
	l.t.Helper()
	_, err := l.runner.Prepare(context.Background(), []byte(repositoryOf(dir)))
	if bad := (*Invalid)(nil); !errors.As(err, &bad) || !strings.Contains(err.Error(), why) {
		l.t.Errorf("%s: %v, not %q", dir, err, why)
	}
}

func TestAPlainFolderBecomesARepository(t *testing.T) {
	lab := newGitLab(t, "")
	put(t, lab.dir, map[string]string{
		"src/app.py": "12345", "README.md": "123", "odd ü name": "1", ".env.example": "12",
		".env": "S=1", "config/.env.production": "1234", "node_modules/a/index.js": "", "web/node_modules/b/index.js": "",
	})
	shown := lab.prepare(repositoryOf(lab.dir))
	want := Takes{
		Root: lab.dir, New: true, Files: 5, Bytes: 15, Out: []string{"node_modules/", ".env"}, Secrets: []string{"config/.env.production"},
	}
	if got, _ := json.Marshal(shown.Takes); string(got) != string(must(json.Marshal(want))) {
		t.Errorf("takes %s", got)
	}
	in := Quote(lab.dir)
	if want := []string{
		"git init --initial-branch=main " + in,
		`printf '%s\n' node_modules/ .env > ` + Quote(filepath.Join(lab.dir, ".gitignore")),
		"git -C " + in + " add --all",
		"git -C " + in + " -c user.name=forge -c user.email=forge@local commit --quiet --message 'First commit'",
	}; !slices.Equal(shown.Steps, want) {
		t.Errorf("steps:\n%s", strings.Join(shown.Steps, "\n"))
	}
	for _, name := range []string{".git", ".gitignore"} {
		if _, err := os.Lstat(filepath.Join(lab.dir, name)); err == nil {
			t.Errorf("looking made %s", name)
		}
	}

	lab.makes(lab.dir)
	if got := lab.git("-c", "core.quotePath=false", "ls-files"); got != ".env.example\n.gitignore\nREADME.md\nconfig/.env.production\nodd ü name\nsrc/app.py" {
		t.Errorf("in it:\n%s", got)
	}
	if got := lab.git("log", "--format=%an %s"); got != "forge First commit" || lab.git("branch", "--show-current") != "main" || lab.git("status", "--porcelain") != "" {
		t.Errorf("its commit: %s", got)
	}
	lab.refuses(lab.dir, "my shop is a repository already")
}

func must[T any](value T, err error) T {
	if err != nil {
		panic(err)
	}
	return value
}

func TestAnEmptyFolderBecomesARepository(t *testing.T) {
	lab := newGitLab(t, "[user]\nname = Ada\nemail = ada@example.com\n[init]\ndefaultBranch = trunk\n[commit]\ngpgSign = true\n")
	put(t, lab.dir, nil)
	shown := lab.makes(lab.dir)
	in := Quote(lab.dir)
	if want := []string{"git init " + in, "git -C " + in + " add --all", "git -C " + in + " commit --no-gpg-sign --allow-empty --quiet --message 'First commit'"}; !slices.Equal(shown.Steps, want) {
		t.Errorf("steps:\n%s", strings.Join(shown.Steps, "\n"))
	}
	if got := lab.git("log", "--format=%an %D"); got != "Ada HEAD -> trunk" {
		t.Errorf("its commit: %s", got)
	}
}

func TestARepositoryGetsItsFirstCommit(t *testing.T) {
	lab := newGitLab(t, "[user]\nname = Ada\nemail = ada@example.com\n")
	put(t, lab.dir, map[string]string{".gitignore": "dist/\n", "src/app.py": "1", "dist/app": "1", "node_modules/a.js": "1", ".env": "S=1"})
	lab.git("init", "--initial-branch=work")
	lab.git("add", "src")
	shown := lab.makes(filepath.Join(lab.dir, "src")) // a folder in it stands for it
	if shown.Takes.New || shown.Takes.Root != lab.dir || shown.Takes.Files != 4 || shown.Takes.Out != nil || !slices.Equal(shown.Takes.Secrets, []string{".env"}) {
		t.Errorf("takes %+v", shown.Takes)
	}
	if len(shown.Steps) != 2 || lab.git("log", "--format=%an %D") != "Ada HEAD -> work" || lab.git("ls-files") != ".env\n.gitignore\nnode_modules/a.js\nsrc/app.py" {
		t.Errorf("%v: %s", shown.Steps, lab.git("ls-files"))
	}

	lab.git("checkout", "--quiet", "--orphan", "other")
	lab.refuses(lab.dir, "my shop has commits, but none on the branch that is checked out")
}

func TestWhatIsMadeNoRepository(t *testing.T) {
	lab := newGitLab(t, "")
	top := filepath.Dir(lab.dir)
	lab.refuses(filepath.Join(top, "home"), "holds all that is yours")
	lab.refuses(filepath.Join(top, "gone"), "is not a folder on this computer")
	lab.refuses("shop", "the whole path of a folder")

	put(t, lab.dir, map[string]string{"notes": "1"})
	for _, name := range []string{"api", ".forge-worktrees/api-1/cart", "web"} {
		inner := lab
		inner.dir = filepath.Join(lab.dir, name)
		put(t, inner.dir, nil)
		inner.git("init")
	}
	lab.refuses(lab.dir, "my shop holds repositories of its own: api, web, .forge-worktrees/api-1/cart. Open one of them")

	broken := filepath.Join(top, "broken")
	put(t, broken, map[string]string{".git": "gitdir: gone"})
	lab.refuses(broken, "git cannot work in broken: ")
	bare := lab
	bare.dir = filepath.Join(top, "bare.git")
	put(t, bare.dir, nil)
	bare.git("init", "--bare")
	lab.refuses(bare.dir, "git cannot work in bare.git: ")

	files, bytes := mostFiles, mostBytes
	defer func() { mostFiles, mostBytes = files, bytes }()
	mostFiles, mostBytes = 2, 1<<20
	many := filepath.Join(top, "many")
	put(t, many, map[string]string{"raw/1": "123", "raw/2": "123", "notes": "1"})
	lab.refuses(many, "many holds 3 files, 0 MB, most of it in raw.")
	large := filepath.Join(top, "large")
	put(t, large, map[string]string{"film": strings.Repeat("0123456789abcdef", 1<<17)})
	lab.refuses(large, "large holds one file, 2 MB, most of it in film.")
}

func TestAGitignoreThatCameMeanwhileStays(t *testing.T) {
	lab := newGitLab(t, "")
	put(t, lab.dir, map[string]string{".env": "S=1"})
	shown := lab.prepare(repositoryOf(lab.dir))
	put(t, lab.dir, map[string]string{".gitignore": "mine\n"})
	if _, err := lab.runner.Start(shown.ID); err != nil {
		t.Fatal(err)
	}
	end := lab.finished(shown.ID)
	if end.State != Failed || *end.Exit != 1 || end.Step != 1 || !strings.Contains(end.Output[len(end.Output)-1].Text, ".gitignore") {
		t.Errorf("%+v", end)
	}
	if got := string(must(os.ReadFile(filepath.Join(lab.dir, ".gitignore")))); got != "mine\n" {
		t.Errorf("it says %q", got)
	}
	if again := lab.prepare(repositoryOf(lab.dir)); again.Takes.New || again.Takes.Out != nil || len(again.Steps) != 2 {
		t.Errorf("asked again: %v", again.Steps)
	}
}
