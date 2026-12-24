package cli

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestThemeCommands(t *testing.T) {
	home := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", home)
	t.Setenv("HOME", home)
	run := func(args ...string) (int, string, string) {
		var out, errOut bytes.Buffer
		code := Main(args, &out, &errOut)
		return code, out.String(), errOut.String()
	}

	if code, out, _ := run("theme", "schema"); code != 0 || !strings.Contains(out, `"format": "forge_dash_theme"`) {
		t.Fatalf("schema: %d %q", code, out[:min(len(out), 200)])
	}
	good := filepath.Join(t.TempDir(), "nord.forge-theme.json")
	if err := os.WriteFile(good, []byte(`{"forge_dash_theme": 2, "name": "Nord", "shared": {"radius-key": "8px"}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	bad := filepath.Join(t.TempDir(), "bad.json")
	if err := os.WriteFile(bad, []byte(`{"forge_dash_theme": 2, "name": "Bad", "shared": {"radius-key": "8em"}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if code, out, _ := run("theme", "check", good); code != 0 || !strings.Contains(out, "a theme the app takes (Nord)") {
		t.Fatalf("check good: %d %q", code, out)
	}
	if code, out, _ := run("theme", "check", "--json", good, bad); code != ExitTheme || !strings.Contains(out, "shared.radius-key") {
		t.Fatalf("check bad: %d %q", code, out)
	}
	if code, _, errOut := run("theme", "add", bad); code != ExitTheme || !strings.Contains(errOut, "problem") {
		t.Fatalf("add bad: %d %q", code, errOut)
	}
	code, out, _ := run("theme", "add", good)
	if code != 0 || !strings.Contains(out, "Settings, Themes offers it") {
		t.Fatalf("add good: %d %q", code, out)
	}
	if _, err := os.Stat(filepath.Join(home, "forge", "dash", "themes", "nord.forge-theme.json")); err != nil {
		t.Fatalf("not copied: %v", err)
	}
	if code, out, _ := run("theme", "dir"); code != 0 || strings.TrimSpace(out) != filepath.Join(home, "forge", "dash", "themes") {
		t.Fatalf("dir: %d %q", code, out)
	}
	if code, _, _ := run("theme", "paint"); code != 2 {
		t.Fatalf("unknown: %d", code)
	}
}
