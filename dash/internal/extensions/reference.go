package extensions

import (
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"sort"
	"strings"
)

// ReferenceStart and ReferenceEnd fence the part of docs/extensions.md that Reference writes: the
// manifest's fields from schema.json, the bridge's methods and events from api.json and the kit's parts
// from kit/components.json. A test holds the guide to them (UPDATE_DOCS=1 writes it), so the reference
// cannot drift from the code.
const (
	ReferenceStart = "<!-- reference: written from dash/internal/extensions/schema.json, api.json and kit/components.json; UPDATE_DOCS=1 go test ./internal/extensions rewrites it -->"
	ReferenceEnd   = "<!-- end of the written reference -->"
)

type schemaNode struct {
	Description          string                 `json:"description"`
	Type                 any                    `json:"type"`
	Const                any                    `json:"const"`
	Enum                 []any                  `json:"enum"`
	Pattern              string                 `json:"pattern"`
	MinLength            *int                   `json:"minLength"`
	MaxLength            *int                   `json:"maxLength"`
	Minimum              *float64               `json:"minimum"`
	Maximum              *float64               `json:"maximum"`
	MaxItems             *int                   `json:"maxItems"`
	MaxProperties        *int                   `json:"maxProperties"`
	Required             []string               `json:"required"`
	Properties           map[string]*schemaNode `json:"properties"`
	Items                *schemaNode            `json:"items"`
	AdditionalProperties json.RawMessage        `json:"additionalProperties"`
	OneOf                []*schemaNode          `json:"oneOf"`
	AnyOf                []*schemaNode          `json:"anyOf"`
}

