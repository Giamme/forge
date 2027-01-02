package extensions

// Tools for AIs (X26): an extension offers some of its actions to the AI in a harness session, which
// calls them through `forge dash mcp` or `forge dash ext call`. A tool is only a name, a description
// for the model and the action it runs: the action's permissions, patterns and limits hold as for a
// panel's call, a read runs at once, and a change asks the user first in the app with its exact line.
// What an extension offers AIs is part of what the user accepts on its card.
//
// A tool with handler "page" (Contract 9 of round 2) is answered by the extension's background page, on
// the document it keeps: the app checks the input against the tool's JSON Schema, hands the call to the
// page (tool.call), and gives the AI what it answers: text, JSON and pictures. One that changes the
// extension's own document runs without a dialog, since the page can do no more than files.write and
// store.set let it; read-only mode refuses it.

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
)

// Tool is one tool of the manifest.
type Tool struct {
	Action      string            `json:"action,omitempty"`
	Title       string            `json:"title,omitempty"`
	Description string            `json:"description"`
	Fields      map[string]string `json:"fields,omitempty"` // what each of the action's fields means
	// Handler is "page" for a tool the background page answers; Input what it takes, Changes
	// "document" when it changes the extension's own document, Timeout its seconds (ToolTime's default).
	Handler string          `json:"handler,omitempty"`
	Input   json.RawMessage `json:"input,omitempty"`
	Changes string          `json:"changes,omitempty"`
	Timeout int             `json:"timeout,omitempty"`
}

const (
	// HandlerPage marks a tool the extension's background page answers.
	HandlerPage = "page"
	// ChangesDocument marks a page tool that changes the extension's own document.
	ChangesDocument = "document"
	// DefaultToolTime is how long a page has for an answer when its tool names no timeout.
	DefaultToolTime = 2 * time.Minute
)

// ToolSeparator joins an extension's id and a tool's name into the name an AI calls: "branches__list".
// Ids take no underscore, so the name splits back in one way.
const ToolSeparator = "__"

// ToolInfo is a tool as an AI sees it, with what the app needs to run it.
type ToolInfo struct {
	Name          string         `json:"name"` // <extension id>__<tool>
	Extension     string         `json:"extension"`
	ExtensionName string         `json:"extension_name"`
	Key           string         `json:"key"`
	Tool          string         `json:"tool"`
	Title         string         `json:"title"`
	Description   string         `json:"description"`
	Action        string         `json:"action"`
	Line          string         `json:"line"` // the action's command line, its fields in braces
	Changes       bool           `json:"changes"`
	Destructive   bool           `json:"destructive,omitempty"`
	Input         map[string]any `json:"input_schema"`
	// Page says the extension's background page answers it; Document that it changes the extension's
	// own document, without a dialog; Seconds how long the page has.
	Page     bool `json:"page,omitempty"`
	Document bool `json:"document,omitempty"`
	Seconds  int  `json:"seconds,omitempty"`
	// Problem is what kept that page from starting, when something did: the tool does not answer.
	Problem string `json:"problem,omitempty"`
}

// ToolsInOne is how many tools an extension could have up to version 2 of the contract. The schema says how many it can have
// now.
const ToolsInOne = 32

