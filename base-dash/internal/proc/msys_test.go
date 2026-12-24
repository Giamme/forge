package proc

import (
	"math/rand/v2"
	"strings"
	"testing"
)

// msysParse reads a command line as MSYS2 does for a program a Windows program started with
// globbing on (winsup/cygwin/dcrt0.cc: build_argv, quoted, globify), up to glob(): it answers each
// argument as glob(GLOB_NOCHECK | GLOB_QUOTE) would leave it when nothing matches, and whether the
// argument would be expanded instead (an unescaped wildcard, brace or leading tilde, or an @file).
func msysParse(line string) (args []string, expanded []bool) {
	cmd := []byte(line)
	i := 0
	for i < len(cmd) {
		if isSep(cmd[i]) {
			i++
			continue
		}
		start := i
		sawQuote := -1
		for i < len(cmd) {
			if cmd[i] != '"' && cmd[i] != '\'' {
				i++
			} else {
				sawQuote = i
				if len(args) > 0 && cmd[start] != '@' {
					i = quotedWindows(cmd, i)
				} else {
					cmd, i = quotedCygwin(cmd, i)
				}
			}
			if i < len(cmd) && isSep(cmd[i]) {
				break
			}
		}
		word := string(cmd[start:min(i, len(cmd))])
		if i < len(cmd) {
			i++
		}
		if len(args) > 0 && sawQuote != start && strings.HasPrefix(word, "@") {
			args, expanded = append(args, word), append(expanded, true) // insert_file reads the file
			continue
		}
		if len(args) == 0 {
			args, expanded = append(args, word), append(expanded, false)
			continue
		}
		arg, magic := globify(word)
		args, expanded = append(args, arg), append(expanded, magic)
	}
	return args, expanded
}

func isSep(c byte) bool { return c == ' ' || c == '\t' || c == '\n' || c == '\r' }

// quotedWindows is quoted() for a program a Windows program started: the quotes stay for globify,
// \ skips the next character, and "" inside double quotes is a quote (written back as \").
func quotedWindows(cmd []byte, i int) int {
	quote := cmd[i]
	stops := "\\\""
	if quote == '\'' {
		stops = "'"
	}
	for i < len(cmd) {
		i++
		if i >= len(cmd) {
			break
		}
		j := strings.IndexAny(string(cmd[i:]), stops)
		if j < 0 {
			return len(cmd)
		}
		p := i + j
		switch {
		case cmd[p] == '\\':
			i = p + 1
		case quote == '"' && p+1 < len(cmd) && cmd[p+1] == '"':
			cmd[p] = '\\'
			i = p + 1
		default:
			return p + 1
		}
	}
	return i
}

// quotedCygwin is quoted() otherwise: the quote and the next one like it are dropped.
func quotedCygwin(cmd []byte, i int) ([]byte, int) {
	quote := cmd[i]
	cmd = append(cmd[:i], cmd[i+1:]...)
	j := strings.IndexByte(string(cmd[i:]), quote)
	if j < 0 {
		return cmd, len(cmd)
	}
	p := i + j
	return append(cmd[:p], cmd[p+1:]...), p
}

