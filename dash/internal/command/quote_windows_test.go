//go:build windows

package command

import (
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/proc"
)

// The real Git Bash gets each argument exactly as it was sent, through the runner's way of starting a
// program: wildcards with files that match them, braces, a leading ~ or @, quotes, backslashes, spaces.
func TestGitBashGetsEachArgumentAsItWasSent(t *testing.T) {
	bash := windowsBash(exec.LookPath, os.Getenv)
	if _, err := exec.LookPath(bash); err != nil {
		t.Skip("no Git Bash on this machine")
	}
	dir := t.TempDir()
	for _, name := range []string{"fix-one", "fix-two", "a", "notes"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("--force\n"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	script := filepath.Join(dir, "args.sh")
	if err := os.WriteFile(script, []byte("printf '%s\\0' \"$@\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	sent := []string{
		"fix*", "[ab]", "fix-?ne", "--reason=fix*", "{a,b}", "~", "@notes", `say "hi"`, `a" --force "b`,
		`back\slash\`, `C:\Users\me\x`, `a: "x*"`, `\\server\share\x`, "x y", "it's", "", `$(echo no)`, "naïve",
	}
	cmd := exec.Command(bash, append([]string{script}, sent...)...)
	cmd.Dir = dir
	cmd.Env = ProgramEnv(append(os.Environ(), "MSYS=noglob"), "windows")
	proc.Group(cmd)
	proc.MSYSQuoting(cmd)
	out, err := cmd.Output()
	if err != nil {
		t.Fatal(err)
	}
	got := strings.Split(strings.TrimSuffix(string(out), "\x00"), "\x00")
	if !reflect.DeepEqual(got, sent) {
		t.Fatalf("bash got %q,\nwant %q", got, sent)
	}
}
