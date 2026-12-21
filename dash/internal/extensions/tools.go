package extensions

// Tools for AIs (X26): an extension offers some of its actions to the AI in a harness session, which
// calls them through `forge dash mcp` or `forge dash ext call`. A tool is only a name, a description
// for the model and the action it runs: the action's permissions, patterns and limits hold as for a
// panel's call, a read runs at once, and a change asks the user first in the app with its exact line.
// What an extension offers AIs is part of what the user accepts on its card.

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
)

// Tool is one tool of the manifest.
type Tool struct {
	Action      string            `json:"action"`
	Title       string            `json:"title,omitempty"`
	Description string            `json:"description"`
	Fields      map[string]string `json:"fields,omitempty"` // what each of the action's fields means
}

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
}

// toolProblems are the check's findings about tools.
func toolProblems(m *Manifest, add func(field, problem, fix string)) {
	for _, name := range sortedKeys(m.Tools) {
		t := m.Tools[name]
		at := pointer("/tools", name)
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

func fieldsOrEmpty(fields map[string]any) map[string]any {
	if fields == nil {
		return map[string]any{}
	}
	return fields
}
