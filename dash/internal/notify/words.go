package notify

// This file has the words of the notes about runs: what the run's own page says of the same thing, but shorter. A title
// begins with what happened, since a long goal hides the end of its line. The page's words and these are held to each
// other by testdata/words.json, which its tests read too.

import (
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// ---- a task that waits

func needsNote(run summary, task taskState, d *detail, at int64) Note {
	n := Note{Kind: NeedsYou, Lamp: "hollow-red", At: at, Run: run.Key, Task: task.ID, Waiting: true}
	own, repo := d.task(task.ID), repoOf(run, task.ID)
	title := task.Title // unless it is no more than the id, which the note has
	if title == task.ID {
		title = ""
	}
	switch task.Status {
	case "NEEDS_INPUT":
		question := questionOf(own)
		if question != "" {
			n.Title, n.Meta = question, join(repo, firstNonEmpty(title, task.ID))
			break
		}
		n.Title, n.Meta = asksOf(own), join(repo, title)
	case "NEEDS_DECISION":
		why := whyStopped(own)
		if why != "" {
			n.Title, n.Meta = why, join(repo, title, "needs your decision")
			break
		}
		n.Title, n.Meta = task.ID+" waits for your decision", join(repo, title)
	default: // EXTERNAL
		n.Title, n.Meta = firstNonEmpty(title, task.ID)+" waits on a person", join(repo, goalOf(run))
	}
	return n
}

var (
	askedLine = regexp.MustCompile(`(?i)^the implementer asked:?$`)
	fence     = regexp.MustCompile("^\\s*(```|~~~)")
	isAsking  = regexp.MustCompile(`\?["'”’)*_` + "`" + `]*$`)
	marker    = regexp.MustCompile(`^\s*(?:#{1,6}|[-*+>]|\d+[.)])\s+`)
	emphasis  = regexp.MustCompile("\\*\\*(.*?)\\*\\*|__(.*?)__|`(.*?)`")
)

const longQuestion = 240 // characters: a longer sentence is no title

// The question a model ends with, after the one it has and the answers to pick from: "Which one do you want?"
var picking = []*regexp.Regexp{
	regexp.MustCompile(`(?i)^(?:so,? )?(?:which|what) (?:one|way|option|approach|of (?:the|these|those|them))\b.{0,60}\?\W*$`),
	regexp.MustCompile(`(?i)^(?:so,? )?(?:which|what|how) (?:do|would|should|shall) (?:you|i|we) (?:prefer|want|like|choose|pick|do|proceed|go on|go ahead|continue)(?: me to (?:do|take|use|pick|proceed|go on|go with|build|write))?\?\W*$`),
}

// questionsIn are the sentences of forge's needs_input text that ask something: "The implementer asked:", then the end of
// the implementer's last message. A question mark in code asks nothing.
func questionsIn(text string) []string {
	lines := strings.Split(strings.NewReplacer("\r\n", "\n", "\r", "\n").Replace(text), "\n")
	for len(lines) > 0 && (strings.TrimSpace(lines[0]) == "" || askedLine.MatchString(strings.TrimSpace(lines[0]))) {
		lines = lines[1:]
	}
	var found []string
	code := false
	for _, line := range lines {
		if fence.MatchString(line) {
			code = !code
		} else if !code {
			for _, sentence := range sentencesOf(line) {
				if isAsking.MatchString(sentence) {
					found = append(found, sentence)
				}
			}
		}
	}
	if last := len(found) - 1; last > 0 && slices.ContainsFunc(picking, func(words *regexp.Regexp) bool { return words.MatchString(plain(found[last])) }) {
		found = found[:last]
	}
	return found
}

// plain is a line without the marks of a list and of Markdown.
func plain(line string) string {
	return strings.TrimSpace(emphasis.ReplaceAllString(marker.ReplaceAllString(line, ""), "$1$2$3"))
}

// questionOf is what a task asks, in its own words, when it asks one thing in a sentence; "" when it does not.
func questionOf(task taskDetail) string {
	found := questionsIn(task.NeedsInput)
	if len(found) != 1 || utf8.RuneCountInString(found[0]) > longQuestion {
		return ""
	}
	return plain(found[0])
}

// asksOf says that a task asks something, where its own words are no title.
func asksOf(task taskDetail) string {
	if n := len(questionsIn(task.NeedsInput)); n > 1 {
		return task.ID + " has " + strconv.Itoa(n) + " questions"
	}
	return task.ID + " has a question"
}

// sentencesOf is a line cut into its sentences. "Use a library, e.g. decimal, for this?" is one: none begins with a small
// letter.
func sentencesOf(line string) []string {
	text := []rune(strings.TrimSpace(line))
	var out []string
	keep := func(sentence []rune) {
		switch s := strings.TrimSpace(string(sentence)); {
		case s == "":
		case len(out) > 0 && s[0] >= 'a' && s[0] <= 'z':
			out[len(out)-1] += " " + s
		default:
			out = append(out, s)
		}
	}
	from := 0
	for i := 0; i < len(text); {
		if !strings.ContainsRune(".!?", text[i]) {
			i++
			continue
		}
		for i < len(text) && strings.ContainsRune(".!?", text[i]) {
			i++
		}
		for i < len(text) && strings.ContainsRune("\"'”’)*_`", text[i]) {
			i++
		}
		if i == len(text) || unicode.IsSpace(text[i]) {
			keep(text[from:i])
			from = i
		}
	}
	keep(text[from:])
	return out
}

// whyStopped is why forge stopped a task for a decision, as the page's decisionOf says it; "" when it gives no reason
// that this app knows.
func whyStopped(task taskDetail) string {
	if task.Decision == nil {
		return ""
	}
	has := func(reason string) bool { return slices.Contains(task.Decision.Reasons, reason) }
	switch {
	case has("cap"):
		tries := task.Tries
		if task.Cap != nil {
			tries = *task.Cap
		}
		return fmt.Sprintf("%s used all of its %d tries", task.ID, tries)
	case has("plan"):
		if len(task.Decision.Outside) == 1 {
			return task.ID + " needs a change in a file that is not its own"
		}
		return task.ID + " needs a change in files that are not its own"
	case has("converging"):
		return "The reviews of " + task.ID + " keep finding new problems"
	case has("split"):
		return task.ID + " keeps failing, and no stronger model is left to try"
	}
	return ""
}

// ---- a task that a planner was asked to split

// splitNote is what came of it; nil when there is nothing to tell: the run went on with the parts, or a person stopped it.
func splitNote(run summary, at int64) *Note {
	title, why := run.Split.said()
	if title == "" {
		return nil
	}
	if run.Split.Ended > 0 {
		at = int64(run.Split.Ended * 1000)
	}
	n := &Note{Kind: NeedsYou, Title: title, Meta: join(repoOf(run, run.Split.Task), strings.TrimSuffix(why, ".")), Lamp: "hollow-red", At: at, Run: run.Key, Task: run.Split.Task}
	for _, task := range slices.Concat(run.Tasks, run.parts()) {
		n.Waiting = n.Waiting || task.ID == n.Task && waitingStatus[task.Status]
	}
	return n
}

// said is what came of a split and why, as the page says it (web/src/lib/splits.ts); "" when the run went on with the
// parts, and when it was stopped.
func (s split) said() (title, why string) {
	switch s.State {
	case "whole":
		return "The planner keeps " + s.Task + " in one piece", s.Text
	case "failed", "refused":
		return s.Task + " was not split into parts", firstNonEmpty(s.Words, s.Text)
	case "split":
		if s.Text != "" {
			return s.Task + " is in " + plural(s.Parts, "part") + ", but its run did not go on", s.Words
		}
	}
	return "", ""
}

// ---- a plan

func planNote(run summary, now time.Time) Note {
	tasks := max(run.TaskCount, len(run.Tasks))
	return Note{Kind: PlanReady, Title: "Plan ready: " + goalOf(run), Meta: join(plural(tasks, "task"), repoName(run)),
		Lamp: "hollow-red", At: runTime(run, now).UnixMilli(), Run: run.Key, Waiting: true}
}

// ---- the end of a run

// fate is what became of a task: words that go on after its name, and after the names of several with the same.
type fate struct{ one, many string }

// broke is the fate of a task that broke, by its status.
var broke = map[string]fate{
	"FAIL":     {"failed", "failed"},
	"ERROR":    {"stopped with an error", "stopped with an error"},
	"CONFLICT": {"clashes with work merged before it", "clash with work merged before them"},
	"TIMEOUT":  {"ran out of time", "ran out of time"},
}

// endNote says how a run ended. One whose checks fail, or whose final review asks for changes, says that, and goes by the
// switch of that kind when the user has it on. own is the command that ran it, when the app started that.
func (c *Center) endNote(run summary, state string, own *launch, read func() *detail, at int64) *Note {
	if run.Kind == "solo" {
		return c.soloNote(run, read(), at)
	}
	goal, repo, total, done := goalOf(run), repoName(run), run.total(), run.done()
	n := &Note{Kind: RunEnded, Lamp: "red", At: at, Run: run.Key}
	or := func(kind string) string {
		if c.On(kind) {
			return kind
		}
		return RunEnded
	}
	switch {
	case state == stateFinished:
		n.Title, n.Lamp = "Finished: "+goal, "green"
		n.Meta = join(repo, plural(total, "task"), wellWords(run))
		if run.Landed != nil {
			n.Meta = join(n.Meta, "in "+run.landedIn())
		}
	case state == stateFailed && done == total && run.Verification == "FAIL":
		n.Kind, n.Title = or(Verification), "The checks fail: "+goal
		n.Meta = join(repo, firstNonEmpty(read().failing(), allIn(total)))
	case state == stateFailed && done == total:
		n.Kind, n.Title = or(Review), "The final review asks for changes: "+goal
		n.Meta = join(repo, firstNonEmpty(read().findings(), allIn(total)))
	case state == stateStopped && done == total && run.judged() == reviewUnclear:
		n.Kind, n.Title, n.Lamp = or(Review), "The final review "+unclear(run)+": "+goal, "hollow-amber"
		n.Meta = join(repo, unclearWhy(run), allIn(total))
	case state == stateFailed:
		n.Title, n.Meta = "Failed: "+goal, join(repo, brokenIn(run, read))
	case own != nil && own.refused() && (own.Exit != nil || run.count("PENDING") == total):
		return refusalNote(run, own, at)
	default:
		n.Title, n.Lamp, n.Meta = "Stopped: "+goal, "hollow-amber", join(repo, read().stopped(), someOf(done, total)+" done")
		if stuck, lamp := read().stuck(); stuck != "" {
			n.Lamp, n.Meta = lamp, join(repo, stuck, someOf(done, total)+" done")
		}
	}
	return n
}

// refusalNote is of a run that forge did not start, or did not go on with, and why.
func refusalNote(run summary, own *launch, at int64) *Note {
	title := "Could not go on: "
	if run.count("PENDING") == run.total() {
		title = "Could not start: "
	}
	return &Note{Kind: RunEnded, Title: title + goalOf(run), Meta: join(repoName(run), lastWord(own.Said)), Lamp: "red", At: at, Run: run.Key}
}

func wellWords(run summary) string {
	checked, reviewed := run.Verification == "PASS", run.judged() == reviewPassed
	switch {
	case run.Verification == "INTERRUPTED":
		return "its checks were stopped"
	case checked && reviewed:
		return "the checks and the final review pass"
	case checked:
		return "the checks pass"
	case reviewed:
		return "the final review passes"
	}
	return ""
}

func allIn(total int) string {
	if total == 1 {
		return "its task is in"
	}
	return allOf(total) + " are in"
}

func allOf(total int) string {
	if total == 2 {
		return "both tasks"
	}
	return "all " + strconv.Itoa(total) + " tasks"
}

func someOf(n, total int) string {
	return fmt.Sprintf("%d of %s", n, plural(total, "task"))
}

// brokenIn says which of a run's tasks broke, and how. A part of one that was split has a name here. Where they are too
// many for names, the task it is a part of counts, and once.
func brokenIn(run summary, read func() *detail) string {
	var broken []taskState
	tasks := map[string]bool{}
	for _, task := range slices.Concat(run.Tasks, run.parts()) {
		if brokenStatus[task.Status] {
			whole, _, _ := strings.Cut(task.ID, "/")
			broken, tasks[whole] = append(broken, task), true
		}
	}
	d, how := read(), broke["FAIL"]
	alike := len(broken) > 0 && !slices.ContainsFunc(broken, func(task taskState) bool { return d.howItBroke(task) != d.howItBroke(broken[0]) })
	if alike {
		how = d.howItBroke(broken[0])
	}
	switch {
	case len(broken) == 1:
		return broken[0].ID + " " + how.one
	case len(broken) == 2 && alike:
		return broken[0].ID + " and " + broken[1].ID + " " + how.many
	case len(tasks) == run.total():
		return allOf(len(tasks)) + " " + how.many
	}
	return someOf(len(tasks), run.total()) + " " + how.many
}

// howItBroke says more of a task that broke than its status does, where the run's detail has it.
func (d *detail) howItBroke(task taskState) fate {
	own := d.task(task.ID).Stopped
	switch {
	case task.Status == "CONFLICT" && own != nil && len(own.Files) == 0 && own.Said != "":
		return fate{"is ready, but git could not merge it", "are ready, but git could not merge them"}
	case d == nil || task.Status != "FAIL":
		return broke[task.Status]
	case own != nil && own.Why == "empty":
		return fate{"ended without changing anything", "ended without changing anything"}
	case own != nil && own.Why == "same":
		return fate{"changed nothing new on its last try", "changed nothing new on their last try"}
	}
	return fate{"failed its review", "failed their reviews"}
}

// failing is how many tests fail, but for those that failed before the run.
func (d *detail) failing() string {
	if d == nil || d.Verification == nil {
		return ""
	}
	n := 0
	for _, test := range d.Verification.Failing {
		if !test.Known {
			n++
		}
	}
	switch n {
	case 0:
		return ""
	case 1:
		return "1 test fails"
	}
	return strconv.Itoa(n) + " tests fail"
}

// findings is how much the final review found.
func (d *detail) findings() string {
	if d == nil || d.FinalReview == nil || d.FinalReview.Findings == nil {
		return ""
	}
	return foundWords(d.FinalReview.Findings.Confirmed, d.FinalReview.Findings.Worst)
}

func foundWords(confirmed int, worst string) string {
	found := plural(confirmed, "finding")
	switch {
	case confirmed == 0:
		return ""
	case worst == "":
		return found
	case confirmed == 1:
		return found + ", a " + worst
	}
	return found + ", the worst " + worst
}

// ---- what stopped a run

// stopped is what stopped a run at a provider: first what waits for the user.
func (d *detail) stopped() string {
	var found *stop
	for _, task := range d.all() {
		if task.Infra != nil && (found == nil || task.Infra.NeedsYou && !found.NeedsYou) {
			found = task.Infra
		}
	}
	if found == nil {
		return ""
	}
	return found.said()
}

// stuck is a review of several tasks at once that forge cannot end by itself, as the page says it (web/src/lib/next.ts),
// and its lamp; "" when there is none.
func (d *detail) stuck() (string, string) {
	if d == nil {
		return "", ""
	}
	for _, group := range d.Groups {
		if group.Review != "group" || group.Merged {
			continue
		}
		name := "“" + firstNonEmpty(group.Title, group.ID) + "”"
		switch group.Status {
		case "NEEDS_DECISION":
			if strings.Contains(group.Decision, "ambiguous") {
				return "the review of " + name + " waits for your decision", "hollow-red"
			}
			return name + " is too much for one review", "hollow-red"
		case "CONFLICT":
			return "the tasks of " + name + " changed the same lines", "red"
		case "UNKNOWN":
			return "the review of " + name + " has no clear verdict", "hollow-amber"
		case "ERROR":
			return "the review of " + name + " stopped with an error", "red"
		}
	}
	return "", ""
}

var harnessNames = map[string]string{
	"claude": "Claude", "codex": "Codex", "openclaude": "OpenClaude", "opencode": "OpenCode", "antigravity": "Antigravity", "grok": "Grok",
	"pi": "Pi", "kimi": "Kimi Code", "copilot": "Copilot CLI", "qwen": "Qwen Code", "vibe": "Mistral Vibe",
}

// stopText says what stopped tasks at a provider, as the page does (web/src/lib/stops.ts).
func stopText(s stop) string {
	who := firstNonEmpty(harnessNames[s.Harness], s.Harness, s.Model)
	whose, to := who+"'s", who
	if who == "" {
		who, whose, to = "The provider", "The provider's", "the provider"
	}
	switch s.Cause {
	case "usage_limit":
		return whose + " usage limit is reached."
	case "rate_limit":
		return who + " takes no more requests for a while."
	case "capacity":
		return who + " is at capacity."
	case "budget":
		return "The budget for " + to + " is used up."
	case "auth":
		return who + " is not signed in."
	case "network":
		return "The network failed on the way to " + to + "."
	case "provider_down":
		return who + " is down."
	case "empty":
		return who + " gave an empty answer."
	case "cancelled":
		return "A call to " + to + " was cancelled."
	}
	return who + " stopped the work."
}

var (
	saysWhy = regexp.MustCompile(`(?i)^(forge[a-z-]*(\.sh|\.py)?|fatal|error|bash|git):`)
	speaker = regexp.MustCompile(`(?i)^(forge[a-z-]*(\.sh|\.py)?|fatal|error):\s*`)
	lists   = regexp.MustCompile(`(\s*\([^()]*\))?:$`) // a line that only announces the ones after it
)

// lastWord is the line of a log that says why a command ended: the last one that forge, git or the shell calls an error,
// else its last. The page has the same (web/src/lib/stops.ts).
func lastWord(said string) string {
	last, told := "", ""
	for _, line := range strings.Split(said, "\n") {
		if line = strings.TrimSpace(line); line == "" {
			continue
		}
		last = line
		if saysWhy.MatchString(line) {
			told = line
		}
	}
	word := speaker.ReplaceAllString(firstNonEmpty(told, last), "")
	return capital(strings.TrimSpace(lists.ReplaceAllString(word, "")))
}

// ---- what is done with a run whose tasks are in

// checksNote is how the checks went that ran by themselves. own is their command, when the app started it.
func checksNote(run summary, own *launch, d *detail, at int64) *Note {
	n := &Note{Kind: Verification, Lamp: "red", Meta: repoName(run), At: at, Run: run.Key}
	switch goal := goalOf(run); {
	case own != nil && own.cut():
		n.Title, n.Lamp = "The checks were stopped: "+goal, "hollow-amber"
	case own != nil && own.refused():
		n.Title, n.Meta = "The checks could not start: "+goal, join(n.Meta, lastWord(own.Said))
	case run.Verification == "FAIL":
		n.Title, n.Meta = "The checks fail: "+goal, join(n.Meta, d.failing())
	case run.Verification == "PASS":
		n.Title, n.Lamp = "The checks pass: "+goal, "green"
	default:
		return nil
	}
	return n
}

// reviewNote is what a final review that ran by itself said.
func reviewNote(run summary, own *launch, d *detail, at int64) *Note {
	n := &Note{Kind: Review, Lamp: "red", Meta: repoName(run), At: at, Run: run.Key}
	infra := d.unreviewed(own)
	switch goal, review := goalOf(run), judgedBy(run.FinalReview); {
	case own != nil && own.cut():
		n.Title, n.Lamp = "The final review was stopped: "+goal, "hollow-amber"
	case infra != nil:
		n.Title, n.Lamp, n.Meta = "The final review did not take place: "+goal, infra.lamp(), join(n.Meta, infra.said())
	case own != nil && own.refused():
		n.Title, n.Meta = "The final review could not start: "+goal, join(n.Meta, lastWord(own.Said))
	case review == reviewPassed: // one that found something has it told, though it held nothing back
		n.Title, n.Lamp, n.Meta = "The final review passes: "+goal, "green", join(n.Meta, d.findings())
	case review == reviewChanges:
		n.Title, n.Meta = "The final review asks for changes: "+goal, join(n.Meta, d.findings())
	case review == reviewUnclear:
		n.Title, n.Lamp, n.Meta = "The final review "+unclear(run)+": "+goal, "hollow-amber", join(n.Meta, unclearWhy(run))
	default:
		return nil
	}
	return n
}

// unclear says after "The final review" that it settled nothing.
func unclear(run summary) string {
	if strings.EqualFold(run.FinalReview, "INVALIDATED") {
		return "does not count"
	}
	return "has no clear verdict"
}

// unclearWhy is why, where forge wrote that down.
func unclearWhy(run summary) string {
	if strings.EqualFold(run.FinalReview, "INVALIDATED") {
		return "files changed while it read them"
	}
	return ""
}

// landNote says that a run is in the user's branch, or why it did not get there; nil when only an agent tried, which
// sees to it itself.
func landNote(run summary, own *launch, d *detail, at int64) *Note {
	n := &Note{Kind: RunEnded, Lamp: "red", At: at, Run: run.Key}
	try := d.lastTry(own)
	into := try.into()
	landed := run.Landed != nil && !run.Landed.Remote
	if landed && (run.Landed.Branch != "" || into == "") {
		into = run.landedIn()
	}
	if landed || try.State == "merged" {
		n.Title, n.Lamp = "Taken into "+branchOf(into)+": "+goalOf(run), "green"
		n.Meta = join(repoName(run), plural(run.total(), "task"))
		return n
	}
	if own == nil {
		return nil
	}
	why := lastWord(own.Said)
	in, of := "", "" // the one of several repositories that stood in the way
	if try.Repo != "" {
		in, of = " in "+try.Repo, " of "+try.Repo
	}
	switch try.State {
	case "conflict":
		why = branchOf(try.Branch) + of + " and this run changed the same lines"
	case "refused":
		why = "git could not merge it" + in
		if try.Said != "" {
			why += ": " + try.Said
		}
	case "checks":
		why = "the checks" + of + " fail on both together"
	case "review":
		switch infra, review := d.unreviewed(own), judgedBy(run.FinalReview); {
		case infra != nil:
			n.Lamp, why = infra.lamp(), "the final review did not take place: "+infra.said()
		case review == reviewChanges:
			why = "the final review asks for changes"
		case review == reviewUnclear:
			n.Lamp, why = "hollow-amber", "the final review "+unclear(run)
		default:
			n.Lamp, why = "hollow-amber", "the final review did not take place"
		}
	case "moved":
		n.Lamp, why = "hollow-amber", branchOf(try.Branch)+of+" moved on while the checks ran"
	default:
		if own.cut() {
			n.Lamp, why = "hollow-amber", "it was stopped"
		}
	}
	n.Title = "Not taken into " + branchOf(firstNonEmpty(into, run.startedFrom())) + ": " + goalOf(run)
	n.Meta = join(repoName(run), why)
	return n
}

func branchOf(name string) string { return firstNonEmpty(name, "your branch") }

// theirs is the branch that several repositories share.
func theirs(branches []string) string {
	if len(branches) == 0 || branches[0] == "" || slices.ContainsFunc(branches, func(one string) bool { return one != branches[0] }) {
		return "your branches"
	}
	return branches[0]
}

// into is the branch that a try was to take the run into: in several repositories one of each.
func (l landing) into() string {
	if len(l.Repos) == 0 {
		return l.Branch
	}
	branches := make([]string, len(l.Repos))
	for i, repo := range l.Repos {
		branches[i] = repo.Branch
	}
	return theirs(branches)
}

// landedIn is the branch that has the run's work: in several repositories one of each that it changed.
func (s summary) landedIn() string {
	var branches []string
	for _, repo := range s.Repos {
		if repo.Changed && repo.Landed != nil {
			branches = append(branches, repo.Landed.Branch)
		}
	}
	if len(branches) == 0 {
		return branchOf(s.Landed.Branch)
	}
	return theirs(branches)
}

// startedFrom is the branch that the run started from: in several repositories one of each.
func (s summary) startedFrom() string {
	if len(s.Repos) == 0 {
		return s.RepoBranch
	}
	branches := make([]string, len(s.Repos))
	for i, repo := range s.Repos {
		branches[i] = repo.Branch
	}
	return theirs(branches)
}

// ---- words

// goalOf is a run's name in a note: its goal's first line, else its run id, else its key.
func goalOf(run summary) string {
	return firstNonEmpty(firstLine(run.Goal), run.RunID, run.Key)
}

func firstLine(text string) string {
	line, _, _ := strings.Cut(strings.TrimSpace(text), "\n")
	return strings.TrimSpace(line)
}

// repoName is where a run works: the last part of its repository's path, or the names of several.
func repoName(run summary) string {
	if len(run.Repos) == 0 {
		return folderName(firstNonEmpty(run.RepoRoot, run.Repo))
	}
	names := make([]string, len(run.Repos))
	for i, repo := range run.Repos {
		names[i] = repo.Name
	}
	return strings.Join(names, " + ")
}

// repoOf is where one of its tasks works.
func repoOf(run summary, task string) string {
	if repo := run.in(task); repo != nil {
		return repo.Name
	}
	return repoName(run)
}

func folderName(path string) string {
	parts := strings.FieldsFunc(path, func(r rune) bool { return r == '/' || r == '\\' })
	if len(parts) == 0 {
		return path
	}
	return parts[len(parts)-1]
}

func plural(n int, word string) string {
	if n == 1 {
		return "1 " + word
	}
	return strconv.Itoa(n) + " " + word + "s"
}

func capital(text string) string {
	first, size := utf8.DecodeRuneInString(text)
	if size == 0 {
		return ""
	}
	return string(unicode.ToUpper(first)) + text[size:]
}

func join(parts ...string) string {
	var kept []string
	for _, p := range parts {
		if p != "" {
			kept = append(kept, p)
		}
	}
	return strings.Join(kept, " · ")
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if v != "" {
			return v
		}
	}
	return ""
}

// clip keeps a line short enough for a row, on one line. The marks that turn what comes after them around would turn the
// rest of the row too: they are left out.
func clip(text string) string {
	text = strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if r >= 0x202a && r <= 0x202e || r >= 0x2066 && r <= 0x2069 {
			return -1
		}
		return r
	}, text)), " ")
	if utf8.RuneCountInString(text) <= maxText {
		return text
	}
	runes := []rune(text)
	return strings.TrimSpace(string(runes[:maxText-1])) + "…"
}
