package extensions

import (
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"testing/fstest"
)

// planningManifest is an extension with a chat of its own and two tools, one of which reads; planning is what forge may ask it.
func planningManifest(id, more string) []byte {
	return []byte(`{"forge_dash_extension": 1, "id": "` + id + `", "name": "` + strings.ToUpper(id) + `", "about": "Maps of the ` + id + `: with its roads. More of it.", "background": "index.html",
		"panels": [{"id": "main", "title": "Main", "page": "index.html"}],
		"tools": {"look": {"handler": "page", "description": "Looks."}, "draw": {"handler": "page", "description": "Draws.", "changes": "document"}},
		"agents": {"mapper": {"title": "Mapper", "about": "Draws maps", "file": "mapper.md"}},
		"chats": [{"id": "map", "title": "Map it", "agent": "mapper"}]` + more + `}`)
}

// Whoever plans hears what each extension is for in its own words, those that are on first. What nobody has read and allowed
// is left out, but for the app's own.
func TestWhoeverPlansIsToldWhatEachExtensionIsFor(t *testing.T) {
	config := t.TempDir()
	files := func(id, more string) fstest.MapFS {
		return fstest.MapFS{
			id + "/" + ManifestName: {Data: planningManifest(id, more)},
			id + "/index.html":      {Data: []byte("<!doctype html>")},
			id + "/mapper.md":       {Data: []byte("You draw maps.")},
			id + "/how/SKILL.md":    {Data: []byte("---\r\nname: how\r\ndescription: Draw a map. Use when somebody is lost. Not for rooms.\r\n---\r\n")},
		}
	}
	builtIn := files("town", `, "skills": ["how"], "planning": ["look"]`)
	for name, file := range files("sea", "") {
		builtIn[name] = file
	}
	for _, id := range []string{"moon", "mars"} {
		if err := copyFS(files(id, ""), filepath.Join(config, "extensions")); err != nil {
			t.Fatal(err)
		}
	}
	m, _ := Open(Options{Dir: filepath.Join(config, "extensions"), Consent: filepath.Join(config, "extensions.json"), BuiltIn: builtIn})
	for _, e := range m.List("").Extensions {
		if e.ID == "town" || e.ID == "moon" {
			if _, err := m.Allow(e.Key, "", e.Digest); err != nil {
				t.Fatal(err)
			}
		}
	}
	if _, err := m.SetOn("user:moon", "", false); err != nil {
		t.Fatal(err)
	}
	list := m.Useful("")
	want := []Useful{
		{ID: "town", Key: "built-in:town", Name: "TOWN", About: "Maps of the town", When: "Use when somebody is lost. Not for rooms.", On: true, Skill: "how", Chat: "map", Reads: []string{"town__look"}},
		{ID: "sea", Key: "built-in:sea", Name: "SEA", About: "Maps of the sea", When: "Draws maps.", Chat: "map"},
		{ID: "moon", Key: "user:moon", Name: "MOON", About: "Maps of the moon", When: "Draws maps.", Chat: "map"},
	}
	byID := map[string]Useful{}
	for _, u := range list {
		byID[u.ID] = u
	}
	if len(list) != len(want) || list[0].ID != "town" {
		t.Fatalf("the list: %+v", list)
	}
	for _, u := range want {
		if !reflect.DeepEqual(byID[u.ID], u) {
			t.Errorf("%s: %+v", u.ID, byID[u.ID])
		}
	}
	text := UsefulText(want, false)
	if !strings.Contains(UsefulText(want, true), "- TOWN (`town`, skill `how`): ") {
		t.Errorf("an agent in a terminal is told %s", UsefulText(want, true))
	}
	if !strings.Contains(text, "- TOWN (`town`): Maps of the town. Use when somebody is lost. Not for rooms.\n") || !strings.Contains(text, "- SEA (`sea`, not turned on): Maps of the sea. Draws maps.\n") {
		t.Errorf("the list in words:\n%s", text)
	}

	told := ChatKnows(list, []string{"town", "nobody"})
	for _, part := range []string{text[:20], SuggestFence + "\nextension: ", "You have tools that read what TOWN knows.", "made there and never by you: not with its skill", `said "Not now" to TOWN in this conversation`} {
		if !strings.Contains(told, part) {
			t.Errorf("forge is not told %q:\n%s", part, told)
		}
	}
	if told := ChatKnows(nil, nil); told != "" {
		t.Errorf("with no extension forge is told %q", told)
	}
}

// Those that come with the app have words to say when they help, and name only tools that read for forge to call by itself.
func TestTheAppsOwnExtensionsSayWhatTheyAreFor(t *testing.T) {
	config := t.TempDir()
	m, _ := Open(Options{Dir: filepath.Join(config, "extensions"), Consent: filepath.Join(config, "extensions.json"), BuiltIn: BuiltInFS()})
	for _, e := range m.List("").Extensions {
		if _, err := m.Allow(e.Key, "", e.Digest); err != nil {
			t.Fatal(err)
		}
	}
	list := m.Useful("")
	reads := map[string]int{}
	for _, u := range list {
		reads[u.ID] = len(u.Reads)
		if !u.On || u.Chat == "" || u.About == "" || !strings.HasPrefix(u.When, "Use when") || strings.HasSuffix(u.When, "…") {
			t.Errorf("%s: %+v", u.ID, u)
		}
	}
	if len(list) != 5 || reads["architecture"] == 0 || reads["github"] == 0 || reads["ci"] == 0 || reads["design"] != 0 {
		t.Errorf("what forge asks by itself: %v", reads)
	}
	if words := len(strings.Fields(UsefulText(list, true))); words > 300 {
		t.Errorf("the list has %d words, and goes along with every conversation", words)
	}
}

func TestForgeCallsByItselfOnlyToolsThatRead(t *testing.T) {
	dir := fstest.MapFS{"index.html": {Data: []byte("x")}, "mapper.md": {Data: []byte("x")}, ManifestName: {Data: planningManifest("town", `, "planning": ["look", "draw", "fly"]`)}}
	_, problems := Check(dir, ".")
	said := ""
	for _, p := range problems {
		said += p.String() + "\n"
	}
	if !strings.Contains(said, `/planning/1: the tool "draw" changes something`) || !strings.Contains(said, `/planning/2: there is no tool "fly"`) || strings.Contains(said, "/planning/0") {
		t.Errorf("the check says:\n%s", said)
	}
}
