package extensions

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
)

// studioManager has the studio extension built in, allowed, and beside it a copy in the folder.
func studioManager(t *testing.T) (*Manager, Extension) {
	t.Helper()
	files := studioFS(studio)
	files["agents/designer.md"] = &fstest.MapFile{Data: []byte("---\nname: designer\ndescription: Draws\n---\n\nYou draw.\n\n---\n\nWith care.\n")}
	files["skills/design/SKILL.md"] = &fstest.MapFile{Data: []byte("---\nname: design\n---\nHow to draw.")}
	files["skills/design/references/grid.md"] = &fstest.MapFile{Data: []byte("Eight.")}
	builtin := fstest.MapFS{}
	for name, file := range files {
		builtin["studio/"+name] = file
	}
	home := t.TempDir()
	m, _ := Open(Options{Dir: filepath.Join(home, "extensions"), Consent: filepath.Join(home, "extensions.json"), BuiltIn: builtin})
	e := m.List("").Extensions[0]
	if len(e.Problems) > 0 {
		t.Fatalf("problems: %v", e.Problems)
	}
	return m, e
}

func TestAChatsAgentComesWithItsInstructionsSkillsAndTools(t *testing.T) {
	m, e := studioManager(t)
	if _, err := m.ChatAgent(e.Key, "", "designer"); !errors.Is(err, ErrNoChat) {
		t.Fatalf("the chat of an extension that is off: %v", err)
	}
	if _, err := m.Allow(e.Key, "", e.Digest); err != nil {
		t.Fatal(err)
	}
	chat, err := m.ChatAgent(e.Key, "", "designer")
	if err != nil {
		t.Fatal(err)
	}
	if chat.Agent.Title != "Designer" || chat.Chat.Title != "Designer" || chat.Instructions != "You draw.\n\n---\n\nWith care." {
		t.Errorf("the agent %+v says %q", chat.Agent, chat.Instructions)
	}
	var tools []string
	for _, tool := range chat.Tools {
		tools = append(tools, tool.Name)
	}
	if strings.Join(tools, " ") != "studio__add_frame studio__read_page" { // history is not the chat's
		t.Errorf("tools %q", tools)
	}
	if len(chat.Skills) != 1 || chat.Skills[0].Name != "studio-design" {
		t.Fatalf("skills %+v", chat.Skills)
	}
	for name, want := range map[string]string{"SKILL.md": "How to draw.", "references/grid.md": "Eight."} {
		data, err := os.ReadFile(filepath.Join(chat.Skills[0].Path, filepath.FromSlash(name)))
		if err != nil || !strings.HasSuffix(string(data), want) {
			t.Errorf("%s on disk: %q %v", name, data, err)
		}
	}
	again, err := m.ChatAgent(e.Key, "", "designer")
	if err != nil || again.Skills[0].Path != chat.Skills[0].Path {
		t.Errorf("the skill moved: %q, then %q (%v)", chat.Skills[0].Path, again.Skills[0].Path, err)
	}
	if left, _ := filepath.Glob(filepath.Join(m.dataDir(e), "skills", ".making-*")); len(left) > 0 {
		t.Errorf("left behind: %q", left)
	}

	for _, chat := range []string{"", "canvas", "gone"} {
		if _, err := m.ChatAgent(e.Key, "", chat); !errors.Is(err, ErrNoChat) {
			t.Errorf("the chat %q: %v", chat, err)
		}
	}
	if _, err := m.ChatAgent("built-in:gone", "", "designer"); !errors.Is(err, ErrNoChat) {
		t.Errorf("a chat of no extension: %v", err)
	}
}

func TestTheBriefNamesTheAppItsToolsAndTheProject(t *testing.T) {
	m, e := studioManager(t)
	if _, err := m.Allow(e.Key, "", e.Digest); err != nil {
		t.Fatal(err)
	}
	chat, err := m.ChatAgent(e.Key, "", "designer")
	if err != nil {
		t.Fatal(err)
	}
	brief := chat.Brief("/src/shop")
	for _, want := range []string{"You are Designer, the AI of Studio", "/src/shop", "studio__add_frame, studio__read_page", "commands that only read", "<context>"} {
		if !strings.Contains(brief, want) {
			t.Errorf("the brief does not say %q:\n%s", want, brief)
		}
	}
	chat.Tools = nil
	if brief := chat.Brief("/src/shop"); strings.Contains(brief, "own tools") {
		t.Errorf("a chat without tools is told of some:\n%s", brief)
	}
}

func TestInstructionsLeaveTheFrontmatterOut(t *testing.T) {
	for text, want := range map[string]string{
		"---\na: b\n---\nDraw.":             "Draw.",
		"\uFEFF---\r\na: b\r\n---\r\nDraw.": "Draw.",
		"---\n---\nDraw.":                   "Draw.",
		"Draw.\n\n---\n\nWell.":             "Draw.\n\n---\n\nWell.",
		"---\nnever closed":                 "---\nnever closed",
	} {
		if got := instructions(text); got != want {
			t.Errorf("%q reads %q, not %q", text, got, want)
		}
	}
}
