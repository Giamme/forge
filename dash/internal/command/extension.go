package command

// An extension's action that changes something (Contract 3 of the extensions plan) runs as one of the
// app's commands: the confirm dialog shows its exact line and which extension asked, the command log
// keeps it with the extension's id, and read-only mode refuses it. The extensions' broker checks the
// call and fills the action's fields (extensions.Manager.PrepareAct); the runner only runs what it
// was handed, with its own program, folder and environment.

import (
	"encoding/json"
	"os"
	"strings"
	"time"
)

// ExtensionKind is the command kind of an extension's action.
const ExtensionKind = "extension.act"

// ExtensionAct is an action made ready by the broker.
type ExtensionAct struct {
	Extension   string   // the extension's id, for the dialog and the log
	Argv        []string // the program's full path, then its arguments
	Shown       []string // the program's bare name, then its arguments
	Dir         string   // the folder it runs in; "" for an empty folder of its own
	Env         []string
	Stdin       []byte
	Timeout     time.Duration
	Destructive bool
}

// ActEnd is the end of an extension's action that changes something, for the extension's pages: they show
// what it changed, whoever asked for it.
type ActEnd struct {
	Key     string          `json:"key"` // the extension's key
	Project string          `json:"project"`
	Action  string          `json:"action"`
	Fields  json.RawMessage `json:"fields"`
	Code    *int            `json:"code"` // null when its time ran out
	// Tool is the extension's tool an AI called, Trigger the run event whose trigger asked for it; neither,
	// when the user did, in one of its pages or in the app's own.
	Tool    string `json:"tool,omitempty"`
	Trigger string `json:"trigger,omitempty"`
}

// Extensions prepares extensions' actions.
type Extensions interface {
	// PrepareAct checks an act call of the extension with key ({name, fields}) and fills the action's
	// fields; project is the picked project's root. It refuses an action that changes nothing: a read
	// never needs the dialog.
	PrepareAct(key, project string, params json.RawMessage) (ExtensionAct, error)
	// AllowControl checks that the extension with key may ask for a run control of kind (Contract 5),
	// and answers its id for the dialog and the log.
	AllowControl(key, kind string) (string, error)
	// Skills are those that the extension with key brings for agents outside the app; project is the root it was found in.
	Skills(key, project string) (BroughtSkills, error)
}

// BroughtSkills are the skills that an extension brings for the person's agents (library.go installs them).
type BroughtSkills struct {
	ID      string
	On      bool
	Folders []string // each with its SKILL.md, on this disk
	Repo    string   // the repository that keeps the extension: its skills go there too; "" for one of the person's
}

// askedBy takes the extension's key off a control request an extension asked for (runs.control): the
// kinds take no such field. It answers the request without it, and the extension's id once the
// extensions allow the kind; "" when no extension asked.
func (r *Runner) askedBy(body []byte) ([]byte, string, error) {
	var fields map[string]json.RawMessage
	if json.Unmarshal(body, &fields) != nil || fields["extension"] == nil {
		return body, "", nil
	}
	var key, kind string
	if json.Unmarshal(fields["extension"], &key) != nil || key == "" {
		return nil, "", invalid("extension is the key of the extension that asked")
	}
	_ = json.Unmarshal(fields["kind"], &kind)
	if r.opts.Extensions == nil {
		return nil, "", &Unavailable{Detail: "this app runs no extension's control"}
	}
	id, err := r.opts.Extensions.AllowControl(key, kind)
	if err != nil {
		return nil, "", err
	}
	delete(fields, "extension")
	rest, err := json.Marshal(fields)
	if err != nil {
		return nil, "", invalid("the request must be a JSON object")
	}
	return rest, id, nil
}

// extensionRequest is a request of kind extension.act.
type extensionRequest struct {
	Kind      string          `json:"kind"`
	Extension string          `json:"extension"` // the extension's key
	Project   string          `json:"project"`
	Action    string          `json:"action"`
	Fields    json.RawMessage `json:"fields"`
	// Trigger names the run event whose trigger offered it ("run.ended #12"), for the dialog and the log.
	Trigger string `json:"trigger,omitempty"`
	// Tool names the extension's tool an AI called (X26), for the dialog and the log.
	Tool string `json:"tool,omitempty"`
}

func extensionKind(body []byte) bool {
	var head struct {
		Kind string `json:"kind"`
	}
	return json.Unmarshal(body, &head) == nil && head.Kind == ExtensionKind
}

func (r *Runner) prepareExtension(body []byte) (State, error) {
	if r.opts.Extensions == nil {
		return State{}, &Unavailable{Detail: "this app runs no extension's action"}
	}
	var req extensionRequest
	if err := json.Unmarshal(body, &req); err != nil || req.Extension == "" || req.Action == "" {
		return State{}, invalid("an extension's action takes {extension, project, action, fields}")
	}
	fields := req.Fields
	if len(fields) == 0 {
		fields = json.RawMessage("{}")
	}
	params, _ := json.Marshal(map[string]any{"name": req.Action, "fields": fields})
	act, err := r.opts.Extensions.PrepareAct(req.Extension, req.Project, params)
	if err != nil {
		return State{}, err
	}
	timeout := act.Timeout
	if r.opts.Timeouts > 0 {
		timeout = r.opts.Timeouts
	}
	c := &command{
		kind: ExtensionKind, argv: act.Argv, line: Line(act.Shown), timeout: timeout, state: Prepared,
		dir: act.Dir, env: act.Env, extension: act.Extension, danger: act.Destructive, trigger: oneLine(req.Trigger, 80),
		tool: oneLine(req.Tool, 80),
	}
	c.act = &ActEnd{Key: req.Extension, Project: req.Project, Action: req.Action, Fields: fields, Tool: c.tool, Trigger: c.trigger}
	c.copy = c.line
	if act.Stdin != nil {
		c.stdin = act.Stdin
		c.input = string(act.Stdin)
		c.copy = "printf '%s' " + Quote(c.input) + " | " + c.line
	}
	return r.keep(c)
}

// tempRoot is where the empty folders are made: the system's temporary folder ("").
var tempRoot = ""

// emptyDir is a folder of its own for a command that runs in none: removed once it ended.
func emptyDir() (string, func(), error) {
	dir, err := os.MkdirTemp(tempRoot, "forge-dash-act-")
	if err != nil {
		return "", func() {}, err
	}
	return dir, func() { _ = os.RemoveAll(dir) }, nil
}

// oneLine is text on one line, max runes at most: a label shown in the dialog and kept in the log.
func oneLine(text string, max int) string {
	text = strings.Join(strings.Fields(text), " ")
	if r := []rune(text); len(r) > max {
		text = string(r[:max])
	}
	return text
}
