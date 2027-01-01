package command

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// The library and housekeeping commands (slice 7: #340 and #342 to #346): what forge-ui's Projects,
// Skills, Agents, Worktrees, Disk and configuration screens change, each a forge command shown first.
// They check a request as forge-ui's write routes do (ui/forge_ui/control.py and skillsctl.py), and a
// project is named by forge-ui's 8-hex project id: the app finds its folders through forge's own data
// (Library), never from a path the page sends.
//
//	findings.fix      project, fps, commit?, reason?     forge findings fix ROOT FP… [--commit SHA] [--reason T]
//	findings.dismiss  project, fps, reason               forge findings dismiss ROOT FP… --reason T
//	findings.reopen   project, fps                       forge findings reopen ROOT FP…
//	findings.to-file  project, fps, title?               forge findings to-file ROOT FP… [--title T]
//	                                                     (each: --actor ui --json)
//	findings.file     project, fps, title?, dry_run?     forge issues ROOT --all-runs --include-plausible --only FP,…
//	                                                     --max-issues N [--title T] [--apply] --json
//	triage.start      project, spec, max_findings?       forge findings triage ROOT --spec S [--max-findings N] --detach
//	triage.apply      project, triage, proposal, hash    forge findings apply ROOT N PID --approve HASH --prepare
//	triage.reject     project, triage, proposal, reason? forge findings reject ROOT N PID [--reason T]
//	memory.add        project, checkout?, category,      forge memory add CHECKOUT --category C --text T [--path P]…
//	                  text, paths?
//	memory.edit       project, checkout?, key, text      forge memory edit CHECKOUT KEY --text T
//	memory.forget     project, checkout?, keys, dry_run? forge memory forget CHECKOUT KEY… [--dry-run]
//	                                                     (one step per checkout of the project, or the one named)
//	skills.install    name, harnesses?, force?, dry_run? forge skills install NAME [--harness H]… --dry-run|--yes [--force]
//	skills.update     names?, force?                     forge skills update [NAME]… [--force]
//	skills.remove     name, harnesses?, force?           forge skills remove NAME [--harness H]… --yes [--force]
//	skills.install    extension, root?, expect?, force?  forge skills install --extension ID --from FOLDER… [--in-repo ROOT]
//	                                                     [--expect DIGEST] --yes [--force]
//	skills.update     extension, root?, expect?          forge skills update --extension ID --from FOLDER… [--in-repo ROOT]
//	                                                     [--expect DIGEST]
//	skills.remove     extension, root?, force?           forge skills remove --extension ID [--in-repo ROOT] --yes [--force]
//	                                                     (the skills that an extension brings: the app finds its folders by its key)
//	skills.scan       (nothing)                          forge skills scan
//	                                                     (each: --json --as-saved)
//	agents.create     project?, name, level, mode?,      forge agents create NAME --level L [--description=T] [--skill=S]…
//	agents.edit       fallback?, roles?, description?,     --mode M --fallback F [--role R]… --instructions-file - --json
//	                  skills?, instructions?             (edit: forge agents create NAME --force, which replaces the agent
//	                                                     with exactly these fields, as forge-ui saves one; the
//	                                                     instructions on stdin)
//	agents.remove     project?, name, level              forge agents remove NAME --level L --json
//	agents.check      project?, names?                   forge agents check [NAME]… --json
//	                                                     (each: --repo ROOT with a project, else --no-project)
//	worktrees.rm      paths, branches?, dry_run?         forge worktrees rm PATH… [--branches] [--dry-run] --json --actor ui
//	disk.compact      project? or all, dry_run?          forge runs compact --repo ROOT|--all --logs [--dry-run] --json
//	config.set        key, value, project?               forge config set KEY VALUE [--repo ROOT] --json
//	config.unset      key, project?                      forge config unset KEY [--repo ROOT] --json
//	screens.on        project, start?                    forge screens on --repo ROOT [--start COMMAND] --json
//	screens.auto      project                            forge screens auto --repo ROOT --json
//	screens.off       project                            forge screens off --repo ROOT --json
//	screens.try       project, start?                    forge screens try --repo ROOT [--start COMMAND] --out DIR --json
//	                                                     (DIR: the app's own folder for the pictures of this project,
//	                                                     emptied as it starts; Options.Looks)
//	app.icon          remove?                            forge dash icon [--remove]
//
// A removal (memory.forget, worktrees.rm, disk.compact), an install (skills.install) and what others will
// read on GitHub (findings.file) run only after their dry run, with the same choices, ended well. Never --force on a worktree; a skill's --force (to
// replace a folder installed by hand) is the user's choice in the dialog.

// Library finds the folders the library commands act on, in forge's own data (internal/app reads them
// from forge-ui's answers).
type Library interface {
	// Project is the project with this id. An error says why there is none (ErrNoProject).
	Project(ctx context.Context, id string) (Project, error)
	// Worktrees are the rows of forge-ui's Worktrees screen.
	Worktrees(ctx context.Context) ([]Worktree, error)
}

// Project is a project as forge-ui lists it.
type Project struct {
	ID        string
	Root      string   // its root folder
	RootGone  bool     // the root folder is not on disk any more
	Checkouts []string // the checkouts its runs started in that are on disk, the root first
}

// Worktree is a row of the Worktrees screen.
type Worktree struct {
	Path     string
	Status   string // in_use, dirty, locked, needed, failed, finished, missing, foreign, unknown, removed
	Leftover bool   // an unknown folder git has already dropped
}

// ErrNoProject: forge-ui does not list the project the request names.
var ErrNoProject = errors.New("forge does not list this project")

