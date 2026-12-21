package extensions

import (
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
		{"git -C sub diff {base}", VerbReads},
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
		// glab
		{"glab mr list", VerbReads},
		{"glab mr merge {id}", VerbChanges},
		{"glab ci status", VerbReads},
		{"glab ci retry {id}", VerbChanges},
		{"glab auth status -t", VerbSecret},
		{"glab api projects/{id}/merge_requests", VerbReads},
		{"glab api -X POST projects/{id}/issues", VerbChanges},
		// others
		{"jq .name", VerbUnknown},
	}
	for _, c := range cases {
		got, words := Judge(strings.Fields(c.line))
		if got != c.want {
			t.Errorf("%s: %d (%s), want %d", c.line, got, words, c.want)
		}
	}
}