// Reference is the written part of the guide, fences included.
func Reference() string {
	var root schemaNode
	if err := json.Unmarshal(SchemaJSON, &root); err != nil {
		panic(err) // the embedded schema is held to parse by the check's own tests
	}
	var b strings.Builder
	b.WriteString(ReferenceStart + "\n\n")
	b.WriteString("### The manifest's fields\n\n")
	b.WriteString("Every field of `forge-extension.json`. A field not listed here is a problem, not a warning. `[]` is each item of a list, `{name}` each entry of an object.\n\n")
	b.WriteString("| Field | Type | Needed | Rule | What it is |\n|---|---|---|---|---|\n")
	walkSchema(&b, "", &root, true)
	b.WriteString("\n### The slots\n\n")
	b.WriteString("Where a piece may show, the kinds each place takes, and the context it gives: what `when` tests, what `{context.<name>}` fills in an action's field, and what the extension's pages are given. Every value is a text, empty when the place has none. \n\n")
	b.WriteString("- `project`: the project's root folder. `run`: a run's key, and `task`: a task's id, as `runs.list` and `runs.get` give them, or the path of a part of one that was split: `cart/cart-code`.\n")
	b.WriteString("- `status`: of a run, `running`, `needs-you`, `planned`, `failed`, `finished` or `stopped`; of a task, forge's word for it, such as `RUNNING` or `MERGED`, `SPLITTING` while a planner reads it to split it, and `AWAITING` while it waits for the work of another task; of an item in Needs you, `NEEDS_INPUT`, `NEEDS_DECISION`, `EXTERNAL` or `APPROVAL` (a plan, which has no task); of a finding, `open`, `to-file`, `filed`, `fixed`, `dismissed` and the like.\n")
	b.WriteString("- `branch`: the branch a run's work lands on (`forge/<run id>-integration`). `base`: the branch the repository was on when the run started.\n")
	b.WriteString("- `finding`: a finding's fingerprint. `file`: where a finding is, as `path:line`, or the file a diff shows.\n\n")
	b.WriteString("| Slot | Where it is | Takes | Gives |\n|---|---|---|---|\n")
	for _, s := range Slots {
		fmt.Fprintf(&b, "| `%s` | %s | %s | %s |\n", s.Name, s.Where, strings.Join(s.Kinds, ", "), "`"+strings.Join(s.Context, "`, `")+"`")
	}
	var api struct {
		Methods []MethodDef `json:"methods"`
		Events  []struct {
			Name       string `json:"name"`
			Permission string `json:"permission"`
			About      string `json:"about"`
		} `json:"events"`
		Requests []struct {
			Name  string `json:"name"`
			About string `json:"about"`
		} `json:"requests"`
		Errors map[string]int `json:"errors"`
		Limits map[string]int `json:"limits"`
	}
	if err := json.Unmarshal(apiJSON, &api); err != nil {
		panic(err)
	}
	b.WriteString("\n### The bridge's methods\n\n")
	b.WriteString("`forge.call(method, params)` in the kit, or the kit's helpers. \"After a click\" means the user's own click or key in the frame just before: a page that was just opened has the keyboard, but nobody has clicked in it yet. What they pick of yours in the app counts too: an entry of your menu, your key in the header, your command, and their yes to a question that you asked after a click.\n\n")
	b.WriteString("| Method | Permission | Answered by | What it does |\n|---|---|---|---|\n")
	for _, m := range api.Methods {
		perm := m.Permission
		if perm == "" {
			perm = "none"
		}
		if m.Click {
			perm += ", after a click"
		}
		about := m.About
		if m.Later != "" {
			about += " (comes later: " + m.Later + ")"
		}
		fmt.Fprintf(&b, "| `%s` | %s | %s | %s |\n", m.Name, perm, map[string]string{"page": "the page", "broker": "the app's server"}[m.Answers], cell(about))
	}
	b.WriteString("\n### The bridge's events\n\n| Event | Permission | What it carries |\n|---|---|---|\n")
	for _, e := range api.Events {
		perm := e.Permission
		if perm == "" {
			perm = "none"
		}
		fmt.Fprintf(&b, "| `%s` | %s | %s |\n", e.Name, perm, cell(e.About))
	}
	b.WriteString("\n### What the app asks of a page\n\n")
	b.WriteString("Requests the app sends the background page over the same port. `forge.tools.handle` and `forge.pieces.handle` answer them.\n\n")
	b.WriteString("| Request | What it asks |\n|---|---|\n")
	for _, r := range api.Requests {
		fmt.Fprintf(&b, "| `%s` | %s |\n", r.Name, cell(r.About))
	}
	writeKit(&b)
	b.WriteString("\n### Errors and limits\n\n")
	kinds := make([]string, 0, len(api.Errors))
	for k := range api.Errors {
		kinds = append(kinds, k)
	}
	sort.Strings(kinds)
	b.WriteString("A refused call answers a JSON-RPC error whose `data.kind` is one of: ")
	for i, k := range kinds {
		if i > 0 {
			b.WriteString(", ")
		}
		fmt.Fprintf(&b, "`%s` (%d)", k, api.Errors[k])
	}
	b.WriteString(".\n\n")
	limits := make([]string, 0, len(api.Limits))
	for k := range api.Limits {
		limits = append(limits, k)
	}
	sort.Strings(limits)
	b.WriteString("What a page sends, what it keeps, and how many calls wait at once. What the app answers has the limit of its method, named with it above.\n\n")
	b.WriteString("| Limit | Value |\n|---|---|\n")
	for _, k := range limits {
		fmt.Fprintf(&b, "| %s | %s |\n", k, quantity(k, api.Limits[k]))
	}
	b.WriteString("\n" + ReferenceEnd)
	return b.String()
}