// The limits forge-ui puts on these values (control.py, skillsctl.py).
const (
	maxFPs          = 200   // MAX_FINDING_FPS
	maxFiled        = 25    // MAX_FPS: issues filed at once
	maxFindingTitle = 200   // MAX_DRAFT_TITLE
	maxMemoryText   = 300   // MAX_MEMORY_TEXT
	maxMemoryPaths  = 20    // MAX_MEMORY_PATHS
	maxMemoryPath   = 300   // MAX_MEMORY_PATH
	maxNames        = 64    // MAX_NAMES, MAX_SKILLS
	maxDescription  = 300   // MAX_DESCRIPTION
	maxInstructions = 32000 // MAX_INSTRUCTIONS
	maxConfigValue  = 4096  // MAX_CONFIG_VALUE
	maxDecideValue  = 256   // MAX_DECIDE_VALUE
	maxTriageSpec   = 120
	maxTriageCount  = 2000 // _MAX_TRIAGE_FINDINGS
	maxPaths        = 200  // worktrees in one removal
	maxStart        = 1000 // the command that starts a project's server
	maxKeys         = 64   // learnings forgotten at once
)

const (
	libraryTimeout = 2 * time.Minute
	installTimeout = 5 * time.Minute  // skillsctl INSTALL_TIMEOUT_S: downloads, file by file
	scanTimeout    = 3 * time.Minute  // skillsctl SCAN_TIMEOUT_S: hashing every skills folder
	filingTimeout  = 5 * time.Minute  // control.py ISSUES_FILE_TIMEOUT_S: one issue after the other
	compactTimeout = 30 * time.Minute // compacting every run of every repository
	lookTimeout    = 5 * time.Minute  // a server has 90 seconds to answer (forge_look.py), and then come the pages
)

var (
	projectID   = regexp.MustCompile(`^[0-9a-f]{8}$`)
	fingerprint = regexp.MustCompile(`^[0-9a-f]{12}$`)
	commitSHA   = regexp.MustCompile(`^[0-9a-f]{7,64}$`)
	triageSpec  = regexp.MustCompile(`^[A-Za-z0-9._:/@+-]+$`)
	triageN     = regexp.MustCompile(`^[0-9]{1,9}$`)
	proposalID  = regexp.MustCompile(`^p[0-9]{1,4}$`)
	proposalSum = regexp.MustCompile(`^[0-9a-f]{8,64}$`)
	memoryKey   = regexp.MustCompile(`^[^:\s-][^:]*:.+$`)
	skillDigest = regexp.MustCompile(`^[0-9a-f]{16}$`)
	marketName  = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}$`)
	agentName   = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`)
	configKey   = regexp.MustCompile(`^[a-z][a-z0-9_.-]{0,95}$`)
	decideKey   = regexp.MustCompile(`^decide\.gate\.[A-Za-z0-9_-]+?(\.(provider|model))?$`)
)

var harnessNames = []string{"claude", "openclaude", "codex", "opencode", "antigravity", "grok", "pi", "kimi", "copilot", "qwen", "vibe"}

// libraryKinds are the fields each library kind takes besides kind.
var libraryKinds = map[string][]string{
	"findings.fix":     {"project", "fps", "commit", "reason"},
	"findings.dismiss": {"project", "fps", "reason"},
	"findings.reopen":  {"project", "fps"},
	"findings.to-file": {"project", "fps", "title"},
	"findings.file":    {"project", "fps", "title", "dry_run"},
	"triage.start":     {"project", "spec", "max_findings"},
	"triage.apply":     {"project", "triage", "proposal", "hash"},
	"triage.reject":    {"project", "triage", "proposal", "reason"},
	"memory.add":       {"project", "checkout", "category", "text", "paths"},
	"memory.edit":      {"project", "checkout", "key", "text"},
	"memory.forget":    {"project", "checkout", "keys", "dry_run"},
	"skills.install":   {"name", "harnesses", "force", "dry_run", "extension", "root", "expect"},
	"skills.update":    {"names", "force", "extension", "root", "expect"},
	"skills.remove":    {"name", "harnesses", "force", "extension", "root"},
	"skills.scan":      {},
	"agents.create":    {"project", "name", "level", "description", "skills", "mode", "fallback", "roles", "instructions"},
	"agents.edit":      {"project", "name", "level", "description", "skills", "mode", "fallback", "roles", "instructions"},
	"agents.remove":    {"project", "name", "level"},
	"agents.check":     {"project", "names"},
	"worktrees.rm":     {"paths", "branches", "dry_run"},
	"disk.compact":     {"project", "all", "dry_run"},
	"config.set":       {"project", "key", "value"},
	"config.unset":     {"project", "key"},
	"screens.on":       {"project", "start"},
	"screens.auto":     {"project"},
	"screens.off":      {"project"},
	"screens.try":      {"project", "start"},
	"app.icon":         {"remove"},
}

// LibraryKinds lists the library kinds, for documentation and tests.
func LibraryKinds() []string { return sortedKeys(libraryKinds) }