func isDOSPath(s string) bool {
	if len(s) >= 2 && isAlpha(s[0]) && s[1] == ':' {
		return true
	}
	return len(s) >= 3 && s[0] == '\\' && s[1] == '\\' && isAlpha(s[2]) && strings.Contains(s[3:], `\`)
}

func isAlpha(c byte) bool { return c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' }

// globify builds glob's pattern from a word as MSYS2 does, then reads it back as glob would with no
// match, saying whether glob would expand it.
func globify(word string) (string, bool) {
	if !strings.HasPrefix(word, "~") && !strings.ContainsAny(word, "?*[\"'(){}") {
		return word, false
	}
	dos := isDOSPath(word)
	if !dos && len(word) > 2 && (word[0] == '"' || word[0] == '\'') {
		dos = isDOSPath(word[1:])
	}
	var pattern []byte
	for s := 0; s < len(word); s++ {
		c := word[s]
		if c != '"' && c != '\'' {
			if dos && c == '\\' {
				pattern = append(pattern, '\\')
			}
			pattern = append(pattern, c)
			continue
		}
		quote := c
		for s++; s < len(word) && word[s] != quote; s++ {
			if !dos && word[s] == '\\' && s+1 < len(word) && (word[s+1] == quote || word[s+1] == '\\') {
				s++
			}
			pattern = append(pattern, '\\', word[s])
		}
		if s >= len(word) {
			break
		}
	}
	// glob with GLOB_QUOTE: \x is x; GLOB_BRACE and GLOB_TILDE expand what is not escaped.
	var out []byte
	magic := len(pattern) > 0 && pattern[0] == '~'
	for k := 0; k < len(pattern); k++ {
		if pattern[k] == '\\' && k+1 < len(pattern) {
			k++
			out = append(out, pattern[k])
			continue
		}
		if strings.IndexByte("*?[{", pattern[k]) >= 0 {
			magic = true
		}
		out = append(out, pattern[k])
	}
	return string(out), magic
}

const bash = `C:\Program Files\Git\bin\bash.exe`

var hard = []string{
	"fix*", "[ab]", "fix-?ne", "--reason=fix*", "{a,b}", "~", "~/x", "@notes", "@", "x@y",
	`say "hi"`, `a" --force "b`, `"`, `""`, `\`, `\\`, `\"`, `back\slash\`, `ends with \`,
	`C:\Users\me\forge`, `C:\dir\`, `c:"quoted"`, `a: say "x*"`, `\\server\share\x`, `\\server\share\"*"`,
	"", " ", "x y", "it's", "'single'", `$(whoami)`, "`id`", "a;b", "a|b", "a&b", "(x)", "%PATH%",
	"line\nbreak", "tab\there", "naïve ünïcödé", "日本語 * テスト", "-", "--", "--yes", "0", "9*",
}

func TestMSYSCommandLineReadsBackExactly(t *testing.T) {
	check := func(arg string) {
		t.Helper()
		line := MSYSCommandLine([]string{bash, "/c/forge/forge", arg})
		args, expanded := msysParse(line)
		if len(args) != 3 || args[0] != bash || args[1] != "/c/forge/forge" || args[2] != arg || expanded[2] {
			t.Fatalf("%q: the line %s reads back as %q (expanded %v)", arg, line, args, expanded)
		}
	}
	for _, arg := range hard {
		check(arg)
	}
	random := rand.New(rand.NewPCG(1, 2))
	alphabet := []byte("ab:\\\"'*?[]{}~@ ;$-")
	for range 20000 {
		word := make([]byte, random.IntN(9))
		for k := range word {
			word[k] = alphabet[random.IntN(len(alphabet))]
		}
		check(string(word))
	}
}

// The model is MSYS2's rules, not the encoder's: Go's quoting gets what the Windows CI test saw.
func TestTheModelSeesWhatGoQuotingGets(t *testing.T) {
	args, expanded := msysParse(`"` + bash + `" -c "printf '%s\n' \"$@\"" _ fix*`)
	if len(args) != 5 || args[2] != `printf '%s\n' "$@"` || !expanded[4] {
		t.Fatalf("got %q %v", args, expanded)
	}
	args, _ = msysParse(`"` + bash + `" x "a\" --force \"b"`)
	if len(args) != 3 || args[2] != `a" --force "b` {
		t.Fatalf("got %q", args)
	}
	if args, expanded := msysParse(`"` + bash + `" x @notes`); !expanded[2] || args[2] != "@notes" {
		t.Fatalf("an @file is read: got %q %v", args, expanded)
	}
}

func TestMSYSProgram(t *testing.T) {
	for path, want := range map[string]bool{
		`C:\Program Files\Git\bin\bash.exe`:   true,
		`C:\Program Files\Git\usr\bin\sh.exe`: true,
		`C:\msys64\usr\bin\bash.exe`:          true,
		"bash":                                true,
		`C:\Windows\System32\bash.exe`:        false,
		`C:\Program Files\nodejs\npm.cmd`:     false,
		`C:\Windows\System32\cmd.exe`:         false,
		"/usr/bin/python3":                    false,
	} {
		if got := MSYSProgram(path); got != want {
			t.Errorf("MSYSProgram(%q) = %v, want %v", path, got, want)
		}
	}
}
