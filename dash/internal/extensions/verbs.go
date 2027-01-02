package extensions

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
)

// What an action's command line does, as far as the app can tell from the verbs of git, gh, glab and openspec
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

// unsure says whether the app cannot tell of an action that runs program whether it changes something: it takes the
// manifest's word for it then, and the consent card says so.
func (m *Manifest) unsure(program string) bool {
	for _, a := range m.Actions {
		if len(a.Run) > 0 && a.Run[0] == program {
			if verdict, _ := Judge(a.Run); verdict == VerbUnknown {
				return true
			}
		}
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
	case "openspec":
		return judgeOpenSpec(run)
	case "forge":
		// Of forge's own commands the app knows those that its extensions run.
		if len(run) > 2 && run[1] == "screens" && run[2] == "capture" {
			return VerbChanges, "forge screens capture"
		}
		if len(run) > 3 && run[1] == "dash" && run[2] == "board" && run[3] == "shot" {
			// It writes a file, unless its last word, which counts, has it give the PDF itself.
			if slices.Contains(run, "--pdf") && run[len(run)-1] == "--out=-" {
				return VerbReads, "forge dash board shot"
			}
			return VerbChanges, "forge dash board shot"
		}
	}
	return VerbUnknown, run[0]
}

// openspec's verbs that only read. context can write a file, and config what it keeps for the user.
var openspecReads = set("list", "show", "validate", "status", "instructions", "templates", "schemas", "version")

func judgeOpenSpec(run []string) (Verdict, string) {
	i := 1
	for i < len(run) && run[i] == "--no-color" {
		i++
	}
	if i == len(run) {
		return VerbReads, "openspec"
	}
	words := "openspec " + run[i]
	if openspecReads[run[i]] || run[i] == "--version" || run[i] == "--help" {
		return VerbReads, words
	}
	return VerbChanges, words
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

// git's own options before the verb that leave a command that reads one. The others lead git to a repository, to settings
// or to programs that are not the person's: a folder that an extension wrote can be a repository, with a program in its
// settings that git diff starts.
var gitPlainOptions = set("--version", "--help", "-P", "--no-pager", "--no-optional-locks", "--no-replace-objects", "--no-lazy-fetch",
	"--no-advice", "--literal-pathspecs", "--glob-pathspecs", "--noglob-pathspecs", "--icase-pathspecs")

// Options of git's commands that read, by their whole names, with which they write a file or start a program after all.
var gitDoing = []string{"--output", "--lost-found", "--open-files-in-pager", "--upload-pack", "--exec"}

func judgeGit(run []string) (Verdict, string) {
	verdict, words := judgeGitVerb(run)
	if verdict == VerbReads {
		if option := gitOption(run); option != "" {
			return VerbChanges, "git " + option
		}
	}
	return verdict, words
}

// gitOption is the first option of a line of git's for which its command, which reads, may do more than that; or "".
func gitOption(run []string) string {
	i := 1
	for ; i < len(run) && strings.HasPrefix(run[i], "-"); i++ {
		if run[i] == "-c" && i+1 < len(run) {
			i++
			if name, _, _ := strings.Cut(run[i], "="); !isPlainSetting(name) {
				return "-c " + name
			}
		} else if !gitPlainOptions[run[i]] {
			return run[i]
		}
	}
	if i >= len(run) {
		return ""
	}
	verb, options := run[i], optionsIn(run[i+1:])
	if option := openOption(options); option != "" {
		return verb + " " + option
	}
	for _, option := range options {
		name, _, _ := strings.Cut(option, "=")
		// git takes the beginning of a long name for the whole.
		does := slices.ContainsFunc(gitDoing, func(whole string) bool { return len(name) > 2 && strings.HasPrefix(whole, name) })
		if !strings.HasPrefix(option, "--") {
			at := strings.IndexAny(option, "OefABCm") // grep's -O, unless it stands in the value of another
			does = verb == "archive" && strings.Contains(option, "o") || verb == "grep" && at > 0 && option[at] == 'O'
		}
		if does {
			return verb + " " + name
		}
	}
	return ""
}

// isPlainSetting says of a setting of git's that no program can stand in it, as in core.fsmonitor or diff.external.
func isPlainSetting(name string) bool {
	section, rest, _ := strings.Cut(strings.ToLower(name), ".")
	switch section {
	case "advice", "blame", "color", "column", "grep", "i18n", "log", "status":
		return true
	case "diff": // a name with a point in it is that of a driver
		return rest != "external" && !strings.Contains(rest, ".")
	case "core":
		return rest == "quotepath" || rest == "abbrev" || rest == "precomposeunicode"
	}
	return false
}

// optionsIn are the options among a command's arguments: none follows --.
func optionsIn(args []string) []string {
	var out []string
	for _, arg := range args {
		if arg == "--" {
			break
		}
		if strings.HasPrefix(arg, "-") {
			out = append(out, arg)
		}
	}
	return out
}

// openOption is the first option whose name a field is part of, or "": whoever fills the field could make it any option
// that the command has. Behind a long name and its = a field is a value. Behind one letter it may be one more: -n{count}.
func openOption(options []string) string {
	for _, option := range options {
		name := option
		if strings.HasPrefix(option, "--") {
			name, _, _ = strings.Cut(option, "=")
		}
		if isField(name) {
			return option
		}
	}
	return ""
}

func judgeGitVerb(run []string) (Verdict, string) {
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
	case noun == "auth" && (verb == "token" || verb == "git-credential"):
		return true
	case noun == "auth" && verb == "status":
		return showsToken(rest)
	case noun == "config" && verb == "get":
		return hasAny(rest, "oauth_token", "token")
	}
	return false
}