type libraryRequest struct {
	Kind         string   `json:"kind"`
	Project      string   `json:"project"`
	Checkout     *string  `json:"checkout"`
	FPs          []string `json:"fps"`
	Commit       *string  `json:"commit"`
	Reason       *string  `json:"reason"`
	Title        *string  `json:"title"`
	Spec         string   `json:"spec"`
	MaxFindings  *int     `json:"max_findings"`
	Triage       string   `json:"triage"`
	Proposal     string   `json:"proposal"`
	Hash         string   `json:"hash"`
	Category     string   `json:"category"`
	Text         string   `json:"text"`
	Paths        []string `json:"paths"`
	Key          string   `json:"key"`
	Keys         []string `json:"keys"`
	DryRun       bool     `json:"dry_run"`
	Name         string   `json:"name"`
	Names        []string `json:"names"`
	Harnesses    []string `json:"harnesses"`
	Force        bool     `json:"force"`
	Level        string   `json:"level"`
	Description  string   `json:"description"`
	Skills       []string `json:"skills"`
	Mode         string   `json:"mode"`
	Fallback     string   `json:"fallback"`
	Roles        []string `json:"roles"`
	Instructions string   `json:"instructions"`
	Branches     bool     `json:"branches"`
	All          bool     `json:"all"`
	Value        *string  `json:"value"`
	Start        *string  `json:"start"`
	Remove       bool     `json:"remove"`
	// The skills that an extension brings: its key, the project it was found in, and the digest of the skills that were shown.
	Extension string `json:"extension"`
	Root      string `json:"root"`
	Expect    string `json:"expect"`
}

// libraryKind is the kind of a library request, if the body is one.
func libraryKind(body []byte) (string, bool) {
	var head struct {
		Kind string `json:"kind"`
	}
	if json.Unmarshal(body, &head) != nil {
		return "", false
	}
	_, ok := libraryKinds[head.Kind]
	return head.Kind, ok
}

// libraryPlan is what a library request builds: one forge command, or one per checkout.
type libraryPlan struct {
	steps   [][]string // forge's arguments, a step each
	input   string
	lock    string // one command of a lock at a time, as forge-ui's locks
	gate    string // the choices a removal and its dry run share
	fills   string // a folder of the app's own that the command fills anew
	dryRun  bool
	timeout time.Duration
	// extension is the id of the extension whose skills it is about.
	extension string
}

func (r *Runner) prepareLibrary(ctx context.Context, kind string, body []byte) (State, error) {
	if r.opts.Unavailable != "" {
		return State{}, &Unavailable{Detail: r.opts.Unavailable}
	}
	q, err := parseLibrary(kind, body)
	if err != nil {
		return State{}, err
	}
	p, err := r.planLibrary(ctx, &q)
	if err != nil {
		return State{}, err
	}
	timeout := p.timeout
	if timeout == 0 {
		timeout = libraryTimeout
	}
	if r.opts.Timeouts > 0 {
		timeout = r.opts.Timeouts
	}
	c := &command{kind: kind, timeout: timeout, lock: p.lock, fills: p.fills, state: Prepared, dryRun: p.dryRun, input: p.input,
		extension: p.extension}
	if p.gate != "" {
		c.gate = "library\x00" + kind + "\x00" + p.gate
	}
	r.carry(c, p.steps, eachReads)
	return r.keep(c)
}

// parseLibrary reads a library request: a JSON object with the kind's own fields only.
func parseLibrary(kind string, body []byte) (libraryRequest, error) {
	fields := libraryKinds[kind]
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(body, &raw); err != nil || raw == nil {
		return libraryRequest{}, invalid("the request must be a JSON object")
	}
	var extra []string
	for name := range raw {
		if name != "kind" && !contains(fields, name) {
			extra = append(extra, name)
		}
	}
	if len(extra) > 0 {
		sort.Strings(extra)
		return libraryRequest{}, invalid("unknown field %q for %s", extra[0], kind)
	}
	var q libraryRequest
	if err := json.NewDecoder(bytes.NewReader(body)).Decode(&q); err != nil {
		var typeErr *json.UnmarshalTypeError
		if errors.As(err, &typeErr) {
			return libraryRequest{}, invalid("%s has the wrong type", typeErr.Field)
		}
		return libraryRequest{}, invalid("the request is not valid JSON")
	}
	return q, nil
}

func (r *Runner) planLibrary(ctx context.Context, q *libraryRequest) (libraryPlan, error) {
	switch area, _, _ := strings.Cut(q.Kind, "."); area {
	case "findings", "triage":
		return r.planFindings(ctx, q)
	case "memory":
		return r.planMemory(ctx, q)
	case "skills":
		if q.Extension != "" {
			return r.planBroughtSkills(q)
		}
		if q.Root != "" || q.Expect != "" {
			return libraryPlan{}, invalid("root and expect are for the skills of an extension")
		}
		return planSkills(q)
	case "agents":
		return r.planAgents(ctx, q)
	case "worktrees":
		return r.planWorktrees(ctx, q)
	case "disk":
		return r.planCompact(ctx, q)
	case "config":
		return r.planConfig(ctx, q)
	case "screens":
		return r.planScreens(ctx, q)
	case "app":
		args := []string{"dash", "icon"}
		if q.Remove {
			args = append(args, "--remove")
		}
		return libraryPlan{steps: [][]string{args}, lock: "icon"}, nil
	}
	return libraryPlan{}, invalid("unknown kind %q", q.Kind)
}

// project is the project a request names, through forge's data.
func (r *Runner) project(ctx context.Context, id string) (Project, error) {
	switch {
	case id == "":
		return Project{}, invalid("project is required")
	case !projectID.MatchString(id):
		return Project{}, invalid("project is not a project's id")
	case r.opts.Library == nil:
		return Project{}, ErrNoData
	}
	return r.opts.Library.Project(ctx, id)
}

