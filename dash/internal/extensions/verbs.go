package extensions

import (
	"fmt"
	"strings"
)

// What an action's command line does, as far as the app can tell from git's, gh's and glab's verbs
// (Contract 3, mislabelled reads). An action that changes something must say "changes": true, so the
// app asks before it runs; one the app cannot read the verb of counts as a change; and a command
// that prints a sign-in token is never run for an extension, whatever it declares.
type Verdict int

const (
	// VerbReads: the command only reads.
	VerbReads Verdict = iota
	// VerbChanges: the command changes something, or the app cannot rule that out.
	VerbChanges
	// VerbUnknown: the app does not know the program's verbs.
	VerbUnknown
	// VerbSecret: the command prints a sign-in token, which an extension never gets.
	VerbSecret
)

// KnowsVerbs says whether the app knows a program's verbs.
func KnowsVerbs(program string) bool {
	switch programName(program) {
	case "git", "gh", "glab":
		return true
	}
	return false
}

func programName(program string) string {
	return strings.ToLower(strings.TrimSuffix(strings.TrimSuffix(program, ".exe"), ".EXE"))
}

// Judge says what run does, and the words that decided it, such as "gh pr merge".
func Judge(run []string) (Verdict, string) {
	if len(run) == 0 {
		return VerbReads, ""
	}
	switch programName(run[0]) {
	case "git":
		return judgeGit(run)
	case "gh":
		return judgeHub(run, ghReads, ghReadWords, ghSecret)
	case "glab":
		return judgeHub(run, glabReads, glabReadWords, glabSecret)
	}
	return VerbUnknown, run[0]
}

func isField(arg string) bool { return strings.ContainsAny(arg, "{}") }

// git's verbs that only read, whatever follows them (git's own options aside).
var gitReads = set("status", "log", "show", "diff", "rev-parse", "rev-list", "ls-files", "ls-tree", "ls-remote",
	"cat-file", "blame", "annotate", "describe", "shortlog", "grep", "help", "version", "merge-base", "name-rev",
	"for-each-ref", "show-ref", "show-branch", "count-objects", "cherry", "whatchanged", "diff-tree", "diff-files",
	"diff-index", "check-ignore", "check-attr", "check-ref-format", "var", "range-diff", "verify-commit",
	"verify-tag", "fsck", "archive")

// git's verbs that read only in a listing form: other words after the verb change something (git
// branch NAME makes a branch, git branch --list lists them).
type gitListingForm struct {
	bare  bool            // the verb alone lists: git branch
	sub   map[string]bool // subcommands that read: git stash list
	flags map[string]bool // options that keep it a listing, with or without =value
	value map[string]bool // those of them that take the next word as their value
	lists map[string]bool // options after which words are what to list: git branch --list 'fix/*'
	needs bool            // only a lists option makes it a listing: git config --get NAME
}

var gitListing = map[string]gitListingForm{
	"branch": {bare: true, flags: set("--list", "-l", "-a", "--all", "-r", "--remotes", "-v", "-vv", "--verbose",
		"--show-current", "--contains", "--no-contains", "--merged", "--no-merged", "--points-at", "--sort", "--format",
		"--color", "--no-color", "--column", "--no-column", "-i", "--ignore-case", "--omit-empty"),
		value: set("--contains", "--no-contains", "--merged", "--no-merged", "--points-at", "--sort", "--format"),
		lists: set("--list", "-l")},
	"tag": {bare: true, flags: set("--list", "-l", "-n", "--contains", "--no-contains", "--merged", "--no-merged",
		"--points-at", "--sort", "--format", "--color", "--no-color", "--column", "--no-column", "-i", "--ignore-case",
		"--omit-empty"),
		value: set("--contains", "--no-contains", "--merged", "--no-merged", "--points-at", "--sort", "--format"),
		lists: set("--list", "-l")},
	"remote":    {bare: true, sub: set("show", "get-url"), flags: set("-v", "--verbose")},
	"stash":     {sub: set("list", "show")},
	"worktree":  {sub: set("list")},
	"notes":     {bare: true, sub: set("list", "show")},
	"submodule": {bare: true, sub: set("status", "summary")},
	"reflog":    {bare: true, sub: set("show", "exists")},
	"config": {flags: set("--get", "--get-all", "--get-regexp", "--list", "-l", "--show-origin", "--show-scope",
		"--null", "-z", "--name-only", "--global", "--system", "--local", "--type", "--bool", "--int", "--path"),
		value: set("--type"), lists: set("--get", "--get-all", "--get-regexp", "--list", "-l"), needs: true},
}