// toolProblems are the check's findings about tools.
func toolProblems(m *Manifest, add func(field, problem, fix string)) {
	if len(m.Tools) > ToolsInOne && m.Version < 3 {
		add("/tools", fmt.Sprintf("it has %d tools, and a forge that takes no version after 2 of the extension contract stops at %d", len(m.Tools), ToolsInOne), `write "forge_dash_extension": 3, so that an older forge says that it needs a newer one`)
	}
	for _, name := range sortedKeys(m.Tools) {
		t := m.Tools[name]
		at := pointer("/tools", name)
		if t.Handler == HandlerPage {
			pageToolProblems(m, t, at, add)
			continue
		}
		for field, given := range map[string]bool{"input": len(t.Input) > 0, "changes": t.Changes != "", "timeout": t.Timeout != 0} {
			if given {
				add(at+"/"+field, field+` goes with "handler": "page"`, "remove it: an action says itself what it takes and whether it changes something")
			}
		}
		if t.Action == "" {
			add(at+"/action", "it neither runs an action nor has a page that answers it", `add "action" with an action's name, or "handler": "page"`)
			continue
		}
		action, ok := m.Actions[t.Action]
		if !ok {
			add(at+"/action", fmt.Sprintf("there is no action %q in this extension", t.Action), "name one of its actions")
			continue
		}
		for _, field := range sortedKeys(t.Fields) {
			if _, ok := action.Fields[field]; !ok {
				add(pointer(at+"/fields", field), fmt.Sprintf("the action %q has no field %q", t.Action, field), "describe only the action's own fields")
			}
		}
		for _, field := range sortedKeys(action.Fields) {
			if _, ok := t.Fields[field]; !ok && action.Fields[field].Title == "" {
				add(at+"/fields", fmt.Sprintf("the field %q is not described for the AI", field), "say in a few words what it takes, in tools."+name+".fields")
			}
		}
	}
}

// pageToolProblems are the check's findings about a tool the background page answers.
func pageToolProblems(m *Manifest, t Tool, at string, add func(field, problem, fix string)) {
	if m.Background == "" {
		add(at+"/handler", "the background page answers it, and there is none", `add "background" with a page that calls forge.tools.handle`)
	}
	if t.Action != "" {
		add(at+"/action", `it has both "action" and "handler": "page"`, "keep one: the page can call act itself")
	}
	if len(t.Fields) > 0 {
		add(at+"/fields", "fields describe an action's fields", `describe what the page takes in "input"`)
	}
	if len(t.Input) == 0 {
		return
	}
	if _, problem := inputSchema(t.Input); problem != "" {
		add(at+"/input", problem, "use type, properties, required, additionalProperties, items, enum, const, pattern, the limits (minimum, maxLength, maxItems…), description and default")
	}
}

// annotations are the keywords of a tool's input that say something to the AI and check nothing.
var annotations = map[string]bool{"default": true, "examples": true}

// inputSchema reads a page tool's input schema: the keywords the app checks (validate.go), so what an AI
// is told and what is let through are the same thing.
func inputSchema(raw json.RawMessage) (*node, string) {
	var unknown string
	var look func(v any, schema bool)
	look = func(v any, schema bool) {
		object, ok := v.(map[string]any)
		if !ok {
			return
		}
		for _, key := range sortedKeys(object) {
			if !schema { // the names of properties, each a schema
				look(object[key], true)
				continue
			}
			if !knownKeywords[key] && !annotations[key] && unknown == "" {
				unknown = key
			}
			switch key {
			case "properties":
				look(object[key], false)
			case "items", "additionalProperties", "propertyNames":
				look(object[key], true)
			}
		}
	}
	value := decode(raw)
	look(value, true)
	if unknown != "" {
		return nil, fmt.Sprintf("the app does not check the keyword %q", unknown)
	}
	root, err := parseSchema(raw)
	if err != nil {
		return nil, "it does not read as a JSON Schema: " + err.Error()
	}
	if len(root.types) != 1 || root.types[0] != "object" {
		return nil, `its type must be "object"`
	}
	return root, ""
}

// checkInput says what is wrong with a call's input, or "".
func checkInput(t Tool, input map[string]any) string {
	if input == nil {
		input = map[string]any{}
	}
	if len(t.Input) == 0 {
		if len(input) > 0 {
			return "it takes no input"
		}
		return ""
	}
	schema, problem := inputSchema(t.Input)
	if problem != "" {
		return problem
	}
	raw, err := json.Marshal(input)
	if err != nil {
		return "the input is not JSON"
	}
	var problems []Problem
	schema.validate(decode(raw), "", &problems)
	said := make([]string, 0, 4)
	// A field the schema does not name is most often a mistake (color for fill): said, not dropped.
	if len(schema.AdditionalProperties) == 0 && len(schema.Properties) > 0 {
		for _, name := range sortedKeys(input) {
			if _, ok := schema.Properties[name]; !ok && len(said) < 3 {
				said = append(said, fmt.Sprintf("there is no field %s (it takes %s)", clipText(name, 60), strings.Join(sortedKeys(schema.Properties), ", ")))
			}
		}
	}
	if len(problems) == 0 && len(said) == 0 {
		return ""
	}
	for i, p := range problems {
		if len(said) >= 4 {
			said = append(said, fmt.Sprintf("and %d more", len(problems)-i))
			break
		}
		at := p.Field
		if at == "" {
			at = "the input"
		}
		said = append(said, at+": "+p.Problem)
	}
	return strings.Join(said, "; ")
}

