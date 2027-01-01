package extensions

import (
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"testing/fstest"
)

// tasksManifest is an extension with tools that only look, draw, show the person something, and run a program.
func tasksManifest(id, more string) []byte {
	return []byte(`{"forge_dash_extension": 1, "id": "` + id + `", "name": "` + strings.ToUpper(id) + `", "about": "Maps.", "background": "index.html",
		"panels": [{"id": "main", "title": "Main", "page": "index.html"}], "permissions": {"programs": ["gh"], "folders": ["maps"]},
		"actions": {"send": {"title": "Send", "run": ["gh", "api", "user"], "changes": true}},
		"tools": {"look": {"handler": "page", "description": "Looks."}, "draw": {"handler": "page", "description": "Draws.", "changes": "document"},
			"show": {"handler": "page", "description": "Shows."}, "send": {"action": "send", "description": "Sends."}}` + more + `}`)
}

func TestATaskGetsTheToolsThatNeedNobodysYes(t *testing.T) {
	config := t.TempDir()
	builtIn := fstest.MapFS{}
	for id, more := range map[string]string{"town": `, "skills": ["how"]`, "sea": `, "tasks": ["look"]`, "off": ""} {
		builtIn[id+"/"+ManifestName] = &fstest.MapFile{Data: tasksManifest(id, more)}
		builtIn[id+"/index.html"] = &fstest.MapFile{Data: []byte("<!doctype html>")}
		builtIn[id+"/how/SKILL.md"] = &fstest.MapFile{Data: []byte("---\nname: how\ndescription: Draw a map. Use when somebody is lost.\n---\n")}
	}
	m, _ := Open(Options{Dir: filepath.Join(config, "extensions"), Consent: filepath.Join(config, "extensions.json"), BuiltIn: builtIn})
	for _, e := range m.List("").Extensions {
		if e.ID != "off" {
			if _, err := m.Allow(e.Key, "", e.Digest); err != nil {
				t.Fatal(err)
			}
		}
	}
	got := map[string][]string{}
	for _, e := range m.ForTasks("") {
		names := []string{}
		for _, tool := range e.Tools {
			names = append(names, tool.Name)
		}
		got[e.ID] = names
		if !reflect.DeepEqual(e.Folders, []string{"maps"}) || (e.Skill != nil) != (e.ID == "town") {
			t.Errorf("%+v", e)
		}
		if e.Skill != nil && (e.Skill.Name != "how" || filepath.Base(e.Skill.Path) != "how" || e.When != "Use when somebody is lost.") {
			t.Errorf("the skill of %s: %+v, %q", e.ID, e.Skill, e.When)
		}
	}
	if want := map[string][]string{"town": {"town__draw", "town__look"}, "sea": {"sea__look"}}; !reflect.DeepEqual(got, want) {
		t.Errorf("a task gets %v", got)
	}
}

func TestTheCheckRefusesToolsForTasksThatAskThePerson(t *testing.T) {
	dir := fstest.MapFS{"index.html": {Data: []byte("x")}, ManifestName: {Data: tasksManifest("town", `, "tasks": ["look", "send", "fly"]`)}}
	_, problems := Check(dir, ".")
	said := ""
	for _, p := range problems {
		said += p.String() + "\n"
	}
	if !strings.Contains(said, `/tasks/1: the tool "send" runs an action`) || !strings.Contains(said, `/tasks/2: there is no tool "fly"`) || strings.Contains(said, "/tasks/0") {
		t.Errorf("the check says:\n%s", said)
	}
}

// What a task can do with those that come with the app: look at everything, draw in its own copy, and put nothing on GitHub.
func TestWhatATaskGetsOfTheAppsOwnExtensions(t *testing.T) {
	config := t.TempDir()
	m, _ := Open(Options{Dir: filepath.Join(config, "extensions"), Consent: filepath.Join(config, "extensions.json"), BuiltIn: BuiltInFS()})
	for _, e := range m.List("").Extensions {
		if _, err := m.Allow(e.Key, "", e.Digest); err != nil {
			t.Fatal(err)
		}
	}
	tools := map[string]bool{}
	list := m.ForTasks("")
	for _, e := range list {
		if e.Skill == nil {
			t.Errorf("%s brings a task no skill", e.ID)
		}
		for _, tool := range e.Tools {
			tools[tool.Name] = true
		}
	}
	if len(list) != 5 || !tools["design__write"] || !tools["svg__draw"] || !tools["architecture__check"] || !tools["github__read"] || !tools["ci__why"] {
		t.Errorf("a task gets %v", tools)
	}
	for _, name := range []string{"design__show", "design__hand_off", "github__comment", "github__draft_issue", "ci__rerun_all", "architecture__present", "svg__selection"} {
		if tools[name] {
			t.Errorf("a task gets %s", name)
		}
	}
}