// git's own options before the verb that take the next word.
var gitValueOptions = set("-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env", "--super-prefix")

func judgeGit(run []string) (Verdict, string) {
	i := 1
	for i < len(run) && strings.HasPrefix(run[i], "-") {
		if run[i] == "--version" || run[i] == "--help" {
			return VerbReads, "git " + run[i]
		}
		if gitValueOptions[run[i]] {
			i++
		}
		i++
	}
	if i >= len(run) {
		return VerbReads, "git"
	}
	verb := run[i]
	words := "git " + verb
	switch {
	case isField(verb):
		return VerbChanges, words
	case verb == "credential" || strings.HasPrefix(verb, "credential-"):
		return VerbSecret, words
	case gitReads[verb]:
		return VerbReads, words
	}
	form, ok := gitListing[verb]
	if !ok {
		return VerbChanges, words
	}
	rest := run[i+1:]
	if len(rest) == 0 {
		if form.bare {
			return VerbReads, words
		}
		return VerbChanges, words
	}
	if form.sub != nil && !strings.HasPrefix(rest[0], "-") {
		if form.sub[rest[0]] {
			return VerbReads, words + " " + rest[0]
		}
		return VerbChanges, words + " " + rest[0]
	}
	listed := false
	for j := 0; j < len(rest); j++ {
		arg := rest[j]
		if !strings.HasPrefix(arg, "-") {
			if listed {
				continue
			}
			return VerbChanges, words
		}
		name, _, inline := strings.Cut(arg, "=")
		if !form.flags[name] {
			return VerbChanges, words + " " + name
		}
		if form.value[name] && !inline {
			j++
		}
		if form.lists[name] {
			listed = true
		}
	}
	if form.needs && !listed {
		return VerbChanges, words
	}
	return VerbReads, words
}

// gh's nouns whose verbs all read, and per noun the verbs that read.
var ghReadWords = set("status", "search", "version", "help", "completion")

var ghReads = map[string]map[string]bool{
	"pr":          set("list", "view", "status", "diff", "checks"),
	"issue":       set("list", "view", "status"),
	"repo":        set("list", "view"),
	"release":     set("list", "view", "verify", "verify-asset"),
	"run":         set("list", "view", "watch"),
	"workflow":    set("list", "view"),
	"label":       set("list"),
	"gist":        set("list", "view"),
	"secret":      set("list"),
	"variable":    set("list", "get"),
	"cache":       set("list"),
	"project":     set("list", "view", "field-list", "item-list"),
	"ruleset":     set("list", "view", "check"),
	"attestation": set("verify"),
	"org":         set("list"),
	"ssh-key":     set("list"),
	"gpg-key":     set("list"),
	"extension":   set("list", "search"),
	"auth":        set("status"),
	"config":      set("get", "list"),
	"codespace":   set("list", "view", "logs"),
}

var glabReadWords = set("version", "help", "completion", "check-update")

var glabReads = map[string]map[string]bool{
	"mr":        set("list", "view", "diff", "issues"),
	"issue":     set("list", "view"),
	"repo":      set("list", "view", "search"),
	"release":   set("list", "view"),
	"ci":        set("list", "view", "status", "trace", "get", "lint"),
	"pipeline":  set("list", "view", "status", "get"),
	"label":     set("list"),
	"milestone": set("list", "get"),
	"snippet":   set("list", "view"),
	"variable":  set("list", "get"),
	"auth":      set("status"),
	"config":    set("get"),
	"incident":  set("list", "view"),
	"iteration": set("list"),
	"user":      set("events"),
}

// ghSecret and glabSecret say whether a command prints the sign-in token.
func ghSecret(noun, verb string, rest []string) bool {
	switch {
	case noun == "auth" && verb == "token":
		return true
	case noun == "auth" && verb == "status":
		return hasAny(rest, "-t", "--show-token")
	case noun == "config" && verb == "get":
		return hasAny(rest, "oauth_token", "token")
	}
	return false
}