// repoOfProject is the folder forge's commands take for a project: its root while it is on disk, else
// the first of its checkouts that is (control.py _triage_repo).
func repoOfProject(p Project) (string, error) {
	if p.Root != "" && !p.RootGone {
		return p.Root, nil
	}
	if len(p.Checkouts) > 0 {
		return p.Checkouts[0], nil
	}
	return "", invalid("no folder of this project is on this machine any more")
}

func (r *Runner) planFindings(ctx context.Context, q *libraryRequest) (libraryPlan, error) {
	p, err := r.project(ctx, q.Project)
	if err != nil {
		return libraryPlan{}, err
	}
	root, err := repoOfProject(p)
	if err != nil {
		return libraryPlan{}, err
	}
	plan := libraryPlan{lock: "findings\x00" + p.ID}
	tail := []string{"--actor", "ui", "--json"}
	switch q.Kind {
	case "findings.file":
		return planFiling(plan, p, root, q)
	case "findings.fix", "findings.dismiss", "findings.reopen", "findings.to-file":
		fps, err := fingerprints(q.FPs)
		if err != nil {
			return libraryPlan{}, err
		}
		args := append([]string{"findings", strings.TrimPrefix(q.Kind, "findings."), root}, fps...)
		switch q.Kind {
		case "findings.fix":
			if q.Commit == nil && q.Reason == nil {
				return libraryPlan{}, invalid("fix needs a commit or a reason")
			}
			if q.Commit != nil {
				if !commitSHA.MatchString(*q.Commit) {
					return libraryPlan{}, invalid("commit must be 7 to 64 lowercase hex characters")
				}
				args = append(args, "--commit", *q.Commit)
			}
			if q.Reason != nil {
				reason, err := reasonOf(*q.Reason)
				if err != nil {
					return libraryPlan{}, err
				}
				args = option(args, "reason", reason)
			}
		case "findings.dismiss":
			if q.Reason == nil {
				return libraryPlan{}, invalid("reason is required: forge keeps why a finding needs no work")
			}
			reason, err := reasonOf(*q.Reason)
			if err != nil {
				return libraryPlan{}, err
			}
			args = option(args, "reason", reason)
		case "findings.to-file":
			if q.Title != nil {
				title, err := issueTitle(*q.Title)
				if err != nil {
					return libraryPlan{}, err
				}
				args = option(args, "title", title)
			}
		}
		plan.steps = [][]string{append(args, tail...)}
	case "triage.start":
		if utf8.RuneCountInString(q.Spec) > maxTriageSpec || !triageSpec.MatchString(q.Spec) {
			return libraryPlan{}, invalid("spec must be 1 to %d characters of letters, digits and . _ : / @ + -", maxTriageSpec)
		}
		args := option([]string{"findings", "triage", root}, "spec", q.Spec)
		if q.MaxFindings != nil {
			if *q.MaxFindings < 1 || *q.MaxFindings > maxTriageCount {
				return libraryPlan{}, invalid("max_findings must be 1 to %d", maxTriageCount)
			}
			args = append(args, "--max-findings", strconv.Itoa(*q.MaxFindings))
		}
		plan.steps = [][]string{append(append(args, "--detach"), tail...)}
		plan.lock = "triage\x00" + p.ID
	case "triage.apply", "triage.reject":
		if !triageN.MatchString(q.Triage) {
			return libraryPlan{}, invalid("triage is not a triage's number")
		}
		if !proposalID.MatchString(q.Proposal) {
			return libraryPlan{}, invalid("proposal is not a proposal's id (p1, p2, …)")
		}
		if q.Kind == "triage.apply" {
			if !proposalSum.MatchString(q.Hash) {
				return libraryPlan{}, invalid("hash is not a proposal's hash")
			}
			// --prepare: an approved plan comes out waiting to be started, as one of New run does, and
			// Plans.Ended says which one it is. It means nothing for the other kinds of proposal.
			plan.steps = [][]string{append([]string{"findings", "apply", root, q.Triage, q.Proposal, "--approve", q.Hash, "--prepare"}, tail...)}
			break
		}
		args := []string{"findings", "reject", root, q.Triage, q.Proposal}
		if q.Reason != nil && strings.TrimSpace(*q.Reason) != "" {
			reason, err := reasonOf(*q.Reason)
			if err != nil {
				return libraryPlan{}, err
			}
			if utf8.RuneCountInString(reason) > 500 {
				return libraryPlan{}, invalid("reason is at most 500 characters")
			}
			args = option(args, "reason", reason)
		}
		plan.steps = [][]string{append(args, tail...)}
	}
	return plan, nil
}

// planFiling is an issue on GitHub for each of some findings, or with a title one for all of them. Its dry run is the
// same command without --apply: it says what each issue would be, and changes nothing.
func planFiling(plan libraryPlan, p Project, root string, q *libraryRequest) (libraryPlan, error) {
	fps, err := fingerprints(q.FPs)
	if err != nil {
		return libraryPlan{}, err
	}
	if len(fps) > maxFiled {
		return libraryPlan{}, invalid("fps must be at most %d findings: that many are filed at once", maxFiled)
	}
	args := []string{"issues", root, "--all-runs", "--include-plausible", "--only", strings.Join(fps, ","), "--max-issues", strconv.Itoa(len(fps))}
	title := ""
	if q.Title != nil {
		if title, err = issueTitle(*q.Title); err != nil {
			return libraryPlan{}, err
		}
		args = option(args, "title", title)
	}
	if !q.DryRun {
		args = append(args, "--apply")
	}
	sort.Strings(fps)
	plan.steps = [][]string{append(args, "--json")}
	plan.gate = strings.Join(append([]string{p.ID, title}, fps...), "\x00")
	plan.dryRun = q.DryRun
	plan.timeout = filingTimeout
	return plan, nil
}