// Tools are the tools of the extensions that are on for project, by name.
func (m *Manager) Tools(project string) []ToolInfo {
	var out []ToolInfo
	for _, e := range m.List(project).Extensions {
		if !e.On() || e.Manifest == nil {
			continue
		}
		for _, name := range sortedKeys(e.Manifest.Tools) {
			out = append(out, toolInfo(e, name))
		}
	}
	slices.SortFunc(out, func(a, b ToolInfo) int { return strings.Compare(a.Name, b.Name) })
	return out
}

func toolInfo(e Extension, name string) ToolInfo {
	t := e.Manifest.Tools[name]
	if t.Handler == HandlerPage {
		return pageToolInfo(e, name, t)
	}
	a := e.Manifest.Actions[t.Action]
	title := t.Title
	if title == "" {
		title = a.Title
	}
	line := strings.Join(a.Run, " ")
	if a.Stdin != "" {
		line += " < {" + a.Stdin + "}"
	}
	description := t.Description + "\n\nIt runs `" + line + "`"
	if a.Changes {
		description += ", only once the user confirms that exact line in the forge dashboard app; it answers that the user declined when they do not"
	} else {
		description += " and answers what it printed"
	}
	description += ". From the " + e.Name + " extension."
	properties := map[string]any{}
	required := []string{}
	for _, field := range sortedKeys(a.Fields) {
		f := a.Fields[field]
		about := t.Fields[field]
		if about == "" {
			about = f.Title
		}
		p := map[string]any{"type": "string", "description": about}
		switch {
		case field == a.Stdin:
			p["maxLength"] = MaxStdin
			if f.Pattern != "" {
				p["pattern"] = f.Pattern
			}
		case f.Pattern != "":
			p["pattern"] = f.Pattern
		default:
			p["pattern"] = DefaultFieldPattern
		}
		properties[field] = p
		required = append(required, field)
	}
	return ToolInfo{
		Name: e.ID + ToolSeparator + name, Extension: e.ID, ExtensionName: e.Name, Key: e.Key, Tool: name,
		Title: title, Description: description, Action: t.Action, Line: line, Changes: a.Changes, Destructive: a.Destructive,
		Input: map[string]any{"type": "object", "properties": properties, "required": required, "additionalProperties": false},
	}
}

// pageToolInfo is a tool the background page answers, as an AI sees it.
func pageToolInfo(e Extension, name string, t Tool) ToolInfo {
	title := t.Title
	if title == "" {
		title = strings.ToUpper(name[:1]) + strings.ReplaceAll(name[1:], "_", " ")
	}
	description := t.Description
	if t.Changes == ChangesDocument {
		description += "\n\nIt changes only the " + e.Name + " extension's own document, at once; the user can undo it."
	}
	input := map[string]any{"type": "object", "properties": map[string]any{}, "additionalProperties": false}
	if len(t.Input) > 0 {
		var given map[string]any
		if json.Unmarshal(t.Input, &given) == nil {
			input = given
		}
	}
	seconds := t.Timeout
	if seconds == 0 {
		seconds = int(DefaultToolTime / time.Second)
	}
	return ToolInfo{
		Name: e.ID + ToolSeparator + name, Extension: e.ID, ExtensionName: e.Name, Key: e.Key, Tool: name,
		Title: title, Description: description, Changes: t.Changes == ChangesDocument, Input: input,
		Page: true, Document: t.Changes == ChangesDocument, Seconds: seconds, Problem: e.stopped(),
	}
}

// stopped is what kept the extension's background page from starting, "" when nothing did.
func (e Extension) stopped() string {
	for _, p := range e.Runtime {
		if e.Manifest != nil && p.Method != "" && p.Method == e.Manifest.Background {
			return p.Problem
		}
	}
	return ""
}

