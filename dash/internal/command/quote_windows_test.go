//go:build windows

package command

import (
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// Git Bash (MSYS2) expands wildcards in the arguments a Windows program gives it: with ProgramEnv, forge
// gets each value as it was sent.
func TestGitBashGetsWildcardsAsTheyWereSent(t *testing.T) {
	bash := windowsBash(exec.LookPath, os.Getenv)
	if _, err := exec.LookPath(bash); err != nil {
		t.Skip("no Git Bash on this machine")
	}
	dir := t.TempDir()
	for _, name := range []string{"fix-one", "fix-two", "a"} {
		if err := os.WriteFile(filepath.Join(dir, name), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	sent := []string{"fix*", "[ab]", "fix-?ne", "--reason=fix*"}
	cmd := exec.Command(bash, append([]string{"-c", `printf '%s\n' "$@"`, "_"}, sent...)...)
	cmd.Dir = dir
	cmd.Env = ProgramEnv(os.Environ(), "windows")
	out, err := cmd.Output()
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Fields(string(out)); !reflect.DeepEqual(got, sent) {
		t.Fatalf("bash got %q, want %q", got, sent)
	}
}
