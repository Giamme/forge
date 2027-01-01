package extensions

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
)

// SchemaJSON is the manifest's schema (Contract 1): the check below, the page and `forge dash ext
// schema` all read this one file.
//
//go:embed schema.json
var SchemaJSON []byte

// ManifestName is the manifest's file name, at the root of an extension's folder.
const ManifestName = "forge-extension.json"

// Version is the newest version of the extension contract that the app takes; it takes the older ones too. A release that
// gives extensions something new raises it once, so that an extension which needs it says so and no older app puts it in.
// docs/extensions.md says what each version brought.
const Version = 3

// MaxManifest is the largest manifest the app reads.
const MaxManifest = 256 << 10

// Problem is one thing wrong with an extension: the file, the field in it (a JSON pointer, "" for the
// whole file) or the line, what is wrong and how to fix it. The same record feeds the app's Problems
// list and the text `forge dash ext check --json` gives an AI.
type Problem struct {
	File    string `json:"file"`
	Field   string `json:"field,omitempty"`
	Line    int    `json:"line,omitempty"`
	Problem string `json:"problem"`
	Fix     string `json:"fix,omitempty"`
	// A problem found while the extension ran (a call the broker refused) also names the method, how
	// many times it happened and when it last did (epoch milliseconds).
	Method string `json:"method,omitempty"`
	Count  int    `json:"count,omitempty"`
	At     int64  `json:"at,omitempty"`
	// Newer says that nothing is wrong with the extension itself: it is made for a newer forge than this one.
	Newer bool   `json:"newer,omitempty"`
	hash  string // of the files it was found with
}

func (p Problem) String() string {
	at := p.File
	if p.Method != "" && at == "." { // met while it ran, and not of one file: a call, or the page it was in
		at = p.Method
	}
	if p.Field != "" {
		at += " " + p.Field
	}
	if p.Line > 0 {
		at += fmt.Sprintf(":%d", p.Line)
	}
	s := at + ": " + p.Problem
	if p.Fix != "" {
		s += " (" + p.Fix + ")"
	}
	return s
}

// Manifest is forge-extension.json, as the app uses it.
type Manifest struct {
	Version      int                `json:"forge_dash_extension"`
	ID           string             `json:"id"`
	Name         string             `json:"name"`
	About        string             `json:"about,omitempty"`
	Release      string             `json:"version,omitempty"`
	Capabilities []string           `json:"capabilities,omitempty"`
	App          *App               `json:"app,omitempty"`
	Panels       []Panel            `json:"panels,omitempty"`
	Commands     []Command          `json:"commands,omitempty"`
	Layouts      []string           `json:"layouts,omitempty"`
	Actions      map[string]Action  `json:"actions,omitempty"`
	Permissions  Permissions        `json:"permissions"`
	Secrets      map[string]Secret  `json:"secrets,omitempty"`
	Settings     map[string]Setting `json:"settings,omitempty"`
	On           []Trigger          `json:"on,omitempty"`
	Tools        map[string]Tool    `json:"tools,omitempty"`
	Background   string             `json:"background,omitempty"`
	Agents       map[string]Agent   `json:"agents,omitempty"`
	Chats        []Chat             `json:"chats,omitempty"`
	Pieces       []Piece            `json:"pieces,omitempty"`
	Models       []Model            `json:"models,omitempty"`
	Local        []Local            `json:"local,omitempty"`
	Skills       []string           `json:"skills,omitempty"`
	// Planning are its tools that forge may call by itself while a run is talked over (planning.go): they only read.
	Planning []string `json:"planning,omitempty"`
	// Tasks are its tools that the agent of a task gets, when a run's plan has the task use this extension (tasks.go).
	Tasks []string `json:"tasks,omitempty"`
}

// Panel is one panel of an extension; its id in the workbench is ext.<extension>.<panel>.
type Panel struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Summary   string `json:"summary,omitempty"`
	Page      string `json:"page"`
	Icon      string `json:"icon,omitempty"`
	Role      string `json:"role,omitempty"`
	Scope     string `json:"scope,omitempty"`
	Home      string `json:"home,omitempty"`
	Needs     string `json:"needs,omitempty"`
	Rail      bool   `json:"rail,omitempty"`
	MinHeight int    `json:"min_height,omitempty"`
}

