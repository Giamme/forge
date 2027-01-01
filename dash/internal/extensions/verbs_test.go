package extensions

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestTheAppTellsWhichCommandsChangeSomething(t *testing.T) {
	cases := []struct {
		line string
		want Verdict
	}{
		// git
		{"git status --porcelain", VerbReads},
		{"git log --oneline -n 20", VerbReads},
		{"git -C sub diff {base}", VerbChanges}, // sub may be a repository that the extension made
		{"git --git-dir=sub diff {base}", VerbChanges},
		{"git --exec-path=sub log", VerbChanges},
		{"git --no-pager --no-optional-locks status", VerbReads},
		{"git -c core.quotePath=off -c log.showRoot=false -c diff.renames=true log", VerbReads},
		{"git -c core.fsmonitor=x status", VerbChanges},
		{"git -c diff.external=x diff", VerbChanges},
		{"git -c diff.svg.command=x diff", VerbChanges},
		{"git -c alias.log=!x log", VerbChanges},
		{"git diff --output=x", VerbChanges},
		{"git log --outp x", VerbChanges},
		{"git diff --output-indicator-new=x", VerbReads},
		{"git stash show --output=x", VerbChanges},
		{"git archive -o x HEAD", VerbChanges},
		{"git archive --format=zip HEAD", VerbReads},
		{"git grep --open-files-in-pager=x word", VerbChanges},
		{"git grep -nOx word", VerbChanges},
		{"git grep -n -eOnly", VerbReads},
		{"git diff -Ox", VerbReads}, // the order of the files, from a file
		{"git ls-remote --upload-pack=x origin", VerbChanges},
		{"git ls-remote --exec x origin", VerbChanges},
		{"git fsck --lost-found", VerbChanges},
		{"git --version", VerbReads},
		{"git commit -m {message}", VerbChanges},
		{"git push", VerbChanges},
		{"git fetch", VerbChanges},
		{"git {verb}", VerbChanges},
		{"git branch", VerbReads},
		{"git branch -a -v", VerbReads},
		{"git branch --list fix/*", VerbReads},
		{"git branch --contains {sha}", VerbReads},
		{"git branch {name}", VerbChanges},
		{"git branch -D {name}", VerbChanges},
		{"git branch -v {name}", VerbChanges},
		{"git tag", VerbReads},
		{"git tag -l v*", VerbReads},
		{"git tag {name}", VerbChanges},
		{"git stash", VerbChanges},
		{"git stash list", VerbReads},
		{"git stash pop", VerbChanges},
		{"git remote -v", VerbReads},
		{"git remote add {name} {url}", VerbChanges},
		{"git worktree list", VerbReads},
		{"git worktree add {path}", VerbChanges},
		{"git submodule", VerbReads},
		{"git submodule foreach ls", VerbChanges},
		{"git config --get user.name", VerbReads},
		{"git config --global --list", VerbReads},
		{"git config --global user.name me", VerbChanges},
		{"git credential fill", VerbSecret},
		{"git credential-store get", VerbSecret},
		// gh
		{"gh pr list --json number,title", VerbReads},
		{"gh pr view {number}", VerbReads},
		{"gh pr merge {number} --squash", VerbChanges},
		{"gh pr {verb} {number}", VerbChanges},
		{"gh {noun} list", VerbChanges},
		{"gh issue create --title {title}", VerbChanges},
		{"gh run rerun {id}", VerbChanges},
		{"gh release download {tag}", VerbChanges},
		{"gh search prs {q}", VerbReads},
		{"gh status", VerbReads},
		{"gh --version", VerbReads},
		{"gh my-extension", VerbChanges},
		{"gh repo set-default --view", VerbReads},
		{"gh repo set-default {repo}", VerbChanges},
		{"gh auth status", VerbReads},
		{"gh auth status --show-token", VerbSecret},
		{"gh auth token", VerbSecret},
		{"gh config get oauth_token", VerbSecret},
		{"gh api repos/{repo}/pulls", VerbReads},
		{"gh api repos/{repo}/pulls --jq .[].title", VerbReads},
		{"gh api -X GET search/issues -f q={q}", VerbReads},
		{"gh api --method=GET search/issues -F q={q}", VerbReads},
		{"gh api repos/{repo}/issues -f title={title}", VerbChanges},
		{"gh api -X PATCH repos/{repo}", VerbChanges},
		{"gh api -XDELETE repos/{repo}", VerbChanges},
		{"gh api --method {method} repos/{repo}", VerbChanges},
		{"gh api repos/{repo}/issues --input -", VerbChanges},
		{"gh api graphql -f query={query}", VerbChanges},
		{"gh api repos/{repo}/issues -if title={title}", VerbChanges},
		{"gh api -iXDELETE repos/{repo}", VerbChanges},
		{"gh api -i repos/{repo}", VerbReads},
		// glab
		{"glab mr list", VerbReads},
		{"glab mr merge {id}", VerbChanges},
		{"glab ci status", VerbReads},
		{"glab ci retry {id}", VerbChanges},
		{"glab auth status -t", VerbSecret},
		{"glab api projects/{id}/merge_requests", VerbReads},
		{"glab api -X POST projects/{id}/issues", VerbChanges},
		{"gh auth status -at", VerbSecret},
		{"gh auth status -hgithub.com", VerbReads},
		{"gh auth git-credential get", VerbSecret},
		// A field in the name of an option could make it any other.
		{"git log --{how}", VerbChanges},
		{"git log --max-{what}=1", VerbChanges},
		{"git log -n{count}", VerbChanges},
		{"git log --max-count={count} -- {path} --{name}", VerbReads},
		{"git -{how} log", VerbChanges},
		{"gh pr list --{how}", VerbChanges},
		{"gh pr list -{how}", VerbChanges},
		{"gh pr list --limit={count} --state {state}", VerbReads},
		{"gh auth status --{how}", VerbChanges},
		{"gh search prs {q} --{how}", VerbChanges},
		{"gh api --{how} repos/a/b", VerbChanges},
		{"gh api -{how} repos/a/b", VerbChanges},
		{"gh api -i{how} repos/a/b", VerbChanges},
		{"gh api -HAccept:{type} --cache={time} repos/a/b", VerbReads},
		{"glab mr list --{how}", VerbChanges},
		// others
		{"jq .name", VerbUnknown},
		{"forge screens capture --url={url}", VerbChanges},
		{"forge dash board shot {board} --pdf --out=-", VerbReads},
		{"forge dash board shot {board} --pdf --out=- {frame}", VerbChanges},
		{"forge dash board shot {board} {frame} --out=-", VerbChanges},
		{"forge runs", VerbUnknown},

		// openspec
		{"openspec validate {change} --type change --json", VerbReads},
		{"openspec --no-color list --specs", VerbReads},
		{"openspec", VerbReads},
		{"openspec archive {change} --yes --json", VerbChanges},
		{"openspec context --code-workspace x", VerbChanges},
		{"openspec config set telemetry.enabled true", VerbChanges},
		{"openspec {verb}", VerbChanges},
	}
	for _, c := range cases {
		got, words := Judge(strings.Fields(c.line))
		if got != c.want {
			t.Errorf("%s: %d (%s), want %d", c.line, got, words, c.want)
		}
	}
}

