package command

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/Giamme/forge/dash/internal/forgefind"
)

// safe are the words a POSIX shell (bash, zsh) reads as they are.
var safe = regexp.MustCompile(`^[A-Za-z0-9_@%+=:,./-]+$`)

// Quote is arg as one word of a POSIX shell command line: as it is when that is safe, else in single
// quotes. A word that starts with = is quoted too, as zsh would read =name as the path of a program.
func Quote(arg string) string {
	if arg == "" {
		return "''"
	}
	if safe.MatchString(arg) && !strings.HasPrefix(arg, "=") {
		return arg
	}
	return "'" + strings.ReplaceAll(arg, "'", `'\''`) + "'"
}

// Line is argv as a POSIX shell command line that runs the same command: each argument one word.
func Line(argv []string) string {
	words := make([]string, len(argv))
	for i, arg := range argv {
		words[i] = Quote(arg)
	}
	return strings.Join(words, " ")
}

// Program is the argv that starts the forge at root, and the word that names it in a command line, which Line quotes as
// any other: `forge` when the forge on PATH starts that one, so the line pasted in a terminal runs the same forge, else its
// path. forge is a bash script; on Windows it runs through Git Bash, as forge-ui's calls do
// (scripts/forge_proc.py resolve_win_command).
func Program(root, goos string, look func(file string) (string, error), getenv func(string) string) ([]string, string) {
	script := filepath.Join(root, "forge")
	shown := filepath.ToSlash(script)
	if found, err := look("forge"); err == nil && forgefind.Starts(found, root) {
		shown = "forge"
	}
	if goos == "windows" {
		return []string{windowsBash(look, getenv), script}, shown
	}
	return []string{script}, shown
}

// ProgramEnv is env for the program Program returns. On Windows that is Git Bash, which reads its
// command line by MSYS2's rules: the runner writes it in MSYS2's own quoting (proc.MSYSCommandLine),
// which needs those rules as they are by default. With noglob in MSYS they change (a quote can no
// longer be escaped), so noglob is taken out; the other MSYS options are kept.
func ProgramEnv(env []string, goos string) []string {
	if goos != "windows" {
		return env
	}
	out := make([]string, 0, len(env))
	options, named := "", false
	for _, entry := range env {
		name, value, _ := strings.Cut(entry, "=")
		if strings.EqualFold(name, "MSYS") {
			options, named = value, true // the last one wins, as the process would see it
			continue
		}
		out = append(out, entry)
	}
	if !named {
		return out
	}
	var kept []string
	for _, option := range strings.Fields(options) {
		if !strings.EqualFold(option, "noglob") {
			kept = append(kept, option)
		}
	}
	if len(kept) == 0 {
		return out
	}
	return append(out, "MSYS="+strings.Join(kept, " "))
}

// GitBash is the bash of Git for Windows on this computer (windowsBash), or "" where there is none.
func GitBash(getenv func(string) string) string {
	if bash := windowsBash(exec.LookPath, getenv); filepath.IsAbs(bash) {
		return bash
	}
	return ""
}

// windowsBash is Git Bash, looked for where forge itself looks (scripts/forge_proc.py bash_executable): FORGE_BASH or BASH
// when set, Git for Windows as it is installed for everybody or, without an administrator, for one's own account, then the
// folder of the git on PATH, then bash on PATH. PATH alone does not do: Git puts only its folder cmd there, without a bash.
func windowsBash(look func(string) (string, error), getenv func(string) string) string {
	for _, name := range []string{"FORGE_BASH", "BASH"} {
		if value := strings.TrimSpace(getenv(name)); value != "" && isFile(value) && !StartsWSL(value) {
			return value
		}
	}
	programs := getenv("ProgramFiles")
	if programs == "" {
		programs = `C:\Program Files`
	}
	gits := []string{filepath.Join(programs, "Git")}
	for _, own := range [][]string{{getenv("ProgramW6432"), "Git"}, {getenv("LocalAppData"), "Programs", "Git"}, {getenv("ProgramFiles(x86)"), "Git"}} {
		if own[0] != "" {
			gits = append(gits, filepath.Join(own...))
		}
	}
	if git, err := look("git"); err == nil {
		folder := filepath.Dir(filepath.Dir(git))         // of cmd\git.exe, bin\git.exe
		gits = append(gits, folder, filepath.Dir(folder)) // and of mingw64\bin\git.exe
	}
	for _, git := range gits {
		if bash := filepath.Join(git, "bin", "bash.exe"); isFile(bash) {
			return bash
		}
	}
	if found, err := look("bash"); err == nil && !StartsWSL(found) {
		return found
	}
	return "bash"
}

// StartsWSL says whether path is one of the programs named bash.exe that Windows itself has: they start WSL, not Git Bash.
func StartsWSL(path string) bool {
	low := strings.ToLower(filepath.ToSlash(path))
	return strings.Contains(low, "/system32/") || strings.Contains(low, "/syswow64/") || strings.Contains(low, "/windowsapps/")
}

func isFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}
