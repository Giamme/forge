package cli

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/Giamme/forge/dash/internal/launcher"
	"github.com/Giamme/forge/dash/internal/paths"
	"github.com/Giamme/forge/dash/internal/themes"
)

// ExitTheme is theme check's and theme add's exit code when a file has problems.
const ExitTheme = 5

// theme is `forge dash theme schema|check|add|dir`: what a person or a model needs to write a theme
// the app takes, without the app running.
func theme(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageError(stderr, "theme needs schema, check FILE…, add FILE or dir")
	}
	schema, err := themes.Load()
	if err != nil {
		fmt.Fprintf(stderr, "forge dash: error: %v\n", err)
		return launcher.ExitState
	}
	switch args[0] {
	case "schema":
		_, _ = stdout.Write(themes.SchemaJSON)
		return launcher.ExitOK
	case "dir":
		dir, err := themesDir()
		if err != nil {
			fmt.Fprintf(stderr, "forge dash: error: %v\n", err)
			return launcher.ExitState
		}
		fmt.Fprintln(stdout, dir)
		return launcher.ExitOK
	case "check":
		flags, files, err := options(args[1:], nil, map[string]bool{"json": true})
		if err != nil {
			return usageError(stderr, "%v", err)
		}
		if len(files) == 0 {
			return usageError(stderr, "theme check needs a file")
		}
		return themeCheck(schema, files, flags["json"] == "true", stdout, stderr)
	case "add":
		if len(args) != 2 {
			return usageError(stderr, "theme add takes one file")
		}
		return themeAdd(schema, args[1], stdout, stderr)
	}
	return usageError(stderr, "unknown theme command: %s", args[0])
}

func themesDir() (string, error) {
	dir, err := paths.ConfigDir()
	if err != nil {
		return "", fmt.Errorf("cannot find the settings folder: %w", err)
	}
	return themes.Dir(filepath.Join(dir, "prefs.json")), nil
}

func themeCheck(schema *themes.Schema, files []string, asJSON bool, stdout, stderr io.Writer) int {
	code := launcher.ExitOK
	results := map[string]themes.Result{}
	for _, file := range files {
		data, err := os.ReadFile(file)
		r := themes.Result{Problems: []string{}, Warnings: []string{}}
		if err != nil {
			r.Problems = append(r.Problems, "it cannot be read: "+err.Error())
		} else {
			r = schema.Check(data)
		}
		if !r.OK() {
			code = ExitTheme
		}
		results[file] = r
		if !asJSON {
			report(stdout, file, r)
		}
	}
	if asJSON {
		body, _ := json.MarshalIndent(results, "", "  ")
		fmt.Fprintln(stdout, string(body))
	}
	return code
}

func report(out io.Writer, file string, r themes.Result) {
	if r.OK() {
		fmt.Fprintf(out, "%s: a theme the app takes (%s)\n", file, r.Name)
	} else {
		fmt.Fprintf(out, "%s: %d problem(s), the app would not take it\n", file, len(r.Problems))
	}
	for _, p := range r.Problems {
		fmt.Fprintf(out, "  problem: %s\n", p)
	}
	for _, w := range r.Warnings {
		fmt.Fprintf(out, "  warning: %s\n", w)
	}
}

func themeAdd(schema *themes.Schema, file string, stdout, stderr io.Writer) int {
	data, err := os.ReadFile(file)
	if err != nil {
		fmt.Fprintf(stderr, "forge dash: %s cannot be read: %v\n", file, err)
		return ExitTheme
	}
	r := schema.Check(data)
	if !r.OK() {
		report(stderr, file, r)
		return ExitTheme
	}
	dir, err := themesDir()
	if err != nil {
		fmt.Fprintf(stderr, "forge dash: error: %v\n", err)
		return launcher.ExitState
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		fmt.Fprintf(stderr, "forge dash: error: %v\n", err)
		return launcher.ExitState
	}
	name := filepath.Base(file)
	if !strings.HasSuffix(strings.ToLower(name), ".json") {
		name += ".json"
	}
	to := filepath.Join(dir, name)
	if err := os.WriteFile(to, data, 0o600); err != nil {
		fmt.Fprintf(stderr, "forge dash: error: %v\n", err)
		return launcher.ExitState
	}
	report(stdout, file, r)
	fmt.Fprintf(stdout, "Copied to %s: Settings, Themes offers it as %q.\n", to, r.Name)
	return launcher.ExitOK
}
