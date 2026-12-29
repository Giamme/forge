package harness

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"path/filepath"
	"sort"
	"strings"
)

// Use is something that uses a harness now: a session the app opened in a terminal (F4), or an agent
// of a forge run (a dwarf or a reviewer running on it). An update waits until a harness has none.
type Use struct {
	Harness string `json:"harness"`
	Kind    string `json:"kind"` // session or agent
	Title   string `json:"title"`
	Detail  string `json:"detail,omitempty"`
	Model   string `json:"model,omitempty"`
	Since   int64  `json:"since,omitempty"` // epoch milliseconds
	Session string `json:"session,omitempty"`
	Run     string `json:"run,omitempty"`
	Task    string `json:"task,omitempty"`
}

// AgentUses are forge's agents running now, read through forge's own data (forge-ui's JSON API): the
// run list, then each run with a task running.
func AgentUses(ctx context.Context, fetch func(context.Context, string) ([]byte, error)) ([]Use, error) {
	body, err := fetch(ctx, "/api/runs")
	if err != nil {
		return nil, err
	}
	var list struct {
		Runs []struct {
			Key    string         `json:"key"`
			Counts map[string]int `json:"counts"`
		} `json:"runs"`
	}
	if err := json.Unmarshal(body, &list); err != nil {
		return nil, fmt.Errorf("forge's run list: %w", err)
	}
	uses := []Use{}
	for _, run := range list.Runs {
		if run.Counts["RUNNING"] == 0 {
			continue
		}
		body, err := fetch(ctx, "/api/runs/"+url.PathEscape(run.Key))
		if err != nil {
			return nil, err
		}
		uses = append(uses, runUses(run.Key, body)...)
	}
	sort.SliceStable(uses, func(i, j int) bool { return uses[i].Since < uses[j].Since })
	return uses, nil
}

// RunsAtWork are the runs that a forge command works on now, each as a person knows it, but for those in seen. A run is at work
// between two of its agents too: while forge checks what one made, sets the next task up, or takes the work into a branch.
func RunsAtWork(ctx context.Context, fetch func(context.Context, string) ([]byte, error), seen map[string]bool) ([]string, error) {
	body, err := fetch(ctx, "/api/runs")
	if err != nil {
		return nil, err
	}
	var list struct {
		Runs []struct {
			Key    string    `json:"key"`
			Goal   *string   `json:"goal"`
			AtWork *struct{} `json:"at_work"`
		} `json:"runs"`
	}
	if err := json.Unmarshal(body, &list); err != nil {
		return nil, fmt.Errorf("forge's run list: %w", err)
	}
	var names []string
	for _, run := range list.Runs {
		if run.AtWork == nil || seen[run.Key] {
			continue
		}
		name := run.Key
		if run.Goal != nil && *run.Goal != "" {
			name = shorten(*run.Goal, 60)
		}
		names = append(names, "the run “"+name+"”")
	}
	return names, nil
}

// shorten is a text of at most n letters.
func shorten(text string, n int) string {
	if letters := []rune(text); len(letters) > n {
		return strings.TrimSpace(string(letters[:n-1])) + "…"
	}
	return text
}

type execution struct {
	ID      string   `json:"id"`
	Role    string   `json:"role"`
	State   string   `json:"state"`
	Started *float64 `json:"started"`
	Model   *struct {
		Alias   *string `json:"alias"`
		Harness *string `json:"harness"`
	} `json:"model"`
}

// runUses are the agents of one run's answer that run now.
func runUses(key string, body []byte) []Use {
	var run struct {
		Goal  *string `json:"goal"`
		Repo  *string `json:"repo"`
		Tasks []struct {
			ID         string      `json:"id"`
			Executions []execution `json:"executions"`
		} `json:"tasks"`
		Timeline struct {
			Runs          []execution `json:"runs"`
			Verifications []execution `json:"verifications"`
		} `json:"timeline"`
	}
	if json.Unmarshal(body, &run) != nil {
		return nil
	}
	detail := ""
	if run.Repo != nil {
		detail = filepath.Base(*run.Repo)
	}
	if run.Goal != nil && *run.Goal != "" {
		detail = *run.Goal
	}
	seen := map[string]bool{}
	var uses []Use
	add := func(task string, e execution) {
		if e.State != "running" || e.Model == nil || e.Model.Harness == nil || seen[e.ID] {
			return
		}
		seen[e.ID] = true
		title := e.Role
		if task != "" {
			title = task + " · " + e.Role
		}
		use := Use{Harness: *e.Model.Harness, Kind: "agent", Title: title, Detail: detail, Run: key, Task: task}
		if e.Model.Alias != nil {
			use.Model = *e.Model.Alias
		}
		if e.Started != nil {
			use.Since = int64(*e.Started * 1000)
		}
		uses = append(uses, use)
	}
	for _, task := range run.Tasks {
		for _, e := range task.Executions {
			add(task.ID, e)
		}
	}
	for _, e := range append(run.Timeline.Runs, run.Timeline.Verifications...) {
		add("", e)
	}
	return uses
}
