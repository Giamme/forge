package command

import (
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

// The requests the page can send: {"kind": "...", "run": "<key>", ...the kind's fields}. Each kind is
// one forge command, built as forge-ui's write routes build it (ui/forge_ui/control.py) with the actor
// `ui`, so control.log and the dataset record that the change came from the app. Only shapes and types
// are checked here: whether a key exists, a value is in range or a spec runs is forge's to say, and the
// dialog shows what it said.
//
//	control.set     key, value, task?           forge control set PLAN KEY VALUE [--task ID]
//	control.drain                               forge control drain PLAN
//	control.resume                              forge control resume PLAN
//	control.stop    now?                        forge control stop RUN [--now]   (a solo run too, which only --now ends)
//	control.models  tier, dwarf?, qa?           forge control models PLAN TIER [--dwarf SPECS] [--qa SPECS]
//	control.agents  tier, dwarf?, qa?           forge control agents PLAN TIER [--dwarf NAME] [--qa NAME]
//	control.agent   task, agent, role?          forge control agent PLAN ID NAME [--role R]
//	control.extensions  task, give?, take?      forge control extensions PLAN ID +X --block=X
//	control.skills  task, force?, drop?,        forge control skills PLAN ID +S =S --block=S [--role R] [--clear]
//	                block?, role?, clear?
//	control.pin     task, spec                  forge control pin PLAN ID SPEC
//	control.unpin   task                        forge control unpin PLAN ID
//	control.retry   task, dwarf?, text?, go_on? forge control retry PLAN ID [--dwarf SPEC] [--steer-file -]
//	                                            (text: what to tell its dwarf on this try, on stdin)
//	control.answer  task, text, go_on?          forge control retry PLAN ID --answer-file -   (the text on stdin)
//	control.decide  task, reason,               forge control retry PLAN ID --decide CHOICE|--dwarf SPEC --reason=TEXT --approved
//	                choice|files|dwarf,         (files: paths no task declares, --decide files+=PATH,PATH)
//	                go_on?
//	control.accept  task, reason, go_on?        forge control accept PLAN ID --reason=TEXT --approved   (tasks in
//	                                            place of task: one command for each)
//	                                            (these four with --wait: forge says when a run at work refuses them)
//	control.steer   task, text, now?            forge control steer PLAN ID --file - [--now]  (the text on stdin)
//	control.done    task, evidence, go_on?      forge control done PLAN ID --evidence=TEXT   (an external step)
//	group.retry     group, tasks?, retry?,      forge group retry PLAN GID [--tasks ID,ID]   (one review for several
//	                go_on?                      tasks: tasks are the ones that have to change after it. retry: then
//	                                            forge control retry PLAN ID for each, before the run goes on)
//	group.alone     group, go_on?               forge group set PLAN GID --review task   (each of its tasks gets a
//	                                            review of its own instead)
//	runs.rm         dry_run?, archive?,         forge runs rm RUN_DIR --dry-run | --yes [--no-archive] [--worktrees] [--branches]
//	                worktrees?, branches?
//	handoff.note    text                        forge handoff note RUN_DIR TEXT
//	profile.use     name|none                   forge config profile use NAME|--none   (no run: the models every run uses)
//	profile.create  name, body                  forge config profile create NAME --file -   (the body, a JSON
//	                                            object, on stdin; forge checks every spec in it)
//	profile.edit    name, body                  forge config profile edit NAME --file -     (the same, over one of yours)
//	profile.rm      name                        forge config profile rm NAME
//
// Every control command but these ends with `--actor ui`; so does handoff.note. A delete (runs.rm
// without dry_run) is prepared and run only after its dry run, with the same choices, ended well.
//
// go_on (with take_over?) is for a run that stopped: once the command ended well, a second one goes on
// with the run (goOn). In a live run its scheduler does that by itself, and the second changes nothing, unless the run
// ended before it took the change. A run at its checks takes no request: with stop_checks they are stopped first
// (stopChecks), and the run that goes on has them again at its end.
//
// PLAN is the run's folder. A task is one of its tasks, or a part of one that was split, by its path (cart/cart-code):
// PLAN is then the folder of the plan that the part is in (taskIn), while going on is always the run's.

const (
	controlTimeout = 2 * time.Minute  // forge-ui allows 60 s; a pin's model check alone can take that long
	goOnTimeout    = 5 * time.Minute  // a change and going on: resume saves what each task a dead run left at work
	deleteTimeout  = 15 * time.Minute // forge-ui's DELETE_TIMEOUT_S: worktrees, branches and the archive
	noteTimeout    = time.Minute
)

// The limits forge-ui and forge put on the values (control.py, forge-control.py, forge-handoff.py).
const (
	maxField   = 256  // an argv value: a key, a value, a spec, a name
	maxMessage = 8000 // an answer, a steer message (ANSWER_MAX, STEER_MAX)
	maxReason  = 2000 // why a decision or an accept was made
	maxNote    = 2000 // a handoff note (NOTE_MAX)
	maxProof   = 4000 // an external step's evidence (forge_external.EVIDENCE_MAX)
	maxSkills  = 32
	maxAdded   = 20       // files a decision adds to a task (files_paths in scripts/forge-control.py)
	maxProfile = 32 << 10 // a profile's body: routing, policies, gates and budget
)

var (
	runKey      = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	profile     = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`)
	taskID      = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`)
	groupID     = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,39}$`)
	skillRef    = regexp.MustCompile(`^[A-Za-z0-9_.][A-Za-z0-9_.:@-]{0,127}(#[0-9a-f]{8})?$`)
	extensionID = regexp.MustCompile(`^[a-z][a-z0-9-]{1,31}$`)
	decision    = regexp.MustCompile(`^(retry=([1-9]|1[0-9]|20)|threshold=P[0-3])$`)
	spaces      = regexp.MustCompile(`\s+`)

	wholeCommit = regexp.MustCompile(`^([0-9a-f]{40}|[0-9a-f]{64})$`)
	repoWord    = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$`) // forge_repos.NAME: a repository of a run in several
)

var (
	plan    = []string{"plan"}
	anyRun  = []string{"plan", "solo"}
	roles   = []string{"dwarf", "qa"}
	actorUI = []string{"--actor", "ui"}
	waited  = append([]string{"--wait"}, actorUI...) // of a request that a run at work takes or refuses
)

// request is a request's fields. Each kind reads only its own; parse refuses any other.
type request struct {
	Kind       string          `json:"kind"`
	Run        string          `json:"run"`
	Task       string          `json:"task"`
	Group      string          `json:"group"`
	Tasks      []string        `json:"tasks"`
	Retry      []string        `json:"retry"`
	Key        string          `json:"key"`
	Value      string          `json:"value"`
	Tier       string          `json:"tier"`
	Dwarf      *string         `json:"dwarf"`
	QA         *string         `json:"qa"`
	Agent      string          `json:"agent"`
	Role       *string         `json:"role"`
	Spec       string          `json:"spec"`
	Force      []string        `json:"force"`
	Drop       []string        `json:"drop"`
	Block      []string        `json:"block"`
	Clear      bool            `json:"clear"`
	Give       []string        `json:"give"`
	Take       []string        `json:"take"`
	Text       string          `json:"text"`
	Choice     *string         `json:"choice"`
	Files      []string        `json:"files"`
	Reason     string          `json:"reason"`
	Evidence   string          `json:"evidence"`
	Now        bool            `json:"now"`
	GoOn       bool            `json:"go_on"`
	TakeOver   bool            `json:"take_over"`
	StopChecks bool            `json:"stop_checks"`
	DryRun     bool            `json:"dry_run"`
	Archive    *bool           `json:"archive"`
	Worktrees  bool            `json:"worktrees"`
	Branches   bool            `json:"branches"`
	Name       string          `json:"name"`
	None       bool            `json:"none"`
	Body       json.RawMessage `json:"body"`
}

// built is a command's arguments after the program, the text for its stdin, and its dry-run gate.
type built struct {
	args   []string
	then   [][]string // the commands after it, once it ended well
	input  string
	gate   string // the choices a delete and its dry run share
	dryRun bool
}

type kind struct {
	fields  []string // the fields it takes besides kind and run
	runs    []string // the kinds of run it acts on; none: it takes no run
	timeout time.Duration
	build   func(q *request, run Run) (built, error)
}

var kinds = map[string]kind{
	"control.set": {fields: []string{"key", "value", "task"}, runs: plan, build: func(q *request, run Run) (built, error) {
		key, err := field("key", q.Key)
		if err != nil {
			return built{}, err
		}
		value, err := field("value", q.Value)
		if err != nil {
			return built{}, err
		}
		if q.Task == "" {
			return built{args: append([]string{"control", "set", run.Dir, key, value}, actorUI...)}, nil
		}
		dir, task, err := taskOf(q, run)
		if err != nil {
			return built{}, err
		}
		return built{args: append([]string{"control", "set", dir, key, value, "--task", task}, actorUI...)}, nil
	}},
	"control.drain":  {runs: plan, build: plain("drain")},
	"control.resume": {runs: plan, build: plain("resume")},
	"control.stop": {fields: []string{"now"}, runs: anyRun, build: func(q *request, run Run) (built, error) {
		args := []string{"control", "stop", run.Dir}
		if q.Now {
			args = append(args, "--now")
		}
		return built{args: append(args, actorUI...)}, nil
	}},
	"control.models": {fields: []string{"tier", "dwarf", "qa"}, runs: plan, build: perTier("models")},
	"control.agents": {fields: []string{"tier", "dwarf", "qa"}, runs: plan, build: perTier("agents")},
	"control.agent": {fields: []string{"task", "agent", "role"}, runs: plan, build: func(q *request, run Run) (built, error) {
		dir, task, err := taskOf(q, run)
		if err != nil {
			return built{}, err
		}
		agent, err := field("agent", q.Agent)
		if err != nil {
			return built{}, err
		}
		args := []string{"control", "agent", dir, task, agent}
		if q.Role != nil {
			if !contains(roles, *q.Role) {
				return built{}, invalid("role must be dwarf or qa")
			}
			args = append(args, "--role", *q.Role)
		}
		return built{args: append(args, actorUI...)}, nil
	}},
	"control.skills": {fields: []string{"task", "force", "drop", "block", "role", "clear"}, runs: plan, build: func(q *request, run Run) (built, error) {
		dir, task, err := taskOf(q, run)
		if err != nil {
			return built{}, err
		}
		// +S and =S first: the CLI takes no positional after an option. A block is --block=S, as a -S
		// would read as an option.
		args := []string{"control", "skills", dir, task}
		named := 0
		for _, list := range []struct {
			name  string
			items []string
			form  string
		}{{"force", q.Force, "+%s"}, {"drop", q.Drop, "=%s"}, {"block", q.Block, "--block=%s"}} {
			if len(list.items) > maxSkills {
				return built{}, invalid("%s must be a list of at most %d skills", list.name, maxSkills)
			}
			for _, item := range list.items {
				if !skillRef.MatchString(item) {
					return built{}, invalid("%s holds a value that is not a skill name", list.name)
				}
				args = append(args, fmt.Sprintf(list.form, item))
				named++
			}
		}
		if named == 0 && !q.Clear {
			return built{}, invalid("skills needs force, block, drop or clear")
		}
		if q.Role != nil {
			if !contains(roles, *q.Role) {
				return built{}, invalid("role must be dwarf or qa")
			}
			args = append(args, "--role", *q.Role)
		}
		if q.Clear {
			args = append(args, "--clear")
		}
		return built{args: append(args, actorUI...)}, nil
	}},
	// Which extensions of the app a task works with, for its next try.
	"control.extensions": {fields: []string{"task", "give", "take"}, runs: plan, build: func(q *request, run Run) (built, error) {
		dir, task, err := taskOf(q, run)
		if err != nil {
			return built{}, err
		}
		if n := len(q.Give) + len(q.Take); n == 0 || n > maxSkills {
			return built{}, invalid("extensions needs give or take, %d extensions at most", maxSkills)
		}
		args := []string{"control", "extensions", dir, task}
		for _, list := range []struct {
			items []string
			form  string
		}{{q.Give, "+%s"}, {q.Take, "--block=%s"}} {
			for _, item := range list.items {
				if !extensionID.MatchString(item) {
					return built{}, invalid("%q is not an extension's id", item)
				}
				args = append(args, fmt.Sprintf(list.form, item))
			}
		}
		return built{args: append(args, actorUI...)}, nil
	}},
	"control.pin": {fields: []string{"task", "spec"}, runs: plan, build: func(q *request, run Run) (built, error) {
		dir, task, err := taskOf(q, run)
		if err != nil {
			return built{}, err
		}
		spec, err := field("spec", q.Spec)
		if err != nil {
			return built{}, err
		}
		return built{args: append([]string{"control", "pin", dir, task, spec}, actorUI...)}, nil
	}},
	"control.unpin": {fields: []string{"task"}, runs: plan, build: func(q *request, run Run) (built, error) {
		dir, task, err := taskOf(q, run)
		if err != nil {
			return built{}, err
		}
		return built{args: append([]string{"control", "unpin", dir, task}, actorUI...)}, nil
	}},
	"control.retry": {fields: []string{"task", "dwarf", "text", "go_on", "take_over", "stop_checks"}, runs: plan, build: func(q *request, run Run) (built, error) {
		dir, task, err := taskOf(q, run)
		if err != nil {
			return built{}, err
		}
		args := []string{"control", "retry", dir, task}
		if q.Dwarf != nil {
			spec, err := field("dwarf", *q.Dwarf)
			if err != nil {
				return built{}, err
			}
			args = append(args, "--dwarf", spec)
		}
		if q.Text == "" {
			return built{args: append(args, waited...)}, nil
		}
		text, err := message(q.Text)
		if err != nil {
			return built{}, err
		}
		return built{args: append(append(args, "--steer-file", "-"), waited...), input: text}, nil
	}},
	"control.answer": {fields: []string{"task", "text", "go_on", "take_over", "stop_checks"}, runs: plan, build: func(q *request, run Run) (built, error) {
		dir, task, err := taskOf(q, run)
		if err != nil {
			return built{}, err
		}
		text, err := message(q.Text)
		if err != nil {
			return built{}, err
		}
		return built{args: append([]string{"control", "retry", dir, task, "--answer-file", "-"}, waited...), input: text}, nil
	}},
	"control.decide": {fields: []string{"task", "choice", "files", "dwarf", "reason", "go_on", "take_over", "stop_checks"}, runs: plan, build: func(q *request, run Run) (built, error) {
		dir, task, err := taskOf(q, run)
		if err != nil {
			return built{}, err
		}
		args := []string{"control", "retry", dir, task}
		switch {
		case q.Choice != nil && q.Dwarf != nil, len(q.Files) > 0 && (q.Choice != nil || q.Dwarf != nil):
			return built{}, invalid("a decision is one of a choice, files or another dwarf")
		case len(q.Files) > 0:
			files, err := addedFiles(q.Files)
			if err != nil {
				return built{}, err
			}
			args = append(args, "--decide", "files+="+files)
		case q.Choice != nil:
			if !decision.MatchString(*q.Choice) {
				return built{}, invalid("choice must be retry=N (1 to 20) or threshold=P0 to P3")
			}
			args = append(args, "--decide", *q.Choice)
		case q.Dwarf != nil:
			spec, err := field("dwarf", *q.Dwarf)
			if err != nil {
				return built{}, err
			}
			args = append(args, "--dwarf", spec)
		default:
			return built{}, invalid("a decision needs a choice, files or a dwarf")
		}
		reason, err := reasonOf(q.Reason)
		if err != nil {
			return built{}, err
		}
		return built{args: append(append(args, "--reason="+reason, "--approved"), waited...)}, nil
	}},
	"control.accept": {fields: []string{"task", "tasks", "reason", "go_on", "take_over", "stop_checks"}, runs: plan, build: func(q *request, run Run) (built, error) {
		tasks := q.Tasks
		if len(tasks) == 0 {
			if _, _, err := taskOf(q, run); err != nil {
				return built{}, err
			}
			tasks = []string{q.Task}
		} else if q.Task != "" {
			return built{}, invalid("give task or tasks, not both")
		} else if err := taskIDs("tasks", tasks, true); err != nil {
			return built{}, err
		}
		reason, err := reasonOf(q.Reason)
		if err != nil {
			return built{}, err
		}
		var steps [][]string
		for _, name := range tasks {
			dir, task, _ := taskIn(run.Dir, name)
			steps = append(steps, append([]string{"control", "accept", dir, task, "--reason=" + reason, "--approved"}, waited...))
		}
		return built{args: steps[0], then: steps[1:]}, nil
	}},
	"control.steer": {fields: []string{"task", "text", "now"}, runs: plan, build: func(q *request, run Run) (built, error) {
		dir, task, err := taskOf(q, run)
		if err != nil {
			return built{}, err
		}
		text, err := message(q.Text)
		if err != nil {
			return built{}, err
		}
		args := []string{"control", "steer", dir, task, "--file", "-"}
		if q.Now {
			args = append(args, "--now")
		}
		return built{args: append(args, actorUI...), input: text}, nil
	}},
	"control.done": {fields: []string{"task", "evidence", "go_on", "take_over", "stop_checks"}, runs: plan, build: func(q *request, run Run) (built, error) {
		dir, task, err := taskOf(q, run)
		if err != nil {
			return built{}, err
		}
		evidence := strings.TrimSpace(spaces.ReplaceAllString(q.Evidence, " "))
		switch {
		case evidence == "":
			return built{}, invalid("evidence must not be empty: a URL, a path or what was decided")
		case utf8.RuneCountInString(evidence) > maxProof:
			return built{}, invalid("evidence is at most %d characters", maxProof)
		case !printable(evidence):
			return built{}, invalid("evidence must not hold control characters")
		}
		return built{args: append([]string{"control", "done", dir, task, "--evidence=" + evidence}, actorUI...)}, nil
	}},
	"group.retry": {fields: []string{"group", "tasks", "retry", "go_on", "take_over", "stop_checks"}, runs: plan, build: func(q *request, run Run) (built, error) {
		if !groupID.MatchString(q.Group) {
			return built{}, invalid("group must be the id of one of the plan's groups")
		}
		if err := taskIDs("tasks", q.Tasks, false); err != nil {
			return built{}, err
		}
		args := []string{"group", "retry", run.Dir, q.Group}
		if len(q.Tasks) > 0 {
			args = append(args, "--tasks", strings.Join(q.Tasks, ","))
		}
		if len(q.Retry) > 0 && !q.GoOn {
			return built{}, invalid("retry goes with go_on: a live run tries its failed tasks again by itself")
		}
		then, err := retries(run.Dir, q.Retry)
		return built{args: args, then: then}, err
	}},
	"group.alone": {fields: []string{"group", "go_on", "take_over", "stop_checks"}, runs: plan, build: func(q *request, run Run) (built, error) {
		if !groupID.MatchString(q.Group) {
			return built{}, invalid("group must be the id of one of the plan's groups")
		}
		return built{args: []string{"group", "set", run.Dir, q.Group, "--review", "task"}}, nil
	}},
	"runs.rm": {fields: []string{"dry_run", "archive", "worktrees", "branches"}, runs: anyRun, timeout: deleteTimeout,
		build: func(q *request, run Run) (built, error) {
			args := []string{"runs", "rm", run.Dir}
			if q.DryRun {
				args = append(args, "--dry-run")
			} else {
				args = append(args, "--yes") // there is no terminal to type the run's id in
			}
			var choices []string
			if q.Archive != nil && !*q.Archive {
				choices = append(choices, "--no-archive")
			}
			if q.Worktrees {
				choices = append(choices, "--worktrees")
			}
			if q.Branches {
				choices = append(choices, "--branches")
			}
			return built{args: append(args, choices...), gate: "rm " + strings.Join(choices, " "), dryRun: q.DryRun}, nil
		}},
	"handoff.note": {fields: []string{"text"}, runs: anyRun, timeout: noteTimeout, build: func(q *request, run Run) (built, error) {
		note := strings.TrimSpace(spaces.ReplaceAllString(q.Text, " "))
		switch {
		case note == "":
			return built{}, invalid("text must not be empty")
		case utf8.RuneCountInString(note) > maxNote:
			return built{}, invalid("a note is at most %d characters", maxNote)
		case strings.HasPrefix(note, "-"):
			return built{}, invalid("a note cannot start with -: forge would read it as an option")
		case !printable(note):
			return built{}, invalid("text must not hold control characters")
		}
		return built{args: append([]string{"handoff", "note", run.Dir, note}, actorUI...)}, nil
	}},
	"profile.use": {fields: []string{"name", "none"}, timeout: noteTimeout, build: func(q *request, _ Run) (built, error) {
		if q.None {
			if q.Name != "" {
				return built{}, invalid("profile.use takes a name or none, not both")
			}
			return built{args: []string{"config", "profile", "use", "--none"}}, nil
		}
		return ofProfile(q, "use")
	}},
	"profile.create": {fields: []string{"name", "body"}, timeout: noteTimeout, build: saveProfile("create")},
	"profile.edit":   {fields: []string{"name", "body"}, timeout: noteTimeout, build: saveProfile("edit")},
	"profile.rm": {fields: []string{"name"}, timeout: noteTimeout, build: func(q *request, _ Run) (built, error) {
		return ofProfile(q, "rm")
	}},
}

// ofProfile is forge config profile VERB NAME.
func ofProfile(q *request, verb string) (built, error) {
	if !profile.MatchString(q.Name) {
		return built{}, invalid("name is not a profile's name")
	}
	return built{args: []string{"config", "profile", verb, q.Name}}, nil
}

// saveProfile is forge config profile create or edit NAME --file -, with the body on stdin.
func saveProfile(verb string) func(q *request, run Run) (built, error) {
	return func(q *request, _ Run) (built, error) {
		b, err := ofProfile(q, verb)
		if err != nil {
			return built{}, err
		}
		var body map[string]json.RawMessage
		if len(q.Body) == 0 || json.Unmarshal(q.Body, &body) != nil || body == nil {
			return built{}, invalid("body must be a JSON object")
		}
		compact, err := json.Marshal(body)
		if err != nil || len(compact) > maxProfile {
			return built{}, invalid("body is longer than %d bytes", maxProfile)
		}
		return built{args: append(b.args, "--file", "-"), input: string(compact)}, nil
	}
}

// Kinds lists the kinds a request can name, for documentation and tests.
func Kinds() []string {
	names := make([]string, 0, len(kinds))
	for name := range kinds {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}

// parse reads a request: a JSON object whose kind is known and whose other fields are that kind's.
func parse(body []byte) (request, kind, error) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(body, &fields); err != nil || fields == nil {
		return request{}, kind{}, invalid("the request must be a JSON object")
	}
	var name string
	if err := json.Unmarshal(fields["kind"], &name); err != nil || name == "" {
		return request{}, kind{}, invalid("kind must be one of %s", strings.Join(Kinds(), ", "))
	}
	spec, ok := kinds[name]
	if !ok {
		return request{}, kind{}, invalid("kind must be one of %s", strings.Join(Kinds(), ", "))
	}
	if spec.timeout == 0 {
		spec.timeout = controlTimeout
	}
	allowed := append([]string{"kind"}, spec.fields...)
	if len(spec.runs) > 0 {
		allowed = append(allowed, "run")
	}
	var extra []string
	for key := range fields {
		if !contains(allowed, key) {
			extra = append(extra, key)
		}
	}
	if len(extra) > 0 {
		sort.Strings(extra)
		return request{}, kind{}, invalid("unknown field %q for %s", extra[0], name)
	}
	var q request
	if err := json.Unmarshal(body, &q); err != nil {
		var typeErr *json.UnmarshalTypeError
		if errors.As(err, &typeErr) {
			return request{}, kind{}, invalid("%s has the wrong type", typeErr.Field)
		}
		return request{}, kind{}, invalid("the request is not valid JSON")
	}
	if q.TakeOver && !q.GoOn {
		return request{}, kind{}, invalid("take_over goes with go_on")
	}
	return q, spec, nil
}

// driver is the name the app drives a run under: forge tells the sessions that go on with a run apart by it.
const driver = "forge-dash"

// goOn are the arguments of the command that goes on with a run that stopped. forge refuses it while another
// session drives the run, unless it takes over; in a live run it changes nothing.
func goOn(dir string, takeOver bool) []string {
	args := []string{"handoff", "resume", dir, "--harness", driver}
	if takeOver {
		args = append(args, "--take-over")
	}
	return args
}

// stopChecks are the arguments of the command that ends the checks of a run, or whatever else of forge's works on it
// while none of its tasks does.
func stopChecks(dir string) []string {
	return append([]string{"control", "stop", dir, "--now"}, actorUI...)
}

// retries are the commands that make each of these tasks ready for another try.
func retries(dir string, tasks []string) ([][]string, error) {
	if err := taskIDs("retry", tasks, true); err != nil {
		return nil, err
	}
	var steps [][]string
	for _, name := range tasks {
		plan, task, _ := taskIn(dir, name)
		steps = append(steps, append([]string{"control", "retry", plan, task}, waited...))
	}
	return steps, nil
}

// taskIDs checks a list of tasks; parts is whether it may name the parts of a task that was split.
func taskIDs(name string, tasks []string, parts bool) error {
	if len(tasks) > maxRetried {
		return invalid("%s is a list of at most %d tasks", name, maxRetried)
	}
	for i, task := range tasks {
		if _, _, ok := taskIn("", task); !ok || contains(tasks[:i], task) || (!parts && strings.Contains(task, "/")) {
			return invalid("%s must hold task ids, each once", name)
		}
	}
	return nil
}

const maxDeep = 8 // levels of tasks that were split; forge stops at 6 (LIMIT_RANGE in scripts/forge_decompose.py)

// taskIn is where forge has a task: the folder of its plan, and its id there. The parts of a task that was split are a
// plan of their own, in that task's folder; the page names one by its path in the run, as forge does: cart/cart-code.
func taskIn(dir, name string) (plan, task string, ok bool) {
	for i, id := range strings.Split(name, "/") {
		if !taskID.MatchString(id) || i > maxDeep {
			return "", "", false
		}
		if i > 0 {
			dir = filepath.Join(dir, "tasks", task, "sub")
		}
		task = id
	}
	return dir, task, true
}

func plain(action string) func(*request, Run) (built, error) {
	return func(_ *request, run Run) (built, error) {
		return built{args: append([]string{"control", action, run.Dir}, actorUI...)}, nil
	}
}

// perTier builds `control models` and `control agents`: a tier and a value for one role or both.
func perTier(action string) func(*request, Run) (built, error) {
	return func(q *request, run Run) (built, error) {
		tier, err := field("tier", q.Tier)
		if err != nil {
			return built{}, err
		}
		if q.Dwarf == nil && q.QA == nil {
			return built{}, invalid("%s needs dwarf, qa or both", action)
		}
		args := []string{"control", action, run.Dir, tier}
		for _, role := range []struct {
			name  string
			value *string
		}{{"dwarf", q.Dwarf}, {"qa", q.QA}} {
			if role.value == nil {
				continue
			}
			value, err := field(role.name, *role.value)
			if err != nil {
				return built{}, err
			}
			args = append(args, "--"+role.name, value)
		}
		return built{args: append(args, actorUI...)}, nil
	}
}

// taskOf is where forge has the task of a request (taskIn).
func taskOf(q *request, run Run) (dir, task string, err error) {
	if q.Task == "" {
		return "", "", invalid("task is required for %s", q.Kind)
	}
	dir, task, ok := taskIn(run.Dir, q.Task)
	if !ok {
		return "", "", invalid("task is not a task's id")
	}
	return dir, task, nil
}

// field is an argv value as forge-ui accepts one (control.py _text): not empty, at most 256
// characters, no control character, and not starting with - (the CLI would read it as an option).
func field(name, value string) (string, error) {
	switch {
	case value == "":
		return "", invalid("%s must not be empty", name)
	case utf8.RuneCountInString(value) > maxField || strings.HasPrefix(value, "-") || !printable(value):
		return "", invalid("%s is not an acceptable value", name)
	}
	return value, nil
}

// message is an answer or a steer message (control.py _task_text): trimmed, 1 to 8,000 characters,
// no NUL.
func message(text string) (string, error) {
	text = strings.TrimSpace(text)
	switch {
	case strings.ContainsRune(text, 0):
		return "", invalid("text must not contain a NUL")
	case text == "" || utf8.RuneCountInString(text) > maxMessage:
		return "", invalid("text must be 1 to %d characters", maxMessage)
	}
	return text, nil
}

// reasonOf is why a decision was made, on one line as forge records it.
func reasonOf(text string) (string, error) {
	reason := strings.TrimSpace(spaces.ReplaceAllString(text, " "))
	switch {
	case reason == "":
		return "", invalid("reason must not be empty: forge records it with the task")
	case utf8.RuneCountInString(reason) > maxReason:
		return "", invalid("reason is at most %d characters", maxReason)
	case !printable(reason):
		return "", invalid("reason must not hold control characters")
	}
	return reason, nil
}

// addedFiles is the value of --decide files+=: paths inside the repository, joined by commas, as forge takes them.
// forge refuses one that another task declares.
func addedFiles(paths []string) (string, error) {
	if len(paths) > maxAdded {
		return "", invalid("files is a list of at most %d paths", maxAdded)
	}
	for i, path := range paths {
		if path == "" || len(path) > maxPath || strings.ContainsAny(path, ", ") || !printable(path) || path[0] == '/' || path[0] == '-' ||
			contains(strings.Split(path, "/"), "..") || contains(paths[:i], path) {
			return "", invalid("files must hold paths inside the repository, each once, with no space or comma")
		}
	}
	return strings.Join(paths, ","), nil
}

// printable: no control character (C0 and DEL), as control.py's _no_control_chars. A lone surrogate
// cannot reach Go: JSON decoding turns it into U+FFFD.
func printable(value string) bool {
	for _, r := range value {
		if r < 32 || r == 127 {
			return false
		}
	}
	return true
}