// Command is a palette entry: open a panel, or act an action with fixed fields.
type Command struct {
	ID      string            `json:"id"`
	Title   string            `json:"title"`
	Open    string            `json:"open,omitempty"`
	Context map[string]any    `json:"context,omitempty"`
	Needs   string            `json:"needs,omitempty"`
	Act     string            `json:"act,omitempty"`
	Fields  map[string]string `json:"fields,omitempty"`
	Keys    string            `json:"keys,omitempty"`
}

// Action is a declared command line (Contract 3).
type Action struct {
	Title       string           `json:"title"`
	Run         []string         `json:"run"`
	Fields      map[string]Field `json:"fields,omitempty"`
	Stdin       string           `json:"stdin,omitempty"`
	Cwd         string           `json:"cwd,omitempty"`
	Changes     bool             `json:"changes,omitempty"`
	Destructive bool             `json:"destructive,omitempty"`
	Timeout     int              `json:"timeout,omitempty"`
}

// Field is one value an action's call fills in.
type Field struct {
	Pattern string `json:"pattern,omitempty"`
	Title   string `json:"title,omitempty"`
}

// DefaultFieldPattern is a field's pattern when it names none.
const DefaultFieldPattern = `^[A-Za-z0-9._/@:+=,-]{1,256}$`

// Trigger is what to do when a run event happens (Contract 5).
type Trigger struct {
	Event  string            `json:"event"`
	When   map[string]string `json:"when,omitempty"`
	Act    string            `json:"act"`
	Fields map[string]string `json:"fields,omitempty"`
	Title  string            `json:"title"`
}

// Runs is how far an extension reaches into forge's runs: "" not at all, "read", or "control" (read,
// and ask for the commands its controls list names).
type Runs string

const (
	RunsRead    Runs = "read"
	RunsControl Runs = "control"
)

// UnmarshalJSON takes true as "read" and false as none.
func (r *Runs) UnmarshalJSON(data []byte) error {
	var on bool
	if json.Unmarshal(data, &on) == nil {
		*r = ""
		if on {
			*r = RunsRead
		}
		return nil
	}
	var word string
	if err := json.Unmarshal(data, &word); err != nil {
		return err
	}
	*r = Runs(word)
	return nil
}

// Permissions is what the extension may do; everything not listed is refused.
type Permissions struct {
	Runs     Runs     `json:"runs,omitempty"`
	Controls []string `json:"controls,omitempty"`
	// Projects is "read" for one that may read the projects that are not picked too.
	Projects string   `json:"projects,omitempty"`
	Notify   bool     `json:"notify,omitempty"`
	Terminal bool     `json:"terminal,omitempty"`
	Programs []string `json:"programs,omitempty"`
	Hosts    []string `json:"hosts,omitempty"`
	Folders  []string `json:"folders,omitempty"`
	// Files are kinds of files it opens wherever the project keeps them (kinds.go).
	Files *FileKinds `json:"files,omitempty"`
}

// Secret is a named secret: the header it fills and the hosts it may go to.
type Secret struct {
	Title  string   `json:"title"`
	Header string   `json:"header"`
	Prefix string   `json:"prefix,omitempty"`
	Hosts  []string `json:"hosts"`
	Local  string   `json:"local,omitempty"` // the local program it goes to, in place of hosts
}

// Setting is one entry of the extension's settings form.
type Setting struct {
	Type    string   `json:"type"`
	Title   string   `json:"title"`
	Help    string   `json:"help,omitempty"`
	Default any      `json:"default,omitempty"`
	Options []string `json:"options,omitempty"`
	Min     *float64 `json:"min,omitempty"`
	Max     *float64 `json:"max,omitempty"`
}

// RefusedPrograms are programs an action may never run: shells and interpreters would make "declared"
// meaningless, and these others run whatever they are given.
var RefusedPrograms = []string{
	"sh", "bash", "zsh", "fish", "dash", "ksh", "csh", "tcsh", "cmd", "powershell", "pwsh",
	"python", "python3", "node", "deno", "bun", "ruby", "perl", "php", "lua", "osascript",
	"env", "xargs", "sudo", "doas", "su", "ssh", "eval", "exec", "nohup", "timeout", "watch",
}

var (
	schemaOnce sync.Once
	schemaRoot *node
	schemaErr  error
)