func glabSecret(noun, verb string, rest []string) bool {
	switch {
	case noun == "auth" && verb == "git-credential":
		return true
	case noun == "auth" && verb == "status":
		return showsToken(rest)
	case noun == "config" && verb == "get":
		return hasAny(rest, "token", "job_token")
	}
	return false
}

// showsToken finds --show-token, or -t, which may stand behind other letters, but not in the host that follows -h.
func showsToken(options []string) bool {
	return hasAny(options, "--show-token") || slices.ContainsFunc(options, func(option string) bool {
		letters, _, _ := strings.Cut(option, "h")
		return strings.HasPrefix(option, "-") && !strings.HasPrefix(option, "--") && strings.Contains(letters, "t")
	})
}

// judgeHub reads gh's and glab's command lines.
func judgeHub(run []string, reads map[string]map[string]bool, readWords map[string]bool, secret func(noun, verb string, rest []string) bool) (Verdict, string) {
	verdict, words := judgeHubVerb(run, reads, readWords, secret)
	if verdict == VerbReads && len(run) > 1 && run[1] != "api" { // judgeAPI knows the options of an api call
		if option := openOption(optionsIn(run[1:])); option != "" {
			return VerbChanges, words + " " + option
		}
	}
	return verdict, words
}

// judgeHubVerb reads NOUN VERB command lines, and the api command.
func judgeHubVerb(run []string, reads map[string]map[string]bool, readWords map[string]bool, secret func(noun, verb string, rest []string) bool) (Verdict, string) {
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
// out keeps fields as the query. A graphql call reads when it asks a question that is written out.
func judgeAPI(args []string, words string) (Verdict, string) {
	method, graphql, body := "", false, false
	var fields []apiField
	for i := 0; i < len(args); i++ {
		option, value, inside := apiOption(args[i])
		if !inside && i+1 < len(args) {
			value = args[i+1]
		}
		if isField(option) {
			return VerbChanges, words + " " + args[i]
		}
		switch option {
		case "":
			graphql = graphql || args[i] == "graphql"
			continue
		case "-X", "--method":
			method = value
		case "-f", "--raw-field":
			fields = append(fields, apiField{text: value})
		case "-F", "--field":
			fields = append(fields, apiField{text: value, typed: true})
		case "--input":
			body = true
		default:
			continue
		}
		if !inside {
			i++
		}
	}
	switch {
	case graphql && method == "" && !body && asksQuestion(fields):
		return VerbReads, words + " graphql"
	case graphql:
		return VerbChanges, words + " graphql"
	case method != "" && (isField(method) || !strings.EqualFold(method, "GET")):
		return VerbChanges, words + " -X " + method
	case method == "" && (body || len(fields) > 0):
		return VerbChanges, words + " with fields"
	}
	return VerbReads, words
}

// apiField is what an api call sends as name=value. A typed one (-F, --field) is read by the program: a value
// that begins with @ names a file.
type apiField struct {
	text  string
	typed bool
}

// apiOption reads an option of an api call: its name, and its value when it holds that too (inside). The
// letters of -i may stand before another option's: -iX is -i and -X.
func apiOption(arg string) (name, value string, inside bool) {
	if strings.HasPrefix(arg, "--") {
		return strings.Cut(arg, "=")
	}
	for strings.HasPrefix(arg, "-i") && len(arg) > 2 {
		arg = "-" + arg[2:]
	}
	if len(arg) < 2 || arg[0] != '-' {
		return "", "", false
	}
	return arg[:2], strings.TrimPrefix(arg[2:], "="), len(arg) > 2
}

var (
	questionStart  = regexp.MustCompile(`^query=\s*(?:query\b|\{)`)
	otherOperation = regexp.MustCompile(`(?i)mutation|subscription`)
	variableField  = regexp.MustCompile(`^([A-Za-z_][A-Za-z0-9_]*)(?:\[[A-Za-z0-9_]*\])*=`)
)

// asksQuestion: what a graphql call sends is one query, written out in the manifest with no field in it and no
// other operation beside it, and that query's variables.
func asksQuestion(fields []apiField) bool {
	queries := 0
	for _, f := range fields {
		if questionStart.MatchString(f.text) {
			queries++
			if placeholder.MatchString(f.text) || otherOperation.MatchString(f.text) {
				return false
			}
			continue
		}
		name := variableField.FindStringSubmatch(f.text)
		if name == nil || name[1] == "query" || name[1] == "operationName" || f.typed && strings.Contains(f.text, "=@") {
			return false
		}
	}
	return queries == 1
}

// namesFile: a field of the action made a typed field of an api call name a file, which the program would send.
// Only the manifest may.
func namesFile(program, previous, written, filled string) bool {
	switch programName(program) {
	case "gh", "glab":
	default:
		return false
	}
	valueOf := func(arg string) string {
		option, value, inside := apiOption(arg)
		if before, _, had := apiOption(previous); !had && (before == "-F" || before == "--field") {
			value = arg
		} else if !inside || option != "-F" && option != "--field" {
			return ""
		}
		_, value, _ = strings.Cut(value, "=")
		return value
	}
	return strings.HasPrefix(valueOf(filled), "@") && !strings.HasPrefix(valueOf(written), "@")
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
				`write the command and its options out, with one action per command, and give an option its value behind a = or as the next argument; or add "changes": true`
		}
		return fmt.Sprintf("%s runs %q, which changes something or can, and does not say so", name, words),
			`add "changes": true: the app then shows the command and asks before it runs`
	}
	return "", ""
}