// writeKit writes the kit's elements, layout classes and modules.
func writeKit(b *strings.Builder) {
	var kit struct {
		Components []struct {
			Tag        string            `json:"tag"`
			About      string            `json:"about"`
			Attributes map[string]string `json:"attributes"`
			Properties map[string]string `json:"properties"`
			Events     map[string]string `json:"events"`
			Methods    map[string]string `json:"methods"`
		} `json:"components"`
		Classes []struct {
			Class string `json:"class"`
			About string `json:"about"`
		} `json:"classes"`
		Modules []struct {
			File  string `json:"file"`
			About string `json:"about"`
		} `json:"modules"`
		Attributes map[string]string `json:"attributes"`
	}
	if err := json.Unmarshal(componentsJSON, &kit); err != nil {
		panic(err)
	}
	b.WriteString("\n### The kit's elements\n\n")
	b.WriteString("What a page writes once it imports `~kit/forge-kit.js`. An attribute stands in the HTML; a property (`el.items = […]`) and a method are for a script. An event's value is in `event.detail`.\n\n")
	b.WriteString("| Element | What it is | Attributes | From a script | Events |\n|---|---|---|---|---|\n")
	for _, c := range kit.Components {
		script := strings.Trim(listed(c.Properties)+"; "+listed(c.Methods), "; ")
		fmt.Fprintf(b, "| `%s` | %s | %s | %s | %s |\n", c.Tag, cell(c.About), cell(listed(c.Attributes)), cell(script), cell(listed(c.Events)))
	}
	b.WriteString("\n| On any element | What it does |\n|---|---|\n")
	for _, name := range sortedNames(kit.Attributes) {
		fmt.Fprintf(b, "| `%s` | %s |\n", name, cell(kit.Attributes[name]))
	}
	b.WriteString("\n### The kit's classes and modules\n\n| Class | What it lays out |\n|---|---|\n")
	for _, c := range kit.Classes {
		fmt.Fprintf(b, "| `.%s` | %s |\n", c.Class, cell(c.About))
	}
	b.WriteString("\n| Module | What it has |\n|---|---|\n")
	for _, m := range kit.Modules {
		fmt.Fprintf(b, "| `~kit/%s` | %s |\n", m.File, cell(m.About))
	}
}

// listed writes a table of names and what each is as one line: `name`: about; `name`: about.
func listed(parts map[string]string) string {
	out := make([]string, 0, len(parts))
	for _, name := range sortedNames(parts) {
		out = append(out, "`"+name+"`: "+parts[name])
	}
	return strings.Join(out, "; ")
}

func sortedNames(parts map[string]string) []string {
	return slices.Sorted(maps.Keys(parts))
}

func walkSchema(b *strings.Builder, path string, n *schemaNode, needed bool) {
	if path != "" && path != "$schema" {
		fmt.Fprintf(b, "| `%s` | %s | %s | %s | %s |\n", path, typeOf(n), map[bool]string{true: "yes"}[needed], cell(ruleOf(n)), cell(n.Description))
	}
	required := map[string]bool{}
	for _, r := range n.Required {
		required[r] = true
	}
	names := make([]string, 0, len(n.Properties))
	for name := range n.Properties {
		names = append(names, name)
	}
	if path == "" {
		// The manifest's own order: the schema's, as a person reads a manifest top down.
		names = manifestOrder(names)
	} else {
		sort.Strings(names)
	}
	for _, name := range names {
		child := path + "." + name
		if path == "" {
			child = name
		}
		walkSchema(b, child, n.Properties[name], required[name])
	}
	if n.Items != nil && (len(n.Items.Properties) > 0 || n.Items.Items != nil) {
		walkSchema(b, path+"[]", n.Items, false)
	}
	if len(n.AdditionalProperties) > 0 && n.AdditionalProperties[0] == '{' {
		var extra schemaNode
		if json.Unmarshal(n.AdditionalProperties, &extra) == nil && (len(extra.Properties) > 0 || extra.Items != nil || len(extra.OneOf) > 0) {
			walkSchema(b, path+".{name}", &extra, false)
		}
	}
	for _, alt := range append(append([]*schemaNode{}, n.OneOf...), n.AnyOf...) {
		if len(alt.Properties) > 0 {
			for _, name := range sortedNodes(alt.Properties) {
				walkSchema(b, path+"."+name, alt.Properties[name], false)
			}
		}
	}
}

var manifestFields = []string{"$schema", "forge_dash_extension", "id", "name", "about", "version", "app", "panels", "commands", "layouts", "pieces", "background", "settings", "permissions", "capabilities", "actions", "tools", "agents", "chats", "secrets", "on", "skills", "planning", "tasks", "models", "local"}

func manifestOrder(names []string) []string {
	rank := map[string]int{}
	for i, n := range manifestFields {
		rank[n] = i + 1
	}
	sort.SliceStable(names, func(i, j int) bool {
		ri, rj := rank[names[i]], rank[names[j]]
		if ri == 0 {
			ri = 1000
		}
		if rj == 0 {
			rj = 1000
		}
		if ri != rj {
			return ri < rj
		}
		return names[i] < names[j]
	})
	return names
}

