// A stand-in gh for the extensions' end-to-end pass and the lab: it answers as gh does from an invented
// repository (world.mjs, shop.mjs), which a changing command changes, and it reaches no network. The program is
// a shell around that: it unpacks the scripts beside itself and runs them with node. What the CI extension asks
// is answered here, from the JSON files in gh-fixtures beside it. gh-mode beside it makes gh fail, signed-out for
// one, and gh-calls.log keeps the commands that changed something.
package main

import (
	"crypto/sha256"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

//go:embed *.mjs diffs pictures
var scripts embed.FS

func main() {
	self, err := os.Executable()
	if err != nil {
		os.Exit(2)
	}
	here := filepath.Dir(self)
	args := os.Args[1:]
	if ofCI(args) {
		os.Exit(run(here, args))
	}
	code, err := world(here, args)
	if err != nil {
		fmt.Fprintln(os.Stderr, "the stand-in gh:", err)
	}
	os.Exit(code)
}

// ofCI says whether a command is one of the CI extension's; the log of a job of the invented repository, whose
// numbers are longer, is not.
func ofCI(args []string) bool {
	if len(args) == 0 || (args[0] != "run" && args[0] != "workflow") {
		return false
	}
	return len(flag(args, "--job")) < 5
}

// world hands a command to cli.mjs.
func world(here string, args []string) (int, error) {
	folder, err := unpack(here)
	if err != nil {
		return 2, err
	}
	cmd := exec.Command("node", append([]string{filepath.Join(folder, "cli.mjs"), here}, args...)...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	err = cmd.Run()
	var ended *exec.ExitError
	if errors.As(err, &ended) {
		return ended.ExitCode(), nil
	}
	if err != nil {
		return 2, err
	}
	return 0, nil
}

// unpack writes the scripts to a folder beside the program, once: several commands run at the same time.
func unpack(here string) (string, error) {
	sum := sha256.New()
	files := map[string][]byte{}
	err := fs.WalkDir(scripts, ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, err := scripts.ReadFile(path)
		files[path] = data
		fmt.Fprintf(sum, "%s %d\n%s", path, len(data), data)
		return err
	})
	if err != nil {
		return "", err
	}
	folder := filepath.Join(here, fmt.Sprintf("gh-scripts-%x", sum.Sum(nil)[:6]))
	if _, err := os.Stat(folder); err == nil {
		return folder, nil
	}
	draft, err := os.MkdirTemp(here, "gh-scripts-")
	if err != nil {
		return "", err
	}
	for path, data := range files {
		to := filepath.Join(draft, filepath.FromSlash(path))
		if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
			return "", err
		}
		if err := os.WriteFile(to, data, 0o600); err != nil {
			return "", err
		}
	}
	if err := os.Rename(draft, folder); err != nil {
		_ = os.RemoveAll(draft) // another command was first
	}
	_, err = os.Stat(folder)
	return folder, err
}

func flag(args []string, name string) string {
	for i, a := range args {
		if a == name && i+1 < len(args) {
			return args[i+1]
		}
	}
	return ""
}

// run answers the CI extension's commands: workflows, runs (a branch's too), a run, a job's log.
func run(here string, args []string) int {
	words := strings.Join(args, " ")
	fixture := func(name string) int {
		data, err := os.ReadFile(filepath.Join(here, "gh-fixtures", name))
		if err != nil {
			fmt.Fprintf(os.Stderr, "no fixture %s\n", name)
			return 1
		}
		os.Stdout.Write(data)
		return 0
	}
	switch {
	case len(args) >= 2 && args[0] == "workflow" && args[1] == "list":
		return fixture("workflows.json")
	case len(args) >= 3 && args[0] == "workflow" && args[1] == "view":
		return fixture("workflow-" + args[2] + ".yml")
	case len(args) >= 2 && args[0] == "run" && args[1] == "list":
		return runsOn(here, flag(args, "--branch"))
	case len(args) >= 3 && args[0] == "run" && args[1] == "view" && args[2] == "--job":
		return fixture("job-" + flag(args, "--job") + ".log")
	case len(args) >= 3 && args[0] == "run" && args[1] == "view":
		return fixture("run-" + args[2] + ".json")
	}
	// A change: kept for the pass to read, with what came in on stdin.
	line := words
	if args[0] == "workflow" && len(args) > 1 && args[1] == "run" {
		body, _ := io.ReadAll(os.Stdin)
		line += " <<< " + strings.ReplaceAll(string(body), "\n", "\\n")
	}
	f, err := os.OpenFile(filepath.Join(here, "gh-calls.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return 1
	}
	defer f.Close()
	fmt.Fprintln(f, line)
	fmt.Printf("✓ %s\n", words)
	return 0
}

// runsOn answers the CI runs, those of a branch only when one is given.
func runsOn(here, branch string) int {
	data, err := os.ReadFile(filepath.Join(here, "gh-fixtures", "runs.json"))
	if err != nil {
		return 1
	}
	var runs []map[string]any
	if json.Unmarshal(data, &runs) != nil {
		return 1
	}
	kept := []map[string]any{}
	for _, r := range runs {
		if branch == "" || r["headBranch"] == branch {
			kept = append(kept, r)
		}
	}
	out, _ := json.Marshal(kept)
	os.Stdout.Write(out)
	return 0
}