// issueTitle is the title of an issue: one line of 1 to 200 characters.
func issueTitle(text string) (string, error) {
	title := strings.TrimSpace(text)
	if title == "" || utf8.RuneCountInString(title) > maxFindingTitle || !printable(title) {
		return "", invalid("title must be one line of 1 to %d characters", maxFindingTitle)
	}
	return title, nil
}

// planScreens is how a project's reviews see its pages: whether forge opens them, the command that starts the project's
// server for it, and a look at them now. The page names the command that it showed: the user confirms what runs.
func (r *Runner) planScreens(ctx context.Context, q *libraryRequest) (libraryPlan, error) {
	p, err := r.project(ctx, q.Project)
	if err != nil {
		return libraryPlan{}, err
	}
	root, err := repoOfProject(p)
	if err != nil {
		return libraryPlan{}, err
	}
	verb := strings.TrimPrefix(q.Kind, "screens.")
	args := []string{"screens", verb, "--repo", root}
	if q.Start != nil {
		start := strings.TrimSpace(*q.Start)
		switch {
		case start == "":
			return libraryPlan{}, invalid("start is empty: leave it out for the command that forge finds by itself")
		case utf8.RuneCountInString(start) > maxStart:
			return libraryPlan{}, invalid("start is at most %d characters", maxStart)
		case strings.ContainsFunc(start, unicode.IsControl):
			return libraryPlan{}, invalid("start is a command in one line")
		}
		args = option(args, "start", start)
	}
	plan := libraryPlan{lock: "screens\x00" + q.Project}
	if verb == "try" {
		if r.opts.Looks == "" {
			return libraryPlan{}, &Unavailable{Detail: "the app has no folder of its own for the pictures"}
		}
		plan = libraryPlan{lock: "looks\x00" + q.Project, fills: filepath.Join(r.opts.Looks, q.Project), timeout: lookTimeout}
		args = append(args, "--out", plan.fills)
	}
	plan.steps = [][]string{append(args, "--json")}
	return plan, nil
}

// option is `--name value`, or `--name=value` for a value that starts with "-", so that the CLI does
// not read it as an option (control.py _append_option).
func option(args []string, name, value string) []string {
	if strings.HasPrefix(value, "-") {
		return append(args, "--"+name+"="+value)
	}
	return append(args, "--"+name, value)
}

func fingerprints(values []string) ([]string, error) {
	if len(values) == 0 || len(values) > maxFPs {
		return nil, invalid("fps must be 1 to %d findings' fingerprints", maxFPs)
	}
	var out []string
	for _, fp := range values {
		if !fingerprint.MatchString(fp) {
			return nil, invalid("fps holds a value that is not a 12-hex fingerprint")
		}
		if !contains(out, fp) {
			out = append(out, fp)
		}
	}
	return out, nil
}

// checkouts are the checkouts a memory command runs in: the one named, or each of the project's.
func checkoutsOf(p Project, named *string) ([]string, error) {
	if named != nil {
		if !contains(p.Checkouts, *named) {
			return nil, invalid("checkout is not a checkout of this project on this machine")
		}
		return []string{*named}, nil
	}
	if len(p.Checkouts) == 0 {
		return nil, invalid("no checkout of this project is on this machine any more")
	}
	return p.Checkouts, nil
}

func (r *Runner) planMemory(ctx context.Context, q *libraryRequest) (libraryPlan, error) {
	p, err := r.project(ctx, q.Project)
	if err != nil {
		return libraryPlan{}, err
	}
	checkouts, err := checkoutsOf(p, q.Checkout)
	if err != nil {
		return libraryPlan{}, err
	}
	plan := libraryPlan{lock: "memory\x00" + p.ID}
	var each func(string) []string
	switch q.Kind {
	case "memory.add":
		if !contains([]string{"verify", "trap", "finding"}, q.Category) {
			return libraryPlan{}, invalid("category must be verify, trap or finding")
		}
		text, err := memoryText(q.Text)
		if err != nil {
			return libraryPlan{}, err
		}
		paths, err := memoryPaths(q.Paths)
		if err != nil {
			return libraryPlan{}, err
		}
		each = func(checkout string) []string {
			args := []string{"memory", "add", checkout, "--category", q.Category, "--text", text}
			for _, path := range paths {
				args = append(args, "--path", path)
			}
			return append(args, "--actor", "ui", "--json")
		}
	case "memory.edit":
		if utf8.RuneCountInString(q.Key) > maxField || !printable(q.Key) || !memoryKey.MatchString(q.Key) {
			return libraryPlan{}, invalid("key must be category:key")
		}
		text, err := memoryText(q.Text)
		if err != nil {
			return libraryPlan{}, err
		}
		each = func(checkout string) []string {
			return []string{"memory", "edit", checkout, q.Key, "--text", text, "--actor", "ui", "--json"}
		}
	case "memory.forget":
		if len(q.Keys) == 0 || len(q.Keys) > maxKeys {
			return libraryPlan{}, invalid("keys must be 1 to %d learnings' keys", maxKeys)
		}
		var keys []string
		for _, key := range q.Keys {
			if utf8.RuneCountInString(key) > maxField || !printable(key) || !memoryKey.MatchString(key) {
				return libraryPlan{}, invalid("keys holds a value that is not category:key")
			}
			if !contains(keys, key) {
				keys = append(keys, key)
			}
		}
		sorted := append([]string{}, keys...)
		sort.Strings(sorted)
		plan.gate = strings.Join(append(append([]string{p.ID}, checkouts...), sorted...), "\x00")
		plan.dryRun = q.DryRun
		each = func(checkout string) []string {
			args := append([]string{"memory", "forget", checkout}, keys...)
			if q.DryRun {
				args = append(args, "--dry-run")
			}
			return append(args, "--json", "--actor", "ui")
		}
	}
	for _, checkout := range checkouts {
		plan.steps = append(plan.steps, each(checkout))
	}
	return plan, nil
}

