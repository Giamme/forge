package extensions

// What makes an extension an app of its own (round 2 of the extensions plan, contracts 6 to 8 and 10):
// the capabilities its frames may use, its place on the area bar, its agents and chats, and the pieces
// it adds to the app's own panels. Each is declared in the manifest, checked here and part of what the
// user accepts on the consent card.

import (
	"fmt"
	"path"
	"slices"
	"strings"
)

// The capabilities (Contract 6): what a frame may use beyond drawing. None of them needs the app's
// token, so each only opens a limit of the sandbox the frame stays in.
const (
	CapWasm        = "wasm"
	CapWorkers     = "workers"
	CapThreads     = "threads"
	CapFullscreen  = "fullscreen"
	CapPointerLock = "pointer-lock"
	CapClipboard   = "clipboard"
	CapLargeFiles  = "large-files"
	CapOwnFiles    = "own-files"
	CapSound       = "sound"
)

// Can says whether the extension declares the capability.
func (m *Manifest) Can(capability string) bool {
	return m != nil && slices.Contains(m.Capabilities, capability)
}

// Sandbox is the sandbox its frames run in, as the CSP header and the page's iframe write it. Never
// allow-same-origin, allow-popups or allow-top-navigation, whatever the manifest says.
func Sandbox(m *Manifest) string {
	if m.Can(CapPointerLock) {
		return "allow-scripts allow-forms allow-pointer-lock"
	}
	return "allow-scripts allow-forms"
}

// App makes the extension an app of its own: an icon on the area bar, and a page laid out as it says.
type App struct {
	Title      string   `json:"title,omitempty"`
	Icon       string   `json:"icon"`
	Open       string   `json:"open"`
	Detail     []string `json:"detail,omitempty"`
	Drawer     []string `json:"drawer,omitempty"`
	DetailOpen bool     `json:"detail_open,omitempty"`
	// Opens are the kinds of files its page opens: the app offers it for them (Open in <title>).
	Opens []string `json:"opens,omitempty"`
}

// Agent is who answers in one of its chats: instructions, and skills that load for that chat only.
type Agent struct {
	Title  string   `json:"title"`
	About  string   `json:"about,omitempty"`
	File   string   `json:"file"`
	Skills []string `json:"skills,omitempty"`
}

// Chat is a chat of the extension's own: the app's chat panel, run as one of its agents, wired to its
// tools. It is a panel of the extension under its own id.
type Chat struct {
	ID       string   `json:"id"`
	Title    string   `json:"title"`
	Icon     string   `json:"icon,omitempty"`
	Agent    string   `json:"agent"`
	Tools    []string `json:"tools,omitempty"`
	Hello    string   `json:"hello,omitempty"`
	// Start and Hint are for where a chat begins before it is known who answers: what one would pick it for there ("Draw a
	// screen"), and what the empty composer then asks for.
	Start    string   `json:"start,omitempty"`
	Hint     string   `json:"hint,omitempty"`
	Starters []string `json:"starters,omitempty"`
}

// ChatTools are the tools the chat's AI may call: those it names, or every tool of the extension.
func (m *Manifest) ChatTools(id string) []string {
	for _, c := range m.Chats {
		if c.ID != id {
			continue
		}
		if len(c.Tools) > 0 {
			return c.Tools
		}
		return sortedKeys(m.Tools)
	}
	return nil
}

// Piece is something the extension adds to one of the app's own panels (Contract 10).
type Piece struct {
	ID     string            `json:"id"`
	Slot   string            `json:"slot"`
	Kind   string            `json:"kind"`
	Title  string            `json:"title"`
	Icon   string            `json:"icon,omitempty"`
	When   map[string]string `json:"when,omitempty"`
	Act    string            `json:"act,omitempty"`
	Fields map[string]string `json:"fields,omitempty"`
	Open   string            `json:"open,omitempty"`
	Page   string            `json:"page,omitempty"`
	Height int               `json:"height,omitempty"`
	// State: the background page says whether a key, a menu entry or a section shows, and what it says.
	State bool `json:"state,omitempty"`
}

// The kinds of piece.
const (
	PieceKey      = "key"
	PieceMenu     = "menu"
	PieceMark     = "mark"
	PieceSection  = "section"
	PieceProvider = "provider"
)

// Slot is a place in the app's own panels that takes pieces: the kinds it draws, and the context it
// gives them. The page draws the slots (workbench/slots.ts); a test holds the two lists together.
type Slot struct {
	Name    string   `json:"name"`
	Where   string   `json:"where"`
	Kinds   []string `json:"kinds"`
	Context []string `json:"context"`
}

