package cli

import (
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/browser"
	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/launcher"
	"github.com/Giamme/forge/dash/skills"
)

func TestBoardCommands(t *testing.T) {
	sandbox(t)
	work := t.TempDir()

	code, out, _ := runCLI("board", "schema")
	var schema map[string]json.RawMessage
	if code != 0 || json.Unmarshal([]byte(out), &schema) != nil || schema["board"] == nil || schema["comments"] == nil || schema["components"] == nil {
		t.Fatalf("schema: %d %.200q", code, out)
	}
	code, out, _ = runCLI("board", "new", "Checkout", "--in", work, "--json")
	var made struct {
		Dir   string   `json:"dir"`
		Files []string `json:"files"`
	}
	if code != 0 || json.Unmarshal([]byte(out), &made) != nil || made.Dir != filepath.Join(work, "checkout") || len(made.Files) != 5 {
		t.Fatalf("new: %d %s", code, out)
	}
	if code, out, _ := runCLI("board", "check", filepath.Join(made.Dir, "board.json")); code != 0 || !strings.Contains(out, `a board the app shows ("Checkout", 1 frame(s))`) {
		t.Fatalf("check: %d %s", code, out)
	}
	// A frame that loads from the network: a problem, exit 5, with its file and line.
	home := filepath.Join(made.Dir, "frames", "home.html")
	if err := os.WriteFile(home, []byte("<link rel=\"stylesheet\" href=\"../tokens.css\">\n<img src=\"https://example.com/a.png\">\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	code, out, _ = runCLI("board", "check", "--json", made.Dir)
	var checked map[string]struct {
		OK       bool `json:"ok"`
		Problems []struct {
			File string `json:"file"`
			Line int    `json:"line"`
		} `json:"problems"`
	}
	if code != ExitProblems || json.Unmarshal([]byte(out), &checked) != nil {
		t.Fatalf("check a broken board: %d %s", code, out)
	}
	if r := checked[made.Dir]; r.OK || len(r.Problems) != 1 || r.Problems[0].File != "frames/home.html" || r.Problems[0].Line != 2 {
		t.Fatalf("check a broken board: %s", out)
	}
	// No browser: said plainly, exit 4, no picture.
	t.Setenv(browser.ChromeVariable, filepath.Join(work, "no-such-chrome"))
	code, _, errOut := runCLI("board", "shot", made.Dir, "home")
	if code != launcher.ExitState || !strings.Contains(errOut, browser.ChromeVariable) {
		t.Fatalf("shot with no browser: %d %s", code, errOut)
	}
	if code, out, errOut := runCLI("board", "check", made.Dir, "--full"); code != launcher.ExitState || out != "" || !strings.Contains(errOut, browser.ChromeVariable) {
		t.Fatalf("the full check with no browser: %d %s %s", code, out, errOut)
	}
	for _, wrong := range [][]string{{"shot", made.Dir, "home", "--scale", "9"}, {"shot", made.Dir, "home", "--scheme", "dim"}, {"shot", made.Dir, "home", "--mode", "compact"}, {"check", made.Dir, "--system-only"}} {
		if code, _, _ := runCLI(append([]string{"board"}, wrong...)...); code != launcher.ExitUsage {
			t.Fatalf("%v: %d", wrong, code)
		}
	}
	if code, _, _ := runCLI("board", "shot", made.Dir); code != launcher.ExitUsage {
		t.Fatalf("shot with no frame: %d", code)
	}
	// A warning is a pass, but where somebody wants none.
	if err := os.WriteFile(home, []byte("<link rel=\"stylesheet\" href=\"../tokens.css\">\n<p>Hi</p>\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(made.Dir, "frames", "old.html"), []byte("<p>Old</p>\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if code, out, _ := runCLI("board", "check", made.Dir); code != 0 || !strings.Contains(out, "warning") {
		t.Fatalf("a warning: %d %s", code, out)
	}
	if code, out, _ := runCLI("board", "check", made.Dir, "--strict"); code != ExitProblems || !strings.Contains(out, "--strict") {
		t.Fatalf("a warning, strictly: %d %s", code, out)
	}
	// The design system of the project, which a board made after it uses.
	system := filepath.Join(work, "design", "system")
	code, out, _ = runCLI("board", "new", "--system", "--in", system, "--json")
	if code != 0 || json.Unmarshal([]byte(out), &made) != nil || made.Dir != system {
		t.Fatalf("new --system: %d %s", code, out)
	}
	if code, out, _ := runCLI("board", "check", system); code != 0 || !strings.Contains(out, `("Design system", 0 frame(s))`) || strings.Contains(out, "warning") {
		t.Fatalf("check the system: %d %s", code, out)
	}
	if code, _, _ := runCLI("board", "new", "--system", "Two", "names"); code != launcher.ExitUsage {
		t.Fatalf("new --system with two names: %d", code)
	}
	if code, _, _ := runCLI("board", "new", "Cart", "--in", filepath.Join(work, "design", "boards")); code != 0 {
		t.Fatalf("new beside a system: %d", code)
	}
	if code, out, _ := runCLI("board", "check", filepath.Join(work, "design", "boards", "cart")); code != 0 || strings.Contains(out, "warning") {
		t.Fatalf("check a board that uses it: %d %s", code, out)
	}
}

// The forge-design-board skill's steps, as a fresh session would run them: every command and every tool
// it names exists, and new, an added frame, a component, check, shot and a note marked done end with a
// clean check.
func TestTheDesignBoardSkillsStepsWork(t *testing.T) {
	sandbox(t)
	skill, err := fs.ReadFile(skills.DesignBoard(), "SKILL.md")
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range regexp.MustCompile("forge dash board ([a-z]+)").FindAllStringSubmatch(string(skill), -1) {
		if !slices.Contains([]string{"schema", "new", "check", "shot"}, m[1]) {
			t.Errorf("the skill names forge dash board %s, which is no command", m[1])
		}
	}
	manifest, err := fs.ReadFile(extensions.BuiltInFS(), "design/forge-extension.json")
	if err != nil {
		t.Fatal(err)
	}
	var design struct {
		Tools map[string]json.RawMessage `json:"tools"`
	}
	if err := json.Unmarshal(manifest, &design); err != nil || len(design.Tools) == 0 {
		t.Fatalf("Design's manifest: %v", err)
	}
	named := regexp.MustCompile(`design__([a-z_]+)`).FindAllStringSubmatch(string(skill), -1)
	for _, m := range named {
		if design.Tools[m[1]] == nil {
			t.Errorf("the skill names the tool design__%s, which Design does not have", m[1])
		}
	}
	if len(named) < 10 {
		t.Errorf("the skill names %d of Design's tools", len(named))
	}
	work := t.TempDir()
	if code, _, errOut := runCLI("board", "new", "Sign in", "--in", work); code != 0 {
		t.Fatalf("new: %d %s", code, errOut)
	}
	dir := filepath.Join(work, "sign-in")
	write := func(name, text string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, filepath.FromSlash(name)), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("frames/sign-in.html", `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sign in</title>
<link rel="stylesheet" href="../tokens.css"><link rel="stylesheet" href="../components.css"></head>
<body><h1>Sign in</h1><a class="button" href="home.html" data-component="button">Sign in</a></body></html>`)
	if err := os.Mkdir(filepath.Join(dir, "components"), 0o755); err != nil {
		t.Fatal(err)
	}
	write("components/button.html", `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>button</title>
<link rel="stylesheet" href="../tokens.css"><link rel="stylesheet" href="../components.css"></head>
<body><a class="button" href="#">Go on</a></body></html>`)
	write("components.css", ".button { color: var(--accent-text); background: var(--accent); }\n")
	write("board.json", `{"forge_design_board": 1, "name": "Sign in", "tokens": "tokens.css", "start": "sign-in", "frames": [
	  {"id": "sign-in", "title": "Sign in", "file": "frames/sign-in.html", "x": 0, "y": 0, "width": 1280, "height": 800},
	  {"id": "home", "title": "Home", "file": "frames/home.html", "x": 1400, "y": 0, "width": 1280, "height": 800},
	  {"id": "home-phone", "title": "Home, phone", "file": "frames/home.html", "x": 2800, "y": 0, "width": 390, "height": 844}]}`)
	write("comments.json", `{"forge_design_comments": 1, "comments": [
	  {"id": "n1", "frame": "sign-in", "x": 640, "y": 446, "text": "Add a link to reset the password.", "by": "person", "done": true,
	   "answer": "Added it under the password."},
	  {"id": "n2", "frame": "sign-in", "x": 640, "y": 500, "text": "Quieter.", "by": "person",
	   "replies": [{"by": "ai", "text": "The button, or the line under it?", "at": "2026-12-22T09:00:00Z"}]}]}`)
	if code, out, _ := runCLI("board", "check", dir); code != 0 || strings.Contains(out, "warning") {
		t.Fatalf("check: %d %s", code, out)
	}
	if runtime.GOOS == "windows" {
		return
	}
	// shot, with a stand-in browser that writes a picture where it is asked to.
	program := filepath.Join(t.TempDir(), "chrome")
	script := "#!/bin/sh\nfor a in \"$@\"; do case \"$a\" in --screenshot=*) printf 'PNG' > \"${a#--screenshot=}\";; esac; done\n"
	if err := os.WriteFile(program, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(browser.ChromeVariable, program)
	code, out, errOut := runCLI("board", "shot", dir, "sign-in", "--json")
	var shot struct{ File string }
	if err := json.Unmarshal([]byte(out), &shot); code != 0 || err != nil || shot.File != filepath.Join(dir, ".shots", "sign-in.png") {
		t.Fatalf("shot: %d %s %s", code, out, errOut)
	}
}
