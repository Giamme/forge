package cli

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/browser"
	"github.com/Giamme/forge/dash/internal/launcher"
)

func TestBoardCommands(t *testing.T) {
	sandbox(t)
	work := t.TempDir()

	code, out, _ := runCLI("board", "schema")
	var schema map[string]json.RawMessage
	if code != 0 || json.Unmarshal([]byte(out), &schema) != nil || schema["board"] == nil || schema["comments"] == nil {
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
	if code, _, _ := runCLI("board", "shot", made.Dir, "home", "--scale", "9"); code != launcher.ExitUsage {
		t.Fatalf("--scale 9: %d", code)
	}
	if code, _, _ := runCLI("board", "shot", made.Dir); code != launcher.ExitUsage {
		t.Fatalf("shot with no frame: %d", code)
	}
}