// memoryText is one argv element: 1 to 300 characters, one line, no control character.
func memoryText(text string) (string, error) {
	if strings.TrimSpace(text) == "" || utf8.RuneCountInString(text) > maxMemoryText || !printable(text) {
		return "", invalid("text must be one line of 1 to %d characters", maxMemoryText)
	}
	return text, nil
}

// memoryPaths are the relative paths a learning is about, at most 20.
func memoryPaths(values []string) ([]string, error) {
	if len(values) > maxMemoryPaths {
		return nil, invalid("paths must be at most %d relative paths", maxMemoryPaths)
	}
	var out []string
	for _, path := range values {
		parts := strings.FieldsFunc(path, func(r rune) bool { return r == '/' || r == '\\' })
		bad := path == "" || utf8.RuneCountInString(path) > maxMemoryPath || !printable(path) ||
			filepath.IsAbs(path) || strings.HasPrefix(path, "/") || strings.HasPrefix(path, "\\") ||
			strings.HasPrefix(path, "-") || strings.ContainsAny(path, ",[]") || contains(parts, "..")
		if bad {
			return nil, invalid("paths holds a value that is not a relative path in the repository")
		}
		if !contains(out, path) {
			out = append(out, path)
		}
	}
	return out, nil
}

func planSkills(q *libraryRequest) (libraryPlan, error) {
	plan := libraryPlan{lock: "skills", timeout: installTimeout}
	tail := []string{"--json", "--as-saved"}
	switch q.Kind {
	case "skills.install", "skills.remove":
		if !marketName.MatchString(q.Name) {
			return libraryPlan{}, invalid("name is not a marketplace skill's name")
		}
		harnesses, err := harnessesOf(q.Harnesses)
		if err != nil {
			return libraryPlan{}, err
		}
		args := []string{"skills", strings.TrimPrefix(q.Kind, "skills."), q.Name}
		for _, h := range harnesses {
			args = append(args, "--harness", h)
		}
		if q.Kind == "skills.install" {
			// The dry run shows what the install would write; the install, with the same choices, follows it.
			sorted := append([]string{}, harnesses...)
			sort.Strings(sorted)
			plan.gate = strings.Join(append([]string{q.Name, strconv.FormatBool(q.Force)}, sorted...), "\x00")
			plan.dryRun = q.DryRun
			if q.DryRun {
				args = append(args, "--dry-run")
				plan.lock = "" // a dry run writes nothing
			} else {
				args = append(args, "--yes")
			}
		} else {
			args = append(args, "--yes")
			plan.timeout = libraryTimeout
		}
		if q.Force {
			args = append(args, "--force")
		}
		plan.steps = [][]string{append(args, tail...)}
	case "skills.update":
		if len(q.Names) > maxNames {
			return libraryPlan{}, invalid("names must be at most %d skills", maxNames)
		}
		args := []string{"skills", "update"}
		for _, name := range q.Names {
			if !marketName.MatchString(name) {
				return libraryPlan{}, invalid("names holds a value that is not a marketplace skill's name")
			}
			if !contains(args[2:], name) {
				args = append(args, name)
			}
		}
		if q.Force {
			args = append(args, "--force")
		}
		plan.steps = [][]string{append(args, tail...)}
	case "skills.scan":
		plan.steps = [][]string{append([]string{"skills", "scan"}, tail...)}
		plan.timeout = scanTimeout
	}
	return plan, nil
}

// planBroughtSkills is a command for the skills that an extension brings. The page names the extension; which it is and where
// its skills are is for the extensions to say. No dry run comes before an install: what the page showed is what expect stands for.
func (r *Runner) planBroughtSkills(q *libraryRequest) (libraryPlan, error) {
	switch {
	case q.Name != "" || len(q.Names) > 0 || len(q.Harnesses) > 0 || q.DryRun:
		return libraryPlan{}, invalid("the skills of an extension go together: leave name, names, harnesses and dry_run out")
	case q.Expect != "" && !skillDigest.MatchString(q.Expect):
		return libraryPlan{}, invalid("expect is not a digest")
	case r.opts.Extensions == nil:
		return libraryPlan{}, &Unavailable{Detail: "this app has no extensions"}
	}
	verb := strings.TrimPrefix(q.Kind, "skills.")
	brought, err := r.opts.Extensions.Skills(q.Extension, q.Root)
	// What is taken out are the copies, which are there also when the skill they were made from can be read no more.
	if err != nil && (verb != "remove" || brought.ID == "") {
		return libraryPlan{}, err
	}
	args := []string{"skills", verb, "--extension", brought.ID}
	if verb != "remove" {
		if !brought.On {
			return libraryPlan{}, invalid("%s is not on: its skill is for tools that are there only while it is", brought.ID)
		}
		if len(brought.Folders) == 0 {
			return libraryPlan{}, invalid("%s brings no skill", brought.ID)
		}
		for _, folder := range brought.Folders {
			args = append(args, "--from", folder)
		}
	}
	if brought.Repo != "" {
		args = append(args, "--in-repo", brought.Repo)
	}
	if verb != "remove" && q.Expect != "" {
		args = append(args, "--expect", q.Expect)
	}
	if verb != "update" {
		args = append(args, "--yes")
		if q.Force {
			args = append(args, "--force")
		}
	}
	return libraryPlan{steps: [][]string{append(args, "--json", "--as-saved")}, lock: "skills", extension: brought.ID}, nil
}