// Slots are the places that take pieces.
var Slots = []Slot{
	{"app.header", "The page header, beside the search", []string{PieceKey}, []string{"project"}},
	{"runs.row", "A run's row in Runs", []string{PieceKey, PieceMenu, PieceMark}, runContext},
	{"run.header", "The strip at the top of a run's page", []string{PieceKey, PieceMenu, PieceMark}, runContext},
	{"run.sections", "The selected run's panel, below its own sections", []string{PieceSection}, runContext},
	{"task.row", "A task's row in Tasks", []string{PieceKey, PieceMenu, PieceMark}, taskContext},
	{"task.actions", "The Task controls panel", []string{PieceKey}, taskContext},
	{"needs-you.item", "An item in Needs you", []string{PieceKey, PieceMenu}, taskContext},
	{"finding.row", "A finding in Findings", []string{PieceKey, PieceMenu, PieceMark}, []string{"project", "finding", "title", "severity", "file", "status"}},
	{"project.row", "A project in Projects", []string{PieceKey, PieceMenu, PieceMark}, []string{"project"}},
	{"project.sections", "A project's page, below its own sections", []string{PieceSection}, []string{"project"}},
	{"diff.toolbar", "The toolbar of a diff", []string{PieceKey, PieceMenu}, []string{"project", "run", "task", "file"}},
	{"composer", "The composers of New run and of chats", []string{PieceProvider}, []string{"project"}},
}

var (
	runContext  = []string{"project", "run", "status", "branch", "base", "goal"}
	taskContext = []string{"project", "run", "task", "status"}
)

// SlotNamed is the slot with that name.
func SlotNamed(name string) (Slot, bool) {
	for _, s := range Slots {
		if s.Name == name {
			return s, true
		}
	}
	return Slot{}, false
}

type (
	adder   = func(field, problem, fix string)
	fileAsk = func(field, name, kind string)
)

// appProblems are the check's findings about `app` and the capabilities.
func appProblems(m *Manifest, panels map[string]bool, add adder, file fileAsk) {
	if m.Can(CapLargeFiles) && len(m.Permissions.Folders) == 0 && m.Permissions.Files == nil && !m.Can(CapOwnFiles) {
		add("/capabilities", "large-files lifts the limit of files.*, and no folder is asked for", "list the folders in permissions.folders, add own-files for files of its own, or remove large-files")
	}
	if m.Can(CapThreads) && !m.Can(CapWorkers) {
		add("/capabilities", "threads shares memory with workers, and the page may start none", "add workers, or remove threads")
	}
	if m.App == nil {
		return
	}
	a := *m.App
	if strings.HasSuffix(a.Icon, ".svg") {
		file("/app/icon", a.Icon, "the icon")
	}
	for i, kind := range a.Opens {
		if !slices.Contains(m.Permissions.Files.all(), kind) {
			add(pointer("/app/opens", i), fmt.Sprintf("it opens .%s files and may not read them", kind), "add the kind to read or write in permissions.files")
		}
	}
	if !panels[a.Open] {
		add("/app/open", fmt.Sprintf("there is no panel %q in this extension", a.Open), "name one of its panels' ids")
	} else {
		for _, p := range m.Panels {
			if p.ID == a.Open && p.Role != "main" {
				add("/app/open", fmt.Sprintf("the panel %q is not the page's main one", a.Open), `give it "role": "main"`)
			}
			if p.ID == a.Open && p.Scope != "" {
				add("/app/open", fmt.Sprintf("the panel %q is a tab of each %s page", a.Open, p.Scope), "open a panel with no scope")
			}
		}
	}
	for i, id := range a.Detail {
		if !panels[id] && !m.hasChat(id) {
			add(pointer("/app/detail", i), fmt.Sprintf("there is no panel or chat %q in this extension", id), "name one of its panels or chats")
		}
	}
	for i, id := range a.Drawer {
		if !panels[id] {
			add(pointer("/app/drawer", i), fmt.Sprintf("there is no panel %q in this extension", id), "name one of its panels")
		}
		if slices.Contains(a.Detail, id) {
			add(pointer("/app/drawer", i), fmt.Sprintf("%q is in the detail pane too", id), "put it in one of the two")
		}
	}
}

func (m *Manifest) hasChat(id string) bool {
	return slices.ContainsFunc(m.Chats, func(c Chat) bool { return c.ID == id })
}

// MaxAgentFile is the largest instructions file an agent may have.
const MaxAgentFile = 64 << 10

// agentProblems are the check's findings about agents and chats.
func agentProblems(m *Manifest, ask asker, panels map[string]bool, add adder, file fileAsk) {
	used := map[string]bool{}
	for i, c := range m.Chats {
		at := pointer("/chats", i)
		if panels[c.ID] {
			add(at+"/id", fmt.Sprintf("a panel has the id %q too", c.ID), "a chat is a panel of the extension: give it an id of its own")
		}
		for j := 0; j < i; j++ {
			if m.Chats[j].ID == c.ID {
				add(at+"/id", fmt.Sprintf("another chat has the id %q", c.ID), "give each chat its own id")
			}
		}
		if _, ok := m.Agents[c.Agent]; !ok {
			add(at+"/agent", fmt.Sprintf("there is no agent %q in this extension", c.Agent), "name one of its agents")
		}
		used[c.Agent] = true
		for j, name := range c.Tools {
			if _, ok := m.Tools[name]; !ok {
				add(pointer(at+"/tools", j), fmt.Sprintf("there is no tool %q in this extension", name), "name one of its tools")
			}
		}
	}
	for _, name := range sortedKeys(m.Agents) {
		a := m.Agents[name]
		at := pointer("/agents", name)
		file(at+"/file", a.File, "the instructions")
		if problem := ask(question{name: a.File, limit: MaxAgentFile}); problem != "" {
			add(at+"/file", "the instructions are "+problem, "shorten them: what an agent rarely needs goes in a skill")
		}
		for i, folder := range a.Skills {
			if problem := ask(question{name: path.Join(folder, "SKILL.md")}); problem != "" {
				add(pointer(at+"/skills", i), fmt.Sprintf("the skill folder %q has no SKILL.md", folder), "a skill is a folder with SKILL.md in it")
			}
		}
		if !used[name] {
			add(at, "no chat uses it", `name it in a chat's "agent", or remove it`)
		}
	}
}

