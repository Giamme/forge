package proc

import "strings"

// A program of an MSYS2 runtime (Git Bash's bash.exe and sh.exe, MSYS2's own) started from Windows
// reads its command line by MSYS2's rules, not by Windows' (winsup/cygwin/dcrt0.cc, build_argv and
// globify). An argument it reads outside double quotes is expanded: *, ? and [...] become the names
// of matching files, {a,b} becomes two arguments, a leading ~ the home folder, and an argument that
// starts with @ is replaced by the words of the file it names. Inside double quotes nothing is
// expanded, \" is a quote and \\ a backslash. Go's own quoting (syscall.EscapeArg) leaves an argument
// with no space bare, so a value such as `fix*` or `@notes` would not reach forge as it was sent.
// MSYS=noglob is no way out: it turns the escapes off too, and then no argument can hold a quote.

// MSYSProgram says whether the program at path reads its command line by MSYS2's rules: a bash or sh
// that is not System32's (which starts WSL, a Windows program).
func MSYSProgram(path string) bool {
	slashed := strings.ToLower(strings.ReplaceAll(path, `\`, "/"))
	if strings.Contains(slashed, "/windows/system32/") {
		return false
	}
	switch slashed[strings.LastIndex(slashed, "/")+1:] {
	case "bash.exe", "sh.exe", "bash", "sh":
		return true
	}
	return false
}

// MSYSCommandLine is the command line that gives an MSYS2 program argv exactly: the program as
// Windows quotes it (MSYS2 never expands it), then each argument in double quotes, with \" for a
// quote and \\ for a backslash that comes before a backslash, a quote or the end. MSYS2 reads a
// quoted argument that starts with `X:` or `\\host\` as a Windows path, whose backslashes escape
// nothing: so a first letter or digit stays outside the quotes, and a lone backslash stays single.
func MSYSCommandLine(argv []string) string {
	if len(argv) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString(windowsQuote(argv[0]))
	for _, arg := range argv[1:] {
		b.WriteByte(' ')
		b.WriteString(msysArg(arg))
	}
	return b.String()
}

func msysArg(arg string) string {
	var b strings.Builder
	rest := arg
	if arg != "" && isASCIIAlnum(arg[0]) {
		b.WriteByte(arg[0])
		rest = arg[1:]
	}
	b.WriteByte('"')
	for i := 0; i < len(rest); i++ {
		switch c := rest[i]; {
		case c == '"':
			b.WriteString(`\"`)
		case c == '\\' && (i+1 == len(rest) || rest[i+1] == '\\' || rest[i+1] == '"'):
			b.WriteString(`\\`)
		default:
			b.WriteByte(c)
		}
	}
	b.WriteByte('"')
	return b.String()
}

// windowsQuote quotes a program's path as Windows reads it: in double quotes when it holds a space
// or a tab. A path holds no double quote.
func windowsQuote(path string) string {
	if path != "" && !strings.ContainsAny(path, " \t") {
		return path
	}
	return `"` + path + `"`
}

func isASCIIAlnum(c byte) bool {
	return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9'
}
