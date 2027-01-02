package extensions

import (
	"strings"
	"testing"
	"testing/fstest"
)

// An extension of two tools, one that its page answers and one that runs a command, with this skill for agents outside the app.
func withSkill(t *testing.T, skills, folder, skill string) []Problem {
	t.Helper()
	files := fstest.MapFS{
		ManifestName: {Data: []byte(`{"forge_dash_extension": 1, "id": "probe", "name": "Probe", "background": "index.html",
			"panels": [{"id": "main", "title": "Probe", "page": "index.html"}], "permissions": {"programs": ["git"]},` + skills + `
			"actions": {"tag": {"title": "Tag", "run": ["git", "tag", "{name}"], "changes": true, "cwd": "project",
				"fields": {"name": {"pattern": "^v[0-9.]{1,20}$"}}}},
			"tools": {
				"tag": {"action": "tag", "description": "Tag.", "fields": {"name": "The version"}},
				"draw": {"handler": "page", "description": "Draw.", "changes": "document",
					"input": {"type": "object", "required": ["shape"], "properties": {"shape": {"type": "string"}, "size": {"type": "integer"}}}}
			}}`)},
		"index.html":         {Data: []byte("<!doctype html>")},
		folder + "/SKILL.md": {Data: []byte(skill)},
	}
	m, problems := Check(files, "")
	if len(problems) > 0 {
		t.Fatal(problems)
	}
	return Warnings(files, m)
}

const brings = `"skills": ["skills/probe"],`

func TestToolsWithoutASkillForAgentsOutsideAreAWarning(t *testing.T) {
	got := withSkill(t, "", "skills/probe", "")
	if len(got) != 1 || got[0].Field != "/skills" || !strings.Contains(got[0].Problem, "no skill") || !strings.Contains(got[0].Fix, "skills/probe/SKILL.md") {
		t.Fatalf("%v", got)
	}
}

func TestASkillThatNamesWhatIsThereIsNoWarning(t *testing.T) {
	got := withSkill(t, brings, "skills/probe", "---\r\nname: probe\r\ndescription: How to draw\r\n---\r\n"+
		"Look for `probe__…`. `probe__draw` draws, `other__paint` is another's.\r\n\r\n```sh\r\n"+
		"forge dash ext call probe__draw shape='a b=c' size=2   # its fields as FIELD=VALUE\r\n"+
		"forge dash ext call probe__tag name=v1\r\n"+
		"forge dash ext call probe__draw --fields '{\"shape\": \"round\"}'\r\n"+
		"forge dash ext call probe__draw --fields - <<'JSON'   # or as JSON\r\n{\"shape\": \"round\",\r\n \"size\": 3}\r\nJSON\r\n```\r\n")
	if len(got) != 0 {
		t.Fatalf("%v", got)
	}
}

func TestASkillThatNamesWhatIsNotThereIsAWarning(t *testing.T) {
	head := "---\nname: probe\ndescription: How to draw\n---\n"
	for skill, want := range map[string]string{
		head + "First `probe__sketch`.\n":                                                       ":5: it names the tool probe__sketch, which is not there",
		head + "\nforge dash ext call probe__draw shape=round colour=red\n":                     ":6: it gives probe__draw the field colour",
		head + "forge dash ext call probe__tag name=v1 commit=abc\n":                            ":5: it gives probe__tag the field commit",
		head + "forge dash ext call probe__draw --fields - <<'JSON'\n{\"size\": 1}\nJSON\n":     ":5: it leaves out shape",
		head + "forge dash ext call probe__draw --fields '{\"shape\": \"x\", \"hue\": 1}'\n":    ":5: it gives probe__draw the field hue",
		head + "forge dash ext call probe__draw --fields - <<'JSON'\n{\"shape\": oval}\nJSON\n": ":5: the fields it gives probe__draw are not JSON",
		"---\nname: other\ndescription: How to draw\n---\n":                                     `its name is "other" and its folder "probe"`,
		"---\nname: probe\n---\n":                                                               "it has no description",
	} {
		got := withSkill(t, brings, "skills/probe", skill)
		if len(got) != 1 || !strings.Contains(got[0].String(), want) || got[0].File != "skills/probe/SKILL.md" {
			t.Errorf("%q:\n%v, not %q", skill, got, want)
		}
	}
	if got := withSkill(t, `"skills": ["skills/My_Skill"],`, "skills/My_Skill", "---\nname: My_Skill\ndescription: x\n---\n"); len(got) != 1 ||
		!strings.Contains(got[0].Problem, `forge installs no skill called "My_Skill"`) {
		t.Errorf("%v", got)
	}
}
