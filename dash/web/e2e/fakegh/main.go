// A stand-in gh for the extensions' end-to-end pass (#370): it answers the GitHub extension's read
// actions from the JSON files in gh-fixtures beside it, writes each changing command to gh-calls.log,
// and plays signed out or outside a repository when gh-mode beside it says so. It reaches no network.
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

func main() {
	self, err := os.Executable()
	if err != nil {
		os.Exit(2)
	}
	here := filepath.Dir(self)
	mode, _ := os.ReadFile(filepath.Join(here, "gh-mode"))
	os.Exit(run(here, strings.TrimSpace(string(mode)), os.Args[1:]))
}

func run(here, mode string, args []string) int {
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
	flag := func(name string) string {
		for i, a := range args {
			if a == name && i+1 < len(args) {
				return args[i+1]
			}
		}
		return ""
	}
	switch {
	case words == "auth status":
		if mode == "signed-out" {
			fmt.Fprintln(os.Stderr, "You are not logged into any GitHub hosts. To log in, run: gh auth login")
			return 1
		}
		fmt.Println("github.com\n  ✓ Logged in to github.com account e2e (keyring)")
		return 0
	case len(args) >= 2 && args[0] == "repo" && args[1] == "view":
		if mode == "no-repo" {
			fmt.Fprintln(os.Stderr, "no git remotes found")
			return 1
		}
		return fixture("repo.json")
	case len(args) >= 2 && args[1] == "list" && (args[0] == "pr" || args[0] == "issue"):
		if m := flag("--milestone"); m != "" {
			return fixture("milestone-issues.json")
		}
		return filtered(here, args[0]+"s.json", strings.ToUpper(flag("--state")), flag("--head"))
	case len(args) >= 3 && (args[0] == "pr" || args[0] == "issue") && args[1] == "view":
		return fixture(args[0] + "-" + args[2] + ".json")
	case len(args) >= 3 && args[0] == "pr" && args[1] == "diff":
		return fixture("pr-" + args[2] + ".diff")
	case len(args) >= 2 && args[0] == "api" && strings.HasSuffix(strings.Split(args[1], "?")[0], "/milestones"):
		return fixture("milestones.json")
	// The CI extension's reads (#377): workflows, runs (a branch's too), a run, a job's log.
	case len(args) >= 2 && args[0] == "workflow" && args[1] == "list":
		return fixture("workflows.json")
	case len(args) >= 3 && args[0] == "workflow" && args[1] == "view":
		return fixture("workflow-" + args[2] + ".yml")
	case len(args) >= 2 && args[0] == "run" && args[1] == "list":
		return runsOn(here, flag("--branch"))
	case len(args) >= 3 && args[0] == "run" && args[1] == "view" && args[2] == "--job":
		return fixture("job-" + flag("--job") + ".log")
	case len(args) >= 3 && args[0] == "run" && args[1] == "view":
		return fixture("run-" + args[2] + ".json")
	case words == "label list --limit 200 --json name,color,description":
		return fixture("labels.json")
	case len(args) >= 2 && (args[0] == "pr" || args[0] == "issue" || args[0] == "run" || args[0] == "workflow"):
		// A change: kept for the pass to read, with what came in on stdin.
		line := words
		if flag("--body-file") == "-" || (args[0] == "workflow" && args[1] == "run") {
			body, _ := io.ReadAll(os.Stdin)
			line += " <<< " + strings.ReplaceAll(string(body), "\n", "\\n")
		}
		f, err := os.OpenFile(filepath.Join(here, "gh-calls.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		if err != nil {
			return 1
		}
		fmt.Fprintln(f, line)
		f.Close()
		fmt.Printf("✓ %s\n", words)
		return 0
	}
	fmt.Fprintf(os.Stderr, "the stand-in gh does not know: %s\n", words)
	return 1
}

// filtered answers a list fixture with the rows of a state (OPEN, CLOSED, MERGED; ALL or none for every
// row), and of a head branch when one is given.
func filtered(here, name, state, head string) int {
	data, err := os.ReadFile(filepath.Join(here, "gh-fixtures", name))
	if err != nil {
		return 1
	}
	var rows []map[string]any
	if json.Unmarshal(data, &rows) != nil {
		return 1
	}
	out := []map[string]any{}
	for _, row := range rows {
		if (state == "" || state == "ALL" || row["state"] == state) && (head == "" || row["headRefName"] == head) {
			out = append(out, row)
		}
	}
	_ = json.NewEncoder(os.Stdout).Encode(out)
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