func harnessesOf(values []string) ([]string, error) {
	if len(values) > len(harnessNames) {
		return nil, invalid("harnesses names each harness once")
	}
	var out []string
	for _, h := range values {
		if !contains(harnessNames, h) {
			return nil, invalid("harnesses holds %q, which is not one of %s", h, strings.Join(harnessNames, ", "))
		}
		if !contains(out, h) {
			out = append(out, h)
		}
	}
	return out, nil
}

// where is how an agents command names the repository whose agents count: --repo ROOT for a project,
// else --no-project (only the user's own agents).
func (r *Runner) where(ctx context.Context, id string) ([]string, error) {
	if id == "" {
		return []string{"--no-project"}, nil
	}
	p, err := r.project(ctx, id)
	if err != nil {
		return nil, err
	}
	root, err := repoOfProject(p)
	if err != nil {
		return nil, err
	}
	return []string{"--repo", root}, nil
}

func (r *Runner) planAgents(ctx context.Context, q *libraryRequest) (libraryPlan, error) {
	plan := libraryPlan{lock: "agents", timeout: scanTimeout}
	if q.Kind != "agents.check" {
		if !agentName.MatchString(q.Name) {
			return libraryPlan{}, invalid("name must be 1 to 64 lowercase letters, digits, _ or -, starting with a letter or digit")
		}
		if q.Level != "user" && q.Level != "repo" {
			return libraryPlan{}, invalid("level must be user or repo")
		}
		if q.Level == "repo" && q.Project == "" {
			return libraryPlan{}, invalid("a repository's agent needs the project whose repository keeps it")
		}
	}
	where, err := r.where(ctx, q.Project)
	if err != nil {
		return libraryPlan{}, err
	}
	switch q.Kind {
	case "agents.create", "agents.edit":
		// An edit replaces the agent with exactly the editor's fields: `forge agents edit` keeps a field
		// no flag names, so it could not take the last skill or the description away.
		args := []string{"agents", "create", q.Name, "--level", q.Level}
		if q.Kind == "agents.edit" {
			args = append(args, "--force")
		}
		description := strings.TrimSpace(q.Description)
		if utf8.RuneCountInString(q.Description) > maxDescription || !printable(q.Description) {
			return libraryPlan{}, invalid("description must be one line of at most %d characters", maxDescription)
		}
		if description != "" {
			args = append(args, "--description="+description)
		}
		if len(q.Skills) > maxNames {
			return libraryPlan{}, invalid("skills must be at most %d skills", maxNames)
		}
		var skills []string
		for _, skill := range q.Skills {
			if !skillRef.MatchString(skill) {
				return libraryPlan{}, invalid("skills holds a value that is not a skill's name")
			}
			if !contains(skills, skill) {
				skills = append(skills, skill)
				args = append(args, "--skill="+skill)
			}
		}
		mode, fallback := q.Mode, q.Fallback
		if mode == "" {
			mode = "isolated"
		}
		if fallback == "" {
			fallback = "refuse"
		}
		if mode != "isolated" && mode != "additive" {
			return libraryPlan{}, invalid("mode must be isolated or additive")
		}
		if fallback != "refuse" && fallback != "additive" {
			return libraryPlan{}, invalid("fallback must be refuse or additive")
		}
		args = append(args, "--mode", mode, "--fallback", fallback)
		if len(q.Roles) > len(roles) {
			return libraryPlan{}, invalid("roles names dwarf, qa or both")
		}
		var seen []string
		for _, role := range q.Roles {
			if !contains(roles, role) {
				return libraryPlan{}, invalid("roles holds %q, which is neither dwarf nor qa", role)
			}
			if !contains(seen, role) {
				seen = append(seen, role)
				args = append(args, "--role", role)
			}
		}
		if utf8.RuneCountInString(q.Instructions) > maxInstructions || strings.ContainsRune(q.Instructions, 0) {
			return libraryPlan{}, invalid("instructions must be text of at most %d characters", maxInstructions)
		}
		args = append(args, "--instructions-file", "-", "--json")
		plan.steps = [][]string{append(args, where...)}
		plan.input = q.Instructions
	case "agents.remove":
		plan.steps = [][]string{append([]string{"agents", "remove", q.Name, "--level", q.Level, "--json"}, where...)}
	case "agents.check":
		if len(q.Names) > maxNames {
			return libraryPlan{}, invalid("names must be at most %d agents", maxNames)
		}
		args := []string{"agents", "check"}
		for _, name := range q.Names {
			if !agentName.MatchString(name) {
				return libraryPlan{}, invalid("names holds a value that is not an agent's name")
			}
			if !contains(args[2:], name) {
				args = append(args, name)
			}
		}
		plan.steps = [][]string{append(append(args, "--json"), where...)}
		plan.lock = "" // a check changes nothing
	}
	return plan, nil
}

// removable says whether forge's rules let the Worktrees screen remove a row: a failed or finished
// worktree, or a leftover folder git has already dropped (worktreesview.js removable).
func removable(w Worktree) bool {
	return w.Status == "failed" || w.Status == "finished" || (w.Status == "unknown" && w.Leftover)
}

