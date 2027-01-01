package extensions

// X26: the manifest's tools. The whole call, from a harness through forge dash mcp to the confirm
// dialog, is tested in internal/cli (TestAHarnessCallsAnExtensionsToolsUnderItsRules).

import (
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
)

const withTools = `"tools": {
    "view": {"action": "pr-view", "description": "Show a pull request's title.", "fields": {"number": "The pull request's number"}},
    "comment": {"action": "comment", "title": "Comment on it", "description": "Comment on a pull request.",
      "fields": {"number": "Its number", "body": "The comment, in Markdown"}}
  },
  "background"`

func TestTheCheckReadsTools(t *testing.T) {
	var m map[string]any
	_ = json.Unmarshal([]byte(good), &m)
	m["tools"] = map[string]any{
		"gone":    map[string]any{"action": "nothing", "description": "x"},
		"strange": map[string]any{"action": "pr-view", "description": "x", "fields": map[string]any{"number": "n", "color": "c"}},
		"bare":    map[string]any{"action": "pr-view", "description": "x"},
		"Bad":     map[string]any{"action": "pr-view", "description": "x", "fields": map[string]any{"number": "n"}},
		"silent":  map[string]any{"action": "pr-view", "fields": map[string]any{"number": "n"}},
	}
	data, _ := json.Marshal(m)
	_, problems := Check(fsWith(string(data)), "")
	var said []string
	for _, p := range problems {
		said = append(said, p.Field+": "+p.Problem)
	}
	all := strings.Join(said, "\n")
	for _, w := range []string{
		`/tools/gone/action: there is no action "nothing" in this extension`,
		`/tools/strange/fields/color: the action "pr-view" has no field "color"`,
		`/tools/bare/fields: the field "number" is not described for the AI`,
		`/tools/Bad`,
		`/tools/silent`,
	} {
		if !strings.Contains(all, w) {
			t.Errorf("no %q in\n%s", w, all)
		}
	}
}

func TestAnExtensionHasNinetySixToolsAndSaysThatItNeedsTheForgeThatTakesThem(t *testing.T) {
	said := func(tools, version int) string {
		var m map[string]any
		_ = json.Unmarshal([]byte(good), &m)
		m["forge_dash_extension"] = version
		all := map[string]any{}
		for i := range tools {
			all[fmt.Sprintf("tool%d", i)] = map[string]any{"action": "pr-view", "description": "x", "fields": map[string]any{"number": "n"}}
		}
		m["tools"] = all
		data, _ := json.Marshal(m)
		dir := filepath.Join(t.TempDir(), "github")
		writeExtension(t, dir, string(data), goodFiles...)
		_, problems := CheckDir(dir)
		var out []string
		for _, p := range problems {
			out = append(out, p.Field+": "+p.Problem)
		}
		return strings.Join(out, "\n")
	}
	for _, c := range []struct {
		tools, version int
		want           string
	}{
		{32, 1, ""},
		{33, 2, "/tools: it has 33 tools, and a forge that takes no version after 2 of the extension contract stops at 32"},
		{33, 3, ""},
		{96, 3, ""},
		{97, 3, "/tools: "},
	} {
		if got := said(c.tools, c.version); (c.want == "") != (got == "") || !strings.HasPrefix(got, c.want) {
			t.Errorf("%d tools in version %d: %q, want %q", c.tools, c.version, got, c.want)
		}
	}
}

func TestToolsAreOfferedOnlyOnceTheirCardIsAccepted(t *testing.T) {
	l := newLab(t, nil)
	dir := filepath.Join(l.m.Folder(), "github")
	writeExtension(t, dir, good, goodFiles...)
	e := l.one("user:github", "")
	if _, err := l.m.Allow(e.Key, "", e.Digest); err != nil {
		t.Fatal(err)
	}
	before := l.one("user:github", "").Digest
	if tools := l.m.Tools(""); len(tools) != 0 {
		t.Fatalf("tools of an extension that offers none: %+v", tools)
	}
	// Offering tools asks again: what AIs may call is part of the card.
	writeExtension(t, dir, strings.Replace(good, `"background"`, withTools, 1), goodFiles...)
	e = l.one("user:github", "")
	if e.State != StateChanged || e.Digest == before || !strings.Contains(string(e.Asks), `"tools"`) {
		t.Fatalf("after tools came: %s %s", e.State, e.Asks)
	}
	if tools := l.m.Tools(""); len(tools) != 0 {
		t.Fatalf("tools offered before the card: %+v", tools)
	}
	if _, err := l.m.Allow(e.Key, "", e.Digest); err != nil {
		t.Fatal(err)
	}
	tools := l.m.Tools("")
	if len(tools) != 2 || tools[0].Name != "github__comment" || tools[1].Name != "github__view" {
		t.Fatalf("the tools: %+v", tools)
	}
	comment, view := tools[0], tools[1]
	if !comment.Changes || view.Changes || comment.Title != "Comment on it" || view.Title != "View a pull request" ||
		comment.Line != "gh pr comment {number} --body-file - < {body}" || !strings.Contains(comment.Description, "confirms") {
		t.Fatalf("the tools: %+v", tools)
	}
	props := comment.Input["properties"].(map[string]any)
	body, number := props["body"].(map[string]any), props["number"].(map[string]any)
	if body["maxLength"] != MaxStdin || number["pattern"] != "^[0-9]{1,8}$" || body["description"] != "The comment, in Markdown" ||
		comment.Input["additionalProperties"] != false {
		t.Fatalf("the input schema: %+v", comment.Input)
	}
	if _, _, err := l.m.PrepareTool("github__nothing", "", nil); err == nil || err.Kind != KindUnavailable {
		t.Fatalf("an unknown tool: %v", err)
	}
	if _, _, err := l.m.PrepareTool("github__view", "", map[string]any{"number": "-1"}); err == nil || err.Kind != KindInvalid {
		t.Fatalf("a field off its pattern: %v", err)
	}
	// Turned off, it offers nothing.
	if _, err := l.m.SetOn(e.Key, "", false); err != nil {
		t.Fatal(err)
	}
	if tools := l.m.Tools(""); len(tools) != 0 {
		t.Fatalf("tools of an extension that is off: %+v", tools)
	}
}
