package extensions

// What a task of a run gets of an extension, when the plan says that it uses one: its skill, and of its tools those that need
// nobody's yes. Forge's core asks with `forge dash ext list --for-tasks --json` as it plans, keeps the answer with the plan,
// and starts `forge dash mcp` for the task's agent (scripts/forge_extensions.py).

import (
	"path/filepath"
	"slices"
)

// ForTasks is an extension as a task of a run can use it.
type ForTasks struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	About string `json:"about,omitempty"`
	When  string `json:"when,omitempty"`
	// Folders are those of the project that hold its documents: a goal that names a file in one goes with it.
	Folders []string   `json:"folders,omitempty"`
	Skill   *TaskSkill `json:"skill,omitempty"`
	Tools   []TaskTool `json:"tools"`
}

// TaskSkill is the folder of the skill that it brings.
type TaskSkill struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

// TaskTool is one of its tools, as a tools server announces it.
type TaskTool struct {
	Name        string         `json:"name"`
	Title       string         `json:"title"`
	Description string         `json:"description"`
	Input       map[string]any `json:"input"`
}

// forThePerson are tools that put something before the person or ask them, by the names that extensions give them. Nobody
// sits in front of a task, so one that names no tools for tasks gives all but these.
var forThePerson = []string{"ask", "selection", "show", "tell"}

// taskTools are the tools that a task's agent gets, by their names in the manifest. A tool that runs an action of the
// extension asks the person each time, so none of those is among them.
func (m *Manifest) taskTools() []string {
	if len(m.Tasks) > 0 {
		return m.Tasks
	}
	var out []string
	for _, name := range sortedKeys(m.Tools) {
		if m.Tools[name].Handler == HandlerPage && !slices.Contains(forThePerson, name) {
			out = append(out, name)
		}
	}
	return out
}

// ForTasks are the extensions that are on in project and have something for a task's agent. One that the project itself
// carries is left out: the person allowed it in this folder, and a task works in another copy of the project.
func (m *Manager) ForTasks(project string) []ForTasks {
	out := []ForTasks{}
	for _, e := range m.List(project).Extensions {
		if !e.On() || e.Manifest == nil || e.ID == "" || e.Project != "" {
			continue
		}
		one := ForTasks{ID: e.ID, Name: e.Name, About: shortAbout(e.About), When: e.when(), Folders: e.Manifest.Permissions.Folders, Tools: []TaskTool{}}
		if a := e.Manifest.App; a != nil && a.Title != "" {
			one.Name = a.Title
		}
		if brought, err := m.Skills(e.Key, project); err == nil && len(brought.Folders) > 0 {
			one.Skill = &TaskSkill{Name: filepath.Base(brought.Folders[0]), Path: brought.Folders[0]}
		}
		for _, name := range e.Manifest.taskTools() {
			t := toolInfo(e, name)
			one.Tools = append(one.Tools, TaskTool{Name: t.Name, Title: t.Title, Description: t.Description, Input: t.Input})
		}
		if one.Skill != nil || len(one.Tools) > 0 {
			out = append(out, one)
		}
	}
	return out
}