// Whether a review thread is resolved is something only GitHub's GraphQL API says, and every call of it is a POST.
func TestAGraphQLCallReadsWhenItsQuestionIsWrittenOut(t *testing.T) {
	const threads = "query=query($pr: Int!) { repository(owner: \"a\", name: \"b\") { pullRequest(number: $pr) { reviewThreads(first: 50) { nodes { isResolved } } } } }"
	cases := []struct {
		name string
		args []string
		want Verdict
	}{
		{"a query and its variable", []string{"graphql", "-f", threads, "-F", "pr={number}"}, VerbReads},
		{"options in one argument", []string{"graphql", "--raw-field=" + threads, "-Fpr={number}", "--jq", ".data"}, VerbReads},
		{"a query without a name", []string{"graphql", "-f", "query={ viewer { login } }"}, VerbReads},
		{"a list as a variable", []string{"graphql", "-f", threads, "-F", "ids[]={id}"}, VerbReads},
		{"no query", []string{"graphql", "-F", "pr={number}"}, VerbChanges},
		{"a mutation", []string{"graphql", "-f", "query=mutation { a { b } }"}, VerbChanges},
		{"a mutation after a query", []string{"graphql", "-f", threads + " mutation M { a { b } }"}, VerbChanges},
		{"a mutation and the name of what to run", []string{"graphql", "-f", threads, "-f", "operationName={name}"}, VerbChanges},
		{"a second query", []string{"graphql", "-f", threads, "-f", "query={query}"}, VerbChanges},
		{"a query from a file", []string{"graphql", "-F", "query=@{file}"}, VerbChanges},
		{"a variable from a file", []string{"graphql", "-f", threads, "-F", "pr=@{file}"}, VerbChanges},
		{"a field in the query", []string{"graphql", "-f", "query=query { node(id: \"{id}\") { id } }"}, VerbChanges},
		{"a field for a variable's name", []string{"graphql", "-f", threads, "-f", "{name}=1"}, VerbChanges},
		{"another query behind -i", []string{"graphql", "-f", threads, "-if", "query={query}"}, VerbChanges},
		{"a body", []string{"graphql", "-f", threads, "--input", "-"}, VerbChanges},
		{"a method", []string{"-X", "DELETE", "graphql", "-f", threads}, VerbChanges},
	}
	for _, c := range cases {
		if got, words := Judge(append([]string{"gh", "api"}, c.args...)); got != c.want {
			t.Errorf("%s: %d (%s), want %d", c.name, got, words, c.want)
		}
	}
}