func sortedNodes(m map[string]*schemaNode) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func typeOf(n *schemaNode) string {
	if n.Const != nil {
		return "constant"
	}
	var kinds []string
	switch t := n.Type.(type) {
	case string:
		kinds = []string{t}
	case []any:
		for _, k := range t {
			kinds = append(kinds, fmt.Sprint(k))
		}
	}
	for _, alt := range append(append([]*schemaNode{}, n.OneOf...), n.AnyOf...) {
		if s, ok := alt.Type.(string); ok {
			kinds = append(kinds, s)
		} else if alt.Const != nil {
			kinds = append(kinds, fmt.Sprintf("%v", alt.Const))
		}
	}
	if len(kinds) == 0 && len(n.Enum) > 0 {
		return "one of the values"
	}
	seen, out := map[string]bool{}, []string{}
	for _, k := range kinds {
		if k == "array" && n.Items != nil {
			if s, ok := n.Items.Type.(string); ok && s != "object" {
				k = "list of " + s
			} else {
				k = "list"
			}
		}
		if !seen[k] {
			seen[k] = true
			out = append(out, k)
		}
	}
	return strings.Join(out, " or ")
}

func ruleOf(n *schemaNode) string {
	var parts []string
	if n.Const != nil {
		parts = append(parts, fmt.Sprintf("`%v`", n.Const))
	}
	if len(n.Enum) > 0 {
		vals := make([]string, len(n.Enum))
		for i, v := range n.Enum {
			vals[i] = fmt.Sprintf("`%v`", v)
		}
		parts = append(parts, strings.Join(vals, ", "))
	}
	if n.Items != nil && len(n.Items.Enum) > 0 {
		vals := make([]string, len(n.Items.Enum))
		for i, v := range n.Items.Enum {
			vals[i] = fmt.Sprintf("`%v`", v)
		}
		parts = append(parts, "each "+strings.Join(vals, ", "))
	}
	if n.Pattern != "" {
		parts = append(parts, "`"+n.Pattern+"`")
	} else if n.Items != nil && n.Items.Pattern != "" {
		parts = append(parts, "each `"+n.Items.Pattern+"`")
	}
	if n.MinLength != nil && *n.MinLength == 1 {
		parts = append(parts, "not empty")
	} else if n.MinLength != nil && *n.MinLength > 1 {
		parts = append(parts, fmt.Sprintf("at least %d characters", *n.MinLength))
	}
	if n.MaxLength != nil {
		parts = append(parts, fmt.Sprintf("at most %d characters", *n.MaxLength))
	}
	if n.Minimum != nil {
		parts = append(parts, fmt.Sprintf("from %g", *n.Minimum))
	}
	if n.Maximum != nil {
		parts = append(parts, fmt.Sprintf("up to %g", *n.Maximum))
	}
	if n.MaxItems != nil {
		parts = append(parts, fmt.Sprintf("at most %d", *n.MaxItems))
	}
	if n.MaxProperties != nil {
		parts = append(parts, fmt.Sprintf("at most %d", *n.MaxProperties))
	}
	for _, alt := range append(append([]*schemaNode{}, n.OneOf...), n.AnyOf...) {
		if len(alt.Enum) > 0 {
			vals := make([]string, len(alt.Enum))
			for i, v := range alt.Enum {
				vals[i] = fmt.Sprintf("`%v`", v)
			}
			parts = append(parts, strings.Join(vals, ", "))
		}
	}
	return strings.Join(parts, "; ")
}

// cell is text fit for one cell of a Markdown table.
func cell(s string) string {
	s = strings.Join(strings.Fields(s), " ")
	s = strings.ReplaceAll(s, "|", "\\|")
	s = strings.ReplaceAll(s, "<", "&lt;")
	return s
}

func quantity(name string, v int) string {
	switch name {
	case "calls":
		return fmt.Sprintf("%d calls at once per extension", v)
	case "depth":
		return fmt.Sprintf("parameters nest %d levels deep", v)
	}
	switch {
	case v >= 1<<20 && v%(1<<20) == 0:
		return fmt.Sprintf("%d MB", v>>20)
	case v >= 1<<10 && v%(1<<10) == 0:
		return fmt.Sprintf("%d KB", v>>10)
	}
	return fmt.Sprint(v)
}