func glabSecret(noun, verb string, rest []string) bool {
	switch {
	case noun == "auth" && verb == "status":
		return hasAny(rest, "-t", "--show-token")
	case noun == "config" && verb == "get":
		return hasAny(rest, "token", "job_token")
	}
	return false
}

// judgeHub reads gh's and glab's NOUN VERB command lines, and their api command.
func judgeHub(run []string, reads map[string]map[string]bool, readWords map[string]bool, secret func(noun, verb string, rest []string) bool) (Verdict, string) {
	program := programName(run[0])
	if len(run) < 2 {
		return VerbReads, program
	}
	noun := run[1]
	if noun == "--version" || noun == "--help" || noun == "-h" {
		return VerbReads, program + " " + noun
	}
	words := program + " " + noun
	if isField(noun) || strings.HasPrefix(noun, "-") {
		return VerbChanges, words
	}
	if noun == "api" {
		return judgeAPI(run[2:], words)
	}
	if readWords[noun] {
		return VerbReads, words
	}
	verbs, ok := reads[noun]
	if !ok || len(run) < 3 {
		// A noun the app does not know may be an extension or an alias of the program: it runs
		// whatever it was written to.
		return VerbChanges, words
	}
	verb := run[2]
	words += " " + verb
	if isField(verb) || strings.HasPrefix(verb, "-") {
		return VerbChanges, words
	}
	if secret(noun, verb, run[3:]) {
		return VerbSecret, words
	}
	if program == "gh" && noun == "repo" && verb == "set-default" && hasAny(run[3:], "--view", "-v") {
		return VerbReads, words
	}
	if verbs[verb] {
		return VerbReads, words
	}
	return VerbChanges, words
}

// judgeAPI: an api call reads when it sends no fields and no body, with no method or GET; GET written
// out keeps fields as the query. A graphql call may be a mutation, so it counts as a change.
func judgeAPI(args []string, words string) (Verdict, string) {
	method, fields := "", false
	for i := 0; i < len(args); i++ {
		arg := args[i]
		switch {
		case arg == "-X" || arg == "--method":
			if i+1 < len(args) {
				i++
				method = args[i]
			}
		case strings.HasPrefix(arg, "--method="):
			method = strings.TrimPrefix(arg, "--method=")
		case strings.HasPrefix(arg, "-X"):
			method = arg[2:]
		case arg == "-f" || arg == "-F" || arg == "--field" || arg == "--raw-field" || arg == "--input":
			fields = true
			i++
		case strings.HasPrefix(arg, "--field=") || strings.HasPrefix(arg, "--raw-field=") || strings.HasPrefix(arg, "--input=") ||
			strings.HasPrefix(arg, "-f") || strings.HasPrefix(arg, "-F"):
			fields = true
		case arg == "graphql":
			return VerbChanges, words + " graphql"
		}
	}
	switch {
	case method != "" && (isField(method) || !strings.EqualFold(method, "GET")):
		return VerbChanges, words + " -X " + method
	case method == "" && fields:
		return VerbChanges, words + " with fields"
	}
	return VerbReads, words
}

func set(words ...string) map[string]bool {
	out := make(map[string]bool, len(words))
	for _, w := range words {
		out[w] = true
	}
	return out
}

func hasAny(args []string, words ...string) bool {
	for _, a := range args {
		name, _, _ := strings.Cut(a, "=")
		for _, w := range words {
			if name == w {
				return true
			}
		}
	}
	return false
}

// verbProblem says what is wrong with an action's command line given what it declares, or "".
func verbProblem(name string, a Action) (string, string) {
	verdict, words := Judge(a.Run)
	switch verdict {
	case VerbSecret:
		return fmt.Sprintf("%s runs %q, which prints a sign-in token: an extension never gets one", name, words),
			"leave the token to the program: run the command that needs it, or ask for a secret the user types in"
	case VerbChanges:
		if a.Changes {
			return "", ""
		}
		if strings.ContainsAny(words, "{}") {
			return fmt.Sprintf("%s: a field picks what %s does, so it may change something", name, strings.Fields(words)[0]),
				`write the command out, with one action per command, or add "changes": true`
		}
		return fmt.Sprintf("%s runs %q, which changes something, and does not say so", name, words),
			`add "changes": true: the app then shows the command and asks before it runs`
	}
	return "", ""
}
