package cli

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// The skill that an extension brought, put there by this repository's own forge, goes when the extension does, and a copy that
// was changed stays: `ext disable` and `ext rm` say so.
func TestTheSkillOfAnExtensionGoesWithIt(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("forge needs Git Bash there, which this test does not look for")
	}
	if _, err := exec.LookPath("python3"); err != nil {
		t.Skip("python3 is not installed")
	}
	root, err := filepath.Abs("../../..")
	if err != nil {
		t.Fatal(err)
	}
	for _, changed := range []bool{false, true} {
		sandbox(t)
		t.Setenv("FORGE_DASH_FORGE", root)
		home := os.Getenv("HOME")
		work := t.TempDir()
		if code, _, errOut := runCLI("ext", "new", "Notes", "--in", work, "--template", "app"); code != 0 {
			t.Fatal(errOut)
		}
		if code, _, errOut := runCLI("ext", "add", filepath.Join(work, "notes")); code != 0 {
			t.Fatal(errOut)
		}
		m, err := local()
		if err != nil {
			t.Fatal(err)
		}
		e, _ := m.Find("user:notes", "")
		if _, err := m.Allow(e.Key, "", e.Digest); err != nil {
			t.Fatal(err)
		}
		brought, err := m.Skills(e.Key, "")
		if err != nil || len(brought.Folders) != 1 {
			t.Fatalf("%+v %v", brought, err)
		}
		put := exec.Command(filepath.Join(root, "forge"), "skills", "install", "--extension", "notes", "--from", brought.Folders[0], "--harness", "claude", "--yes")
		if out, err := put.CombinedOutput(); err != nil {
			t.Fatalf("%v %s", err, out)
		}
		copied := filepath.Join(home, ".claude", "skills", "notes", "SKILL.md")
		text, err := os.ReadFile(copied)
		if err != nil {
			t.Fatal(err)
		}
		if changed {
			if err := os.WriteFile(copied, append(text, "Sign each one.\n"...), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		if code, out, _ := runCLI("ext", "disable", "notes"); code != 0 || !strings.Contains(out, "forge skills remove --extension notes takes it out") {
			t.Errorf("disable: %d %s", code, out)
		}
		code, out, errOut := runCLI("ext", "rm", "notes", "--json")
		var said struct {
			Removed string    `json:"removed"`
			Skill   skillGone `json:"skill"`
		}
		if code != 0 || json.Unmarshal([]byte(out), &said) != nil || said.Removed != "user:notes" {
			t.Fatalf("rm: %d %s %s", code, out, errOut)
		}
		_, err = os.Stat(copied)
		if changed != (err == nil) || changed != (len(said.Skill.Kept) == 1) || changed == (len(said.Skill.Removed) == 1) {
			t.Errorf("changed by hand: %v. It is there: %v, and rm says %+v", changed, err == nil, said.Skill)
		}
		if _, ok := m.Find("user:notes", ""); ok {
			t.Error("the extension is still there")
		}
	}
}