// pieceProblems are the check's findings about pieces.
func pieceProblems(m *Manifest, panels map[string]bool, add adder, file fileAsk) {
	seen := map[string]bool{}
	for i, p := range m.Pieces {
		at := pointer("/pieces", i)
		if seen[p.ID] {
			add(at+"/id", fmt.Sprintf("another piece has the id %q", p.ID), "give each piece its own id")
		}
		seen[p.ID] = true
		slot, ok := SlotNamed(p.Slot)
		if !ok {
			continue // the schema has said so
		}
		if !slices.Contains(slot.Kinds, p.Kind) {
			add(at+"/kind", fmt.Sprintf("%s takes no %s", p.Slot, p.Kind), "it takes "+strings.Join(slot.Kinds, ", "))
		}
		for _, name := range sortedKeys(p.When) {
			if !slices.Contains(slot.Context, name) {
				add(pointer(at+"/when", name), fmt.Sprintf("%s gives no %q", p.Slot, name), "it gives "+strings.Join(slot.Context, ", "))
			}
		}
		does := 0
		if p.Act != "" {
			does++
		}
		if p.Open != "" {
			does++
		}
		switch p.Kind {
		case PieceKey, PieceMenu:
			if does != 1 {
				add(at, "a key or a menu entry does one thing", `give it "act" with an action's name, or "open" with a panel's or chat's id`)
			}
		case PieceProvider:
			if p.Open == "" || p.Act != "" {
				add(at, "a provider opens a panel to pick something in", `give it "open" with a panel's id`)
			}
		case PieceSection:
			if p.Page == "" {
				add(at+"/page", "a section shows a page", `give it "page" with an HTML file`)
			}
		case PieceMark:
			if m.Background == "" {
				add(at, "a mark's state comes from the background page, and there is none", `add "background" with a page that answers piece.state`)
			}
		}
		if p.State {
			if p.Kind == PieceMark || p.Kind == PieceProvider {
				add(at+"/state", fmt.Sprintf("a %s takes no state", p.Kind), "a mark always asks the background page, and a provider never does: remove it")
			} else if m.Background == "" {
				add(at+"/state", "its state comes from the background page, and there is none", `add "background" with a page that answers piece.state`)
			}
		}
		if p.Page != "" {
			if p.Kind != PieceSection {
				add(at+"/page", "only a section shows a page", "remove it")
			}
			file(at+"/page", p.Page, "the page")
		}
		if p.Kind == PieceMark || p.Kind == PieceSection {
			if does > 0 && p.Kind == PieceSection {
				add(at, "a section does nothing when pressed: its page does", "remove act and open")
			}
		}
		if p.Open != "" && !panels[p.Open] && !m.hasChat(p.Open) {
			add(at+"/open", fmt.Sprintf("there is no panel or chat %q in this extension", p.Open), "name one of its panels or chats")
		}
		if p.Act == "" {
			if len(p.Fields) > 0 {
				add(at+"/fields", `fields go with "act"`, "")
			}
			continue
		}
		action, ok := m.Actions[p.Act]
		if !ok {
			add(at+"/act", fmt.Sprintf("there is no action %q in this extension", p.Act), "name one of its actions")
			continue
		}
		for _, name := range sortedKeys(p.Fields) {
			if _, ok := action.Fields[name]; !ok {
				add(pointer(at+"/fields", name), fmt.Sprintf("the action %q has no field %q", p.Act, name), "")
				continue
			}
			for _, match := range placeholder.FindAllStringSubmatch(p.Fields[name], -1) {
				key, ok := strings.CutPrefix(match[1], "context.")
				if !ok || !slices.Contains(slot.Context, key) {
					add(pointer(at+"/fields", name), fmt.Sprintf("{%s} is nothing %s gives", match[1], p.Slot),
						"write {context.<name>} with one of "+strings.Join(slot.Context, ", "))
				}
			}
		}
		for _, name := range sortedKeys(action.Fields) {
			if _, ok := p.Fields[name]; !ok {
				add(at+"/fields", fmt.Sprintf("the action's field %q is not filled", name), "a piece fills every field of its action, from literals or {context.<name>}")
			}
		}
	}
}
