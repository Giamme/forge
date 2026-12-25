package command

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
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

// Program is the argv that starts the forge at root, and how a command line names it: `forge` when
// the forge on PATH is that one, so the line pasted in a terminal runs the same forge, else its path.
// forge is a bash script; on Windows it runs through Git Bash, as forge-ui's calls do
// (scripts/forge_proc.py resolve_win_command).
func Program(root, goos string, look func(file string) (string, error), getenv func(string) string) ([]string, string) {
	script := filepath.Join(root, "forge")
	shown := Quote(filepath.ToSlash(script))
	if found, err := look("forge"); err == nil && (samePath(found, script) || fromNPM(found, root)) {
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

// fromNPM says whether found is the program that npm put on PATH for the forge at root: a link to its bin/forge.js, on Windows a
// small script beside npm's packages.
func fromNPM(found, root string) bool {
	return samePath(found, filepath.Join(root, "bin", "forge.js")) || samePath(filepath.Join(filepath.Dir(found), "node_modules", "@giamme", "forge"), root)
}

func samePath(a, b string) bool {
	first, err := os.Stat(a)
	if err != nil {
		return false
	}
	second, err := os.Stat(b)
	return err == nil && os.SameFile(first, second)
}

// windowsBash is Git Bash: FORGE_BASH or BASH when set, the usual install, then bash on PATH, but not
// System32's bash.exe, which starts WSL.
func windowsBash(look func(string) (string, error), getenv func(string) string) string {
	for _, name := range []string{"FORGE_BASH", "BASH"} {
		if value := strings.TrimSpace(getenv(name)); value != "" && isFile(value) {
			return value
		}
	}
	for _, base := range []string{getenv("ProgramFiles"), getenv("ProgramW6432"), `C:\Program Files`} {
		if base == "" {
			continue
		}
		if candidate := filepath.Join(base, "Git", "bin", "bash.exe"); isFile(candidate) {
			return candidate
		}
	}
	if found, err := look("bash"); err == nil && !strings.Contains(strings.ToLower(filepath.ToSlash(found)), "/windows/system32/") {
		return found
	}
	return "bash"
}

func isFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}