func loadSchema() (*node, error) {
	schemaOnce.Do(func() { schemaRoot, schemaErr = parseSchema(SchemaJSON) })
	return schemaRoot, schemaErr
}

var placeholder = regexp.MustCompile(`\{([^{}\s]+)\}`)

// Check reads the extension in fsys (its folder: forge-extension.json at the root) and says what is
// wrong with it. root, when not empty, is the folder on disk: files are then also checked to stay
// inside it once symbolic links are followed. The manifest is returned when it reads, even with
// problems; the extension may run only when there are none.
func Check(fsys fs.FS, root string) (*Manifest, []Problem) {
	c := check(fsys, root)
	return c.manifest, c.problems
}

// verdict is what Check says of an extension, with what it says it from: the manifest's text, and what
// its rules asked of the folder's files. The same text with the same answers is the same extension with
// the same problems, so whoever looks at the folders again and again (Manager.load) reads the schema,
// the patterns and the rules only when one of them changed.
type verdict struct {
	manifest *Manifest // nil when it does not read
	problems []Problem

	text  []byte // nil when there was none to read
	asked map[question]string
}

// holds says whether check would say the same of the folder now.
func (c *verdict) holds(fsys fs.FS, root string) bool {
	text, err := readLimited(fsys, ManifestName, MaxManifest)
	if err != nil || c.text == nil || !bytes.Equal(text, c.text) {
		return false
	}
	for q, said := range c.asked {
		if q.answer(fsys, root) != said {
			return false
		}
	}
	return true
}

func check(fsys fs.FS, root string) *verdict {
	c := &verdict{problems: []Problem{}, asked: map[question]string{}}
	add := func(file, field, problem, fix string) {
		c.problems = append(c.problems, Problem{File: file, Field: field, Problem: problem, Fix: fix})
	}
	schema, err := loadSchema()
	if err != nil {
		add(ManifestName, "", err.Error(), "")
		return c
	}
	data, err := readLimited(fsys, ManifestName, MaxManifest)
	if errors.Is(err, fs.ErrNotExist) {
		add(ManifestName, "", "there is no "+ManifestName+" at the folder's root", "forge dash ext new NAME writes a starter")
		return c
	}
	if err != nil {
		add(ManifestName, "", err.Error(), "")
		return c
	}
	c.text = data
	data = bytes.TrimPrefix(data, byteOrderMark)
	value := decode(data)
	if value == nil {
		c.problems = append(c.problems, notJSON(ManifestName, data))
		return c
	}
	c.problems = append(c.problems, twice(ManifestName, data)...)
	if object, ok := value.(map[string]any); ok {
		if v, ok := object["forge_dash_extension"].(json.Number); ok && !takes(v) {
			c.problems = append(c.problems, anotherVersion(v))
			return c
		}
	}
	schema.validate(value, "", &c.problems)
	unsteady(value, "", &c.problems)
	var m Manifest
	if err := json.Unmarshal(data, &m); err != nil {
		// The schema check has said why; the rest needs the manifest.
		if len(c.problems) == 0 {
			add(ManifestName, "", "it does not read as a manifest: "+err.Error(), "")
		}
		return c
	}
	c.manifest = &m
	c.problems = append(c.problems, m.rules(func(q question) string {
		said := q.answer(fsys, root)
		c.asked[q] = said
		return said
	})...)
	sort.SliceStable(c.problems, func(i, j int) bool {
		if c.problems[i].File != c.problems[j].File {
			return c.problems[i].File == ManifestName
		}
		return c.problems[i].Field < c.problems[j].Field
	})
	return c
}

// takes says whether the app takes extensions of a version.
func takes(v json.Number) bool {
	n, err := v.Int64()
	return err == nil && n >= 1 && n <= Version
}

// anotherVersion is the one problem of a manifest of a version that the app does not take: what else it holds would be
// called wrong only because this app does not know it.
func anotherVersion(v json.Number) Problem {
	p := Problem{File: ManifestName, Field: "/forge_dash_extension", Fix: fmt.Sprintf("write the manifest for version 1 to %d", Version)}
	if n, err := v.Int64(); err != nil || n < 1 {
		p.Problem = fmt.Sprintf("this app takes version 1 to %d of the extension contract, not %s", Version, v)
		return p
	}
	p.Newer = true
	p.Problem = fmt.Sprintf("it is made for a newer forge: it uses version %s of the extension contract, and this app takes up to version %d", v, Version)
	p.Fix = "update forge (forge update), or " + p.Fix
	return p
}

