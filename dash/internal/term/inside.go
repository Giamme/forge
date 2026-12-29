package term

import (
	"regexp"
	"strings"
)

// interpreters run a script, whose name says more than theirs.
var interpreters = regexp.MustCompile(`^(node|nodejs|deno|bun|python[0-9.]*|ruby|perl|php|bash|zsh|sh|dash|ksh|fish)$`)

// plainWord is a word of a command that is told with its name ("npm run dev"): no path, no option, no value
// that could be a secret.
var plainWord = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:@+-]*$`)

const (
	maxRunsWords = 3
	maxRuns      = 40
)

// runsOf is what a command is called while it runs: its name and the plain words right after it, "npm run dev"
// or "cargo test". A script goes by its own name, not by its interpreter's.
func runsOf(argv []string) string {
	if len(argv) == 0 {
		return ""
	}
	// Some programs write their own title over their arguments: "npm run dev".
	if words := strings.Fields(argv[0]); len(argv) == 1 && len(words) > 1 && !strings.ContainsAny(words[0], `/\`) {
		argv = words
	}
	name := programName(strings.TrimPrefix(argv[0], "-"))
	rest := argv[1:]
	if interpreters.MatchString(name) {
		for i, arg := range rest {
			if arg == "-m" && i+1 < len(rest) {
				name, rest = rest[i+1], rest[i+2:]
				break
			}
			if strings.HasPrefix(arg, "-") {
				if arg == "-c" || arg == "-e" {
					break // a line of code, not a script
				}
				continue
			}
			name, rest = scriptName(arg), rest[i+1:]
			break
		}
	}
	out := name
	for i, word := range rest {
		if i+1 >= maxRunsWords || !plainWord.MatchString(word) || len(out)+1+len(word) > maxRuns {
			break
		}
		out += " " + word
	}
	return out
}

// scriptName is a script's name without its folder and its ending. A package's own entry goes by the package:
// npm's /usr/lib/node_modules/npm/bin/npm-cli.js is npm.
func scriptName(path string) string {
	parts := strings.FieldsFunc(path, func(r rune) bool { return r == '/' || r == '\\' })
	if len(parts) == 0 {
		return path
	}
	base := parts[len(parts)-1]
	if at := strings.LastIndexByte(base, '.'); at > 0 {
		base = base[:at]
	}
	base = strings.TrimSuffix(base, "-cli")
	if len(parts) > 1 && (base == "index" || base == "cli" || base == "main" || base == "__main__") {
		for i := len(parts) - 2; i >= 0; i-- {
			if parts[i] != "bin" && parts[i] != "dist" && parts[i] != "lib" && parts[i] != "src" {
				return parts[i]
			}
		}
	}
	return base
}