const asking = `{"forge_dash_extension": 1, "id": "asking", "name": "Asking",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {"programs": ["gh"]},
  "actions": {
    "threads": {"title": "Read the review's threads", "cwd": "none",
      "run": ["gh", "api", "graphql", "-f", "query=query($pr: Int!, $q: String) { search(q: $q, n: $pr) { nodes { isResolved } } }", "-F", "pr={number}", "-F", "q={words}"],
      "fields": {"number": {"pattern": "^[0-9]{1,8}$"}, "words": {}}},
    "typo": {"title": "A brace without its field", "run": ["gh", "api", "graphql", "-f", "query=query { viewer {login} }"], "cwd": "none"}
  }}`

func TestAQuestionInGraphQLIsARead(t *testing.T) {
	bin := t.TempDir()
	name := "gh"
	if runtime.GOOS == "windows" {
		name = "gh.exe"
	}
	if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/bin/sh\nexit 9\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)
	l := newLab(t, nil)
	writeExtension(t, filepath.Join(l.m.Folder(), "asking"), asking, "index.html")
	e := l.one("user:asking", "")
	told := ""
	for _, p := range e.Problems {
		if !strings.HasPrefix(p.Field, "/actions/typo/") {
			t.Fatalf("braces with a space inside are no field: %v", p)
		}
		told += p.Problem + " " + p.Fix
	}
	if !strings.Contains(told, "{login} is not one of the action's fields") || !strings.Contains(told, "a space inside") {
		t.Fatalf("braces around a word are a field: %v", e.Problems)
	}
	e = l.on("asking", strings.Replace(asking, "{login}", "{ login }", 1), "index.html")
	if len(e.Problems) > 0 {
		t.Fatalf("problems %v", e.Problems)
	}
	// gh would send the file that such a value names.
	_, err := l.act(e.Key, `{"name": "threads", "fields": {"number": 7, "words": "@/etc/hostname"}}`)
	if err == nil || err.Kind != KindInvalid || !strings.Contains(err.Message, "begins with @") {
		t.Fatalf("a field names a file: %v", err)
	}
}

func TestAFieldNamesNoFileForAnAPICall(t *testing.T) {
	for _, c := range []struct {
		previous, written, filled string
		want                      bool
	}{
		{"-F", "q={q}", "q=@/etc/hostname", true},
		{"--field", "q={q}", "q=@-", true},
		{"-iF", "q={q}", "q=@-", true},
		{"graphql", "-Fq={q}", "-Fq=@-", true},
		{"graphql", "--field=q={q}", "--field=q=@-", true},
		{"-F", "{pair}", "q=@-", true},
		{"-F", "q={q}", "q=a@b", false},
		{"-F", "q=@{file}", "q=@notes.txt", false}, // the manifest's own word
		{"-f", "q={q}", "q=@me", false},
		{"graphql", "--raw-field=q={q}", "--raw-field=q=@me", false},
		{"--jq", "{q}", "@me", false},
	} {
		if got := namesFile("gh", c.previous, c.written, c.filled); got != c.want {
			t.Errorf("%s %s as %s: %v", c.previous, c.written, c.filled, got)
		}
	}
	if namesFile("git", "-F", "{message}", "a=@b") {
		t.Error("git reads no such value")
	}
}