// manageID is no extension's: #/extensions/manage is the app's list of them, and #/extensions/<id> an extension's.
const manageID = "manage"

// question is what a rule asks of one file of the folder: what is wrong with it as a file of the
// extension, or, with a limit, whether it is over that many bytes.
type question struct {
	name  string
	limit int64
}

// answer is what is wrong, or "".
func (q question) answer(fsys fs.FS, root string) string {
	if q.limit == 0 {
		return fileProblem(fsys, root, q.name)
	}
	if info, err := fs.Stat(fsys, q.name); err == nil && info.Size() > q.limit {
		return fmt.Sprintf("over %d KB", q.limit>>10)
	}
	return ""
}

// asker answers the rules' questions.
type asker = func(question) string

// rules are the checks the schema cannot say: names that must match, files that must be there. What
// they say depends on nothing but the manifest and what ask answers.
func (m *Manifest) rules(ask asker) []Problem {
	var problems []Problem
	add := func(field, problem, fix string) {
		problems = append(problems, Problem{File: ManifestName, Field: field, Problem: problem, Fix: fix})
	}
	file := func(field, name, kind string) {
		if name == "" {
			return
		}
		if problem := ask(question{name: name}); problem != "" {
			add(field, fmt.Sprintf("%s %q %s", kind, name, problem), "")
		}
	}
	if m.ID == manageID {
		add("/id", fmt.Sprintf("%q is the address of the app's own page of extensions", m.ID), "give the extension another id")
	}
	panels := map[string]bool{}
	for i, p := range m.Panels {
		at := pointer("/panels", i)
		if panels[p.ID] {
			add(at+"/id", fmt.Sprintf("another panel has the id %q", p.ID), "give each panel its own id")
		}
		panels[p.ID] = true
		file(at+"/page", p.Page, "the page")
		if strings.HasSuffix(p.Icon, ".svg") {
			file(at+"/icon", p.Icon, "the icon")
		}
	}
	commands := map[string]bool{}
	for i, c := range m.Commands {
		at := pointer("/commands", i)
		if commands[c.ID] {
			add(at+"/id", fmt.Sprintf("another command has the id %q", c.ID), "give each command its own id")
		}
		commands[c.ID] = true
		if len(c.Context) > 0 && c.Open == "" {
			add(at+"/context", "a context is for the panel that opens", `add "open" with a panel's id, or leave it out`)
		}
		switch {
		case c.Open == "" && c.Act == "":
			add(at, "it neither opens a panel nor acts an action", `add "open" with a panel's id, or "act" with an action's name`)
		case c.Open != "" && c.Act != "":
			add(at, `it has both "open" and "act"`, "make two commands")
		case c.Open != "" && !panels[c.Open]:
			add(at+"/open", fmt.Sprintf("there is no panel %q in this extension", c.Open), "name one of its panels' ids")
		case c.Act != "":
			action, ok := m.Actions[c.Act]
			if !ok {
				add(at+"/act", fmt.Sprintf("there is no action %q in this extension", c.Act), "name one of its actions")
				break
			}
			for name := range c.Fields {
				if _, ok := action.Fields[name]; !ok {
					add(pointer(at+"/fields", name), fmt.Sprintf("the action %q has no field %q", c.Act, name), "")
				}
			}
		}
		if c.Open != "" && len(c.Fields) > 0 {
			add(at+"/fields", `fields go with "act"`, "")
		}
	}
	for i, name := range m.Layouts {
		file(pointer("/layouts", i), name, "the layout")
	}
	file("/background", m.Background, "the background page")
	for i, name := range m.Skills {
		at := pointer("/skills", i)
		if problem := ask(question{name: path.Join(name, "SKILL.md")}); problem != "" {
			add(at, fmt.Sprintf("the skill folder %q has no SKILL.md", name), "a skill is a folder with SKILL.md in it")
		}
	}
	for i, name := range m.Planning {
		tool, ok := m.Tools[name]
		switch {
		case !ok:
			add(pointer("/planning", i), fmt.Sprintf("there is no tool %q", name), "name one of its tools")
		case tool.Changes != "" || m.Actions[tool.Action].Changes:
			add(pointer("/planning", i), fmt.Sprintf("the tool %q changes something, and forge calls these without being asked to", name), "name tools that only read")
		}
	}
	for i, name := range m.Tasks {
		tool, ok := m.Tools[name]
		switch {
		case !ok:
			add(pointer("/tasks", i), fmt.Sprintf("there is no tool %q", name), "name one of its tools")
		case tool.Handler != HandlerPage:
			add(pointer("/tasks", i), fmt.Sprintf("the tool %q runs an action, which asks the person each time, and nobody sits in front of a task", name), "name tools that the background page answers")
		}
	}
	programs := map[string]bool{}
	for _, p := range m.Permissions.Programs {
		programs[p] = true
	}
	for i, p := range m.Permissions.Programs {
		if refused(p) {
			add(pointer("/permissions/programs", i), fmt.Sprintf("%q runs whatever it is given, so the app never runs it for an extension", p),
				"declare the program that does the work, such as gh or git")
		}
	}
	for i, f := range m.Permissions.Folders {
		if DotPart(f) {
			add(pointer("/permissions/folders", i), fmt.Sprintf("%q is or is inside a dot folder, which files.* never opens (.git, .env and the like stay out of reach)", f),
				"name a plain folder of the project, such as design or docs/notes")
		}
	}
	hosts := map[string]bool{}
	for _, h := range m.Permissions.Hosts {
		hosts[h] = true
	}
	for _, name := range sortedKeys(m.Actions) {
		a := m.Actions[name]
		at := pointer("/actions", name)
		if len(a.Run) == 0 {
			continue
		}
		program := a.Run[0]
		switch {
		case strings.ContainsAny(program, "{}"):
			add(at+"/run/0", "the program must be written out, not filled from a field", "")
		case strings.ContainsAny(program, `/\`):
			add(at+"/run/0", fmt.Sprintf("%q is a path; the program must be a bare name", program), "write its name, such as gh, and list it in permissions.programs")
		case refused(program):
			add(at+"/run/0", fmt.Sprintf("%q runs whatever it is given, so the app never runs it for an extension", program), "")
		case !programs[program]:
			add(at+"/run/0", fmt.Sprintf("%q is not listed in permissions.programs", program), fmt.Sprintf("add %q to permissions.programs", program))
		}
		for j, arg := range a.Run {
			if j > 0 && placeholder.MatchString(arg) && runsWhatItIsGiven(program, a.Run[j-1], arg, a.Run[1]) {
				add(pointer(at+"/run", j), "a field here makes the program run whatever the field holds",
					"write this argument out in full: no field after -c, in --exec, --upload-pack or --receive-pack, nor in an alias")
			}
		}
		if problem, fix := verbProblem(name, a); problem != "" {
			add(at+"/run", problem, fix)
		}
		used := map[string]bool{}
		for j, arg := range a.Run {
			for _, match := range placeholder.FindAllStringSubmatch(arg, -1) {
				field := match[1]
				used[field] = true
				if _, ok := a.Fields[field]; !ok {
					add(pointer(at+"/run", j), fmt.Sprintf("{%s} is not one of the action's fields", field), fmt.Sprintf("declare %q under fields; braces that are not a field have a space inside", field))
				}
			}
		}
		if a.Stdin != "" {
			used[a.Stdin] = true
			if _, ok := a.Fields[a.Stdin]; !ok {
				add(at+"/stdin", fmt.Sprintf("%q is not one of the action's fields", a.Stdin), fmt.Sprintf("declare %q under fields", a.Stdin))
			}
		}
		for _, field := range sortedKeys(a.Fields) {
			f := a.Fields[field]
			if !used[field] {
				add(pointer(at+"/fields", field), "the action never uses it", fmt.Sprintf("put {%s} in run, name it in stdin, or remove it", field))
			}
			if f.Pattern != "" {
				if !strings.HasPrefix(f.Pattern, "^") || !strings.HasSuffix(f.Pattern, "$") {
					add(pointer(at+"/fields", field)+"/pattern", "a field's pattern must match the whole value", "start it with ^ and end it with $")
				} else if _, err := regexp.Compile(f.Pattern); err != nil {
					fix := "patterns use Go's syntax (RE2): no look-arounds or back-references"
					if strings.Contains(err.Error(), "repeat count") {
						fix = "a repeat count is 1000 at most; use + and let the app's size limits cap the value"
					}
					add(pointer(at+"/fields", field)+"/pattern", "it is not a pattern the app reads: "+err.Error(), fix)
				}
			}
		}
	}
	ran := map[string]bool{}
	for _, a := range m.Actions {
		if len(a.Run) > 0 {
			ran[a.Run[0]] = true
		}
	}
	for i, p := range m.Permissions.Programs {
		if !ran[p] && !refused(p) {
			add(pointer("/permissions/programs", i), fmt.Sprintf("no action runs %q", p),
				"remove it, or declare an action that runs it: the consent card names every program listed")
		}
	}
	for i, kind := range m.Permissions.Controls {
		if !ControlKind(kind) {
			add(pointer("/permissions/controls", i), fmt.Sprintf("%s is not a command an extension may ask for", kind), "use one of "+strings.Join(ControlKinds, ", "))
		}
	}
	if m.Permissions.Runs == RunsControl && len(m.Permissions.Controls) == 0 {
		add("/permissions/runs", `"runs": "control" with no controls listed`, `list the commands in permissions.controls, or set "runs": "read"`)
	}
	if len(m.Permissions.Controls) > 0 && m.Permissions.Runs != RunsControl {
		add("/permissions/controls", `controls need "runs": "control"`, `set permissions.runs to "control", or remove controls`)
	}
	for i, t := range m.On {
		at := pointer("/on", i)
		action, ok := m.Actions[t.Act]
		if !ok {
			add(at+"/act", fmt.Sprintf("there is no action %q in this extension", t.Act), "name one of its actions")
			continue
		}
		for _, name := range sortedKeys(t.Fields) {
			if _, ok := action.Fields[name]; !ok {
				add(pointer(at+"/fields", name), fmt.Sprintf("the action %q has no field %q", t.Act, name), "")
			}
		}
	}
	triggerProblems(m, add)
	toolProblems(m, add)
	appProblems(m, panels, add, file)
	agentProblems(m, ask, panels, add, file)
	pieceProblems(m, panels, add, file)
	modelProblems(m, ask, add)
	localProblems(m, add)
	if len(m.On) > 0 && m.Permissions.Runs == "" {
		add("/on", "triggers hear run events, which need the runs permission", `set permissions.runs to "read"`)
	}
	for _, name := range sortedKeys(m.Secrets) {
		if header := m.Secrets[name].Header; header != "" && ForbiddenHeader(header) {
			add(pointer("/secrets", name)+"/header", fmt.Sprintf("the app sets %s itself, or never", header), "name the header the service reads the secret from, such as Authorization")
		}
		for i, h := range m.Secrets[name].Hosts {
			if !hosts[h] {
				add(pointer(pointer("/secrets", name)+"/hosts", i), fmt.Sprintf("%q is not listed in permissions.hosts", h), fmt.Sprintf("add %q to permissions.hosts", h))
			}
		}
	}
	for _, key := range sortedKeys(m.Settings) {
		s := m.Settings[key]
		at := pointer("/settings", key)
		switch s.Type {
		case "choice":
			if len(s.Options) == 0 {
				add(at+"/options", "a choice needs its options", "")
			} else if d, ok := s.Default.(string); s.Default != nil && (!ok || !slices.Contains(s.Options, d)) {
				add(at+"/default", "the default is not one of the options", "")
			}
		case "switch":
			if _, ok := s.Default.(bool); s.Default != nil && !ok {
				add(at+"/default", "a switch's default is true or false", "")
			}
		case "number":
			if _, ok := s.Default.(float64); s.Default != nil && !ok {
				add(at+"/default", "a number's default is a number", "")
			}
			if s.Min != nil && s.Max != nil && *s.Min > *s.Max {
				add(at, "min is above max", "")
			}
		case "text":
			if _, ok := s.Default.(string); s.Default != nil && !ok {
				add(at+"/default", "a text's default is text", "")
			}
		}
	}
	return problems
}

// runsWhatItIsGiven says whether a field in arg, after previous, would let git, gh or glab run a command
// of the field's choosing: git's -c (also written -cname=value) and its --exec, --upload-pack and
// --receive-pack options, a configuration, and an alias.
func runsWhatItIsGiven(program, previous, arg, verb string) bool {
	switch strings.ToLower(strings.TrimSuffix(program, ".exe")) {
	case "git", "gh", "glab":
	default:
		return false
	}
	if verb == "alias" || verb == "config" {
		return true
	}
	for _, option := range []string{"--config-env", "--exec", "--upload-pack", "--receive-pack"} {
		if previous == option || strings.HasPrefix(arg, option+"=") {
			return true
		}
	}
	return previous == "-c" || previous == "-u" || (strings.HasPrefix(arg, "-c") && !strings.HasPrefix(arg, "--"))
}

func refused(program string) bool {
	name := strings.ToLower(strings.TrimSuffix(strings.TrimSuffix(program, ".exe"), ".EXE"))
	for _, r := range RefusedPrograms {
		if name == r || strings.HasPrefix(name, "python") && r == "python" {
			return true
		}
	}
	return false
}

// fileProblem says what is wrong with name as a file of the extension, or "" when it is there and
// stays inside the folder.
func fileProblem(fsys fs.FS, root, name string) string {
	if !fs.ValidPath(name) {
		return "is not a path inside the folder"
	}
	info, err := fs.Stat(fsys, name)
	if err != nil {
		return "is not in the folder"
	}
	if info.IsDir() {
		return "is a folder, not a file"
	}
	if root != "" {
		if _, err := Inside(root, filepath.FromSlash(name)); err != nil {
			return "leads outside the folder through a link"
		}
	}
	if !info.Mode().IsRegular() {
		return "is not a plain file"
	}
	return ""
}

// ErrOutside is Inside's answer for a path that leaves its folder.
var ErrOutside = errors.New("the path leads outside the folder")

// Inside resolves name under root, following symbolic links, and returns the real path when it stays
// inside root's real path.
func Inside(root, name string) (string, error) {
	real, _, err := inside(root, name)
	return real, err
}

// inside is Inside, with the real path from root's real one too.
func inside(root, name string) (real, rel string, err error) {
	realRoot, err := filepath.EvalSymlinks(root)
	if err != nil {
		return "", "", err
	}
	if filepath.IsAbs(name) || !filepath.IsLocal(name) {
		return "", "", ErrOutside
	}
	real, err = filepath.EvalSymlinks(filepath.Join(realRoot, name))
	if err != nil {
		return "", "", err
	}
	rel, err = filepath.Rel(realRoot, real)
	if err != nil || !filepath.IsLocal(rel) {
		return "", "", ErrOutside
	}
	return real, rel, nil
}

// OpenInside opens a file under root, following symbolic links as Inside does.
func OpenInside(root, name string) (*os.File, error) {
	real, err := Inside(root, name)
	if err != nil {
		return nil, err
	}
	return openReal(real)
}

// openReal opens the plain file at a path without links.
func openReal(real string) (*os.File, error) {
	info, err := os.Stat(real)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errNotPlain
	}
	return os.Open(real)
}

// errNotPlain says that a name of a folder is a device's or a pipe's, or a link to one. A repository can hold such a
// link, and to open what it leads to is to wait for its other end, for ever.
var errNotPlain = errors.New("it is not a plain file")

// openPlain opens a file of a folder that somebody else filled: never a device, a pipe or a folder.
func openPlain(fsys fs.FS, name string) (fs.File, error) {
	info, err := fs.Stat(fsys, name)
	switch {
	case err != nil:
		return nil, err
	case info.IsDir():
		return nil, errors.New("it is a folder, not a file")
	case !info.Mode().IsRegular():
		return nil, errNotPlain
	}
	return fsys.Open(name)
}

func readLimited(fsys fs.FS, name string, limit int64) ([]byte, error) {
	f, err := openPlain(fsys, name)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if info.Size() > limit {
		return nil, fmt.Errorf("it is over %d KB", limit>>10)
	}
	var b bytes.Buffer
	if _, err := b.ReadFrom(io.LimitReader(f, limit+1)); err != nil {
		return nil, err
	}
	if int64(b.Len()) > limit {
		return nil, fmt.Errorf("it is over %d KB", limit>>10)
	}
	return b.Bytes(), nil
}

func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// CheckDir checks the extension in the folder dir on disk.
func CheckDir(dir string) (*Manifest, []Problem) {
	return Check(os.DirFS(dir), dir)
}