// FindTool is the tool name among those on for project; ok is false when none has it.
func (m *Manager) FindTool(name, project string) (ToolInfo, bool) {
	for _, t := range m.Tools(project) {
		if t.Name == name {
			return t, true
		}
	}
	return ToolInfo{}, false
}

// PreparePageTool checks a call of a tool the background page answers: its input fits the tool's
// schema, and a change of the document is not asked for in read-only mode.
func (m *Manager) PreparePageTool(tool ToolInfo, project string, input map[string]any, readOnly bool) *CallError {
	e, ok := m.Find(tool.Key, project)
	if !ok || !e.On() || e.Manifest == nil {
		return ErrNoTool(tool.Name)
	}
	t, ok := e.Manifest.Tools[tool.Tool]
	if !ok || t.Handler != HandlerPage {
		return ErrNoTool(tool.Name)
	}
	if readOnly && t.Changes != "" {
		return callError(KindUnavailable, "the app is in read-only mode, which changes nothing: %s changes the document", tool.Name)
	}
	if problem := checkInput(t, input); problem != "" {
		return callError(KindInvalid, "%s", problem)
	}
	m.sawProject(e.Key, project, false)
	return nil
}

// ErrNoTool answers a call of a tool that no extension that is on offers for the project.
func ErrNoTool(name string) *CallError {
	return callError(KindUnavailable, "no extension that is on offers the tool %q here", name).
		at("/tools", "list the tools again: an extension may be off, changed, or of another project")
}

// PrepareTool finds the tool name among those on for project and checks its call as act checks a
// panel's: answers the tool and its action, ready to run (a read) or to ask for (a change).
func (m *Manager) PrepareTool(name, project string, fields map[string]any) (ToolInfo, Act, *CallError) {
	for _, t := range m.Tools(project) {
		if t.Name != name {
			continue
		}
		params, err := json.Marshal(map[string]any{"name": t.Action, "fields": fieldsOrEmpty(fields)})
		if err != nil {
			return ToolInfo{}, Act{}, callError(KindInvalid, "the fields are not JSON: %v", err)
		}
		act, cerr := m.PrepareAct(t.Key, project, params)
		if cerr != nil {
			return ToolInfo{}, Act{}, cerr
		}
		return t, act, nil
	}
	return ToolInfo{}, Act{}, ErrNoTool(name)
}

// ReadTool runs a tool whose action changes nothing, within the extension's limits on reads.
func (m *Manager) ReadTool(ctx context.Context, act Act) (ActResult, *CallError) {
	if act.Changes {
		return ActResult{}, callError(KindPermission, "%s changes something: the user confirms it in the app", act.Name)
	}
	return m.read(ctx, act)
}

// ToolCallRecord is one call of a live tool, for the extension's activity in the Extensions panel.
type ToolCallRecord struct {
	At      int64  `json:"at"` // epoch milliseconds
	Tool    string `json:"tool"`
	Title   string `json:"title"`
	By      string `json:"by,omitempty"`
	Changes bool   `json:"changes,omitempty"`
	Millis  int64  `json:"millis"`
	Problem string `json:"problem,omitempty"`
}

// maxCalls is how many calls are kept per extension.
const maxCalls = 100

// Called keeps a call of a live tool among the extension's latest. They are not commands of the app
// (nothing ran on the machine), so the command log has none of them.
func (m *Manager) Called(key string, call ToolCallRecord) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.calls == nil {
		m.calls = map[string][]ToolCallRecord{}
	}
	list := append([]ToolCallRecord{call}, m.calls[key]...)
	if len(list) > maxCalls {
		list = list[:maxCalls]
	}
	m.calls[key] = list
}

// Calls are the calls of the extension's live tools since the app started, newest first.
func (m *Manager) Calls(key string) []ToolCallRecord {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]ToolCallRecord{}, m.calls[key]...)
}

func fieldsOrEmpty(fields map[string]any) map[string]any {
	if fields == nil {
		return map[string]any{}
	}
	return fields
}