func (r *Runner) planWorktrees(ctx context.Context, q *libraryRequest) (libraryPlan, error) {
	if len(q.Paths) == 0 || len(q.Paths) > maxPaths {
		return libraryPlan{}, invalid("paths must be 1 to %d worktrees' paths", maxPaths)
	}
	if r.opts.Library == nil {
		return libraryPlan{}, ErrNoData
	}
	rows, err := r.opts.Library.Worktrees(ctx)
	if err != nil {
		return libraryPlan{}, err
	}
	listed := map[string]Worktree{}
	for _, row := range rows {
		listed[row.Path] = row
	}
	var paths []string
	for _, path := range q.Paths {
		row, ok := listed[path]
		switch {
		case !filepath.IsAbs(path) || !printable(path):
			return libraryPlan{}, invalid("paths holds a value that is not an absolute path")
		case !ok:
			return libraryPlan{}, invalid("%s is not a worktree the Worktrees panel lists", path)
		case !removable(row):
			return libraryPlan{}, invalid("%s cannot be removed: only failed and finished worktrees and leftover folders can", path)
		}
		if !contains(paths, path) {
			paths = append(paths, path)
		}
	}
	args := append([]string{"worktrees", "rm"}, paths...)
	if q.Branches {
		args = append(args, "--branches")
	}
	if q.DryRun {
		args = append(args, "--dry-run")
	}
	sorted := append([]string{}, paths...)
	sort.Strings(sorted)
	return libraryPlan{
		steps:   [][]string{append(args, "--json", "--actor", "ui")},
		lock:    "worktrees",
		gate:    strings.Join(append([]string{strconv.FormatBool(q.Branches)}, sorted...), "\x00"),
		dryRun:  q.DryRun,
		timeout: deleteTimeout,
	}, nil
}

func (r *Runner) planCompact(ctx context.Context, q *libraryRequest) (libraryPlan, error) {
	if q.All == (q.Project != "") {
		return libraryPlan{}, invalid("give a project or all, not both")
	}
	target, gate := []string{"--all"}, "all"
	if !q.All {
		p, err := r.project(ctx, q.Project)
		if err != nil {
			return libraryPlan{}, err
		}
		if p.Root == "" {
			return libraryPlan{}, invalid("forge lists no repository folder for this project")
		}
		// --repo names the runs forge registered for the repository: its folder need not be on disk.
		target, gate = []string{"--repo", p.Root}, p.ID
	}
	args := append(append([]string{"runs", "compact"}, target...), "--logs")
	if q.DryRun {
		args = append(args, "--dry-run")
	}
	return libraryPlan{
		steps: [][]string{append(args, "--json")}, lock: "compact", gate: gate, dryRun: q.DryRun, timeout: compactTimeout,
	}, nil
}

// The keys `forge config set` takes (forge-config.py KEYS, FEATURE_KEYS, decide.gate.*).
var (
	repoKeys    = []string{"repo.verify", "repo.setup", "repo.verify-subset"}
	featureKeys = []string{"retro", "brief", "brief.scope", "brief.model", "summaries", "summaries.model", "storage.compact", "storage.warn-gb"}
)

func (r *Runner) planConfig(ctx context.Context, q *libraryRequest) (libraryPlan, error) {
	key := q.Key
	switch {
	case key == "jev.enabled":
		return libraryPlan{}, invalid("jev.enabled is gone; set a gate with decide.gate.<gate>")
	case !configKey.MatchString(key):
		return libraryPlan{}, invalid("key is not a forge config key")
	case !contains(repoKeys, key) && !contains(featureKeys, key) && !decideKey.MatchString(key):
		return libraryPlan{}, invalid("key must be one of %s, %s, decide.gate.<gate>, decide.gate.<gate>.provider or decide.gate.<gate>.model",
			strings.Join(repoKeys, ", "), strings.Join(featureKeys, ", "))
	case q.Kind == "config.unset" && decideKey.MatchString(key):
		return libraryPlan{}, invalid("a gate is not unset: set its mode to off")
	}
	args := []string{"config", strings.TrimPrefix(q.Kind, "config."), key}
	if q.Kind == "config.set" {
		if q.Value == nil {
			return libraryPlan{}, invalid("value is required")
		}
		value := *q.Value
		limit := maxConfigValue
		if decideKey.MatchString(key) || contains(featureKeys, key) {
			limit = maxDecideValue
		}
		oneLine := strings.NewReplacer("\n", " ", "\t", " ").Replace(value)
		switch {
		case strings.TrimSpace(value) == "":
			return libraryPlan{}, invalid("value must not be empty: unset the key instead")
		case utf8.RuneCountInString(value) > limit || strings.HasPrefix(value, "-") || value == "-":
			return libraryPlan{}, invalid("value is not an acceptable value")
		case contains(repoKeys, key) && !printable(oneLine):
			return libraryPlan{}, invalid("value must not hold control characters")
		case !contains(repoKeys, key) && (!printable(value) || value != strings.TrimSpace(value)):
			return libraryPlan{}, invalid("value must be one line, with no space around it")
		}
		args = append(args, value)
	}
	if contains(repoKeys, key) {
		if q.Project == "" {
			return libraryPlan{}, invalid("%s is a repository's: name its project", key)
		}
		p, err := r.project(ctx, q.Project)
		if err != nil {
			return libraryPlan{}, err
		}
		root, err := repoOfProject(p)
		if err != nil {
			return libraryPlan{}, err
		}
		args = append(args, "--repo", root)
	} else if q.Project != "" {
		return libraryPlan{}, invalid("%s is the user's, not a repository's: leave project out", key)
	}
	return libraryPlan{steps: [][]string{append(args, "--json")}, lock: "config", timeout: noteTimeout}, nil
}
