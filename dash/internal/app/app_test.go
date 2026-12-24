package app

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/forgefind"
	"github.com/Giamme/forge/dash/internal/harness"
	"github.com/Giamme/forge/dash/internal/live"
	"github.com/Giamme/forge/dash/internal/term"
)

func TestARunsFolderComesFromForgesRunList(t *testing.T) {
	// An absolute folder on this system: "/work/plan" is not one on Windows.
	dir := filepath.Join(t.TempDir(), "plan")
	list, err := json.Marshal(map[string]any{"runs": []map[string]string{
		{"key": "3f9a0c1d2e4b", "path": dir, "kind": "plan"},
		{"key": "aaaaaaaaaaaa", "path": "relative", "kind": "solo"},
	}})
	if err != nil {
		t.Fatal(err)
	}
	fetch := func(_ context.Context, path string) ([]byte, error) {
		if path != "/api/runs" {
			t.Errorf("read %s", path)
		}
		return list, nil
	}
	locate := locateRun(fetch)
	run, err := locate(context.Background(), "3f9a0c1d2e4b")
	if err != nil || run != (command.Run{Key: "3f9a0c1d2e4b", Dir: dir, Kind: "plan"}) {
		t.Errorf("found %+v, %v", run, err)
	}
	if _, err := locate(context.Background(), "000000000000"); !errors.Is(err, command.ErrNoRun) {
		t.Errorf("a run forge does not list: %v", err)
	}
	if _, err := locate(context.Background(), "aaaaaaaaaaaa"); err == nil {
		t.Error("a run listed without an absolute folder is refused")
	}
	down := locateRun(func(context.Context, string) ([]byte, error) { return nil, live.ErrDown })
	if _, err := down(context.Background(), "3f9a0c1d2e4b"); !errors.Is(err, command.ErrNoData) {
		t.Errorf("while the data server is down: %v", err)
	}
}

// fakeForge is a forge that answers what forge setup and forge config profile print, and hangs on
// anything else.
func fakeForge(t *testing.T) forgeReader {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("a shell script stands in for forge")
	}
	script := filepath.Join(t.TempDir(), "forge")
	body := `#!/bin/sh
case "$*" in
  "setup show --json") echo '{"agents":["claude"],"answers":{"models":"balanced"},"done":false}' ;;
  "config profile list --json") echo '{"default":{"name":null,"level":null},"profiles":[{"name":"balanced","level":"builtin","default":false},{"name":"lite","level":"builtin","default":false,"problems":["routing: not an object"]}],"errors":["decide.json: not valid JSON"]}' ;;
  "config profile show balanced --json") echo '{"name":"balanced","body":{"routing":{"planner":"sonnet:high"}}}' ;;
  "config profile show lite --json") echo 'not json'; echo 'lite: no such profile' >&2; exit 2 ;;
  "models --json") echo '{"version":1,"models":[{"alias":"opus","usable":true}],"opencode":[]}' ;;
  leaves) sleep 30 & echo 'said' ;;
  doctor) echo 'HARNESS STATUS DETAIL'; echo 'claude found /usr/bin/claude'; exit 1 ;;
  *) sleep 30 ;;
esac
`
	if err := os.WriteFile(script, []byte(body), 0o755); err != nil {
		t.Fatal(err)
	}
	return forgeReader{program: []string{script}, env: os.Environ()}
}

func TestAProgramThatACommandLeavesBehindHoldsNobodyUp(t *testing.T) {
	forge := fakeForge(t)
	began := time.Now()
	out, _, err := forge.output(context.Background(), time.Minute, "leaves")
	if took := time.Since(began); err != nil || strings.TrimSpace(out) != "said" || took > 15*time.Second {
		t.Errorf("a command that is over, while a program of its own keeps the output open: %q, %v, after %v", out, err, took)
	}
}

func TestTheFirstLaunchReadsForgesSetupAndProfiles(t *testing.T) {
	reader := fakeForge(t)
	answer, err := reader.setup(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(answer)
	var got struct {
		Setup struct {
			Answers map[string]any `json:"answers"`
		} `json:"setup"`
		Profiles struct {
			Profiles []map[string]any `json:"profiles"`
			Errors   []string         `json:"errors"`
		} `json:"profiles"`
		Models struct {
			Models []map[string]any `json:"models"`
		} `json:"models"`
	}
	if err := json.Unmarshal(data, &got); err != nil {
		t.Fatal(err)
	}
	if got.Setup.Answers["models"] != "balanced" || len(got.Profiles.Profiles) != 2 || len(got.Models.Models) != 1 {
		t.Fatalf("setup %s", data)
	}
	if body, ok := got.Profiles.Profiles[0]["body"].(map[string]any); !ok || body["routing"] == nil {
		t.Errorf("balanced's routing: %v", got.Profiles.Profiles[0])
	}
	if _, ok := got.Profiles.Profiles[1]["body"]; ok {
		t.Errorf("lite, whose show failed, has a body: %v", got.Profiles.Profiles[1])
	}
	if problems, _ := got.Profiles.Profiles[1]["problems"].([]any); len(problems) != 1 || !slices.Equal(got.Profiles.Errors, []string{"decide.json: not valid JSON"}) {
		t.Errorf("what forge says it cannot use: %s", data)
	}

	out, err := reader.read(context.Background(), ReadTimeout, "doctor")
	if err == nil || !strings.Contains(out, "claude found") {
		t.Errorf("forge doctor exits 1 and its table is kept: %q %v", out, err)
	}
	start := time.Now()
	_, err = reader.read(context.Background(), 200*time.Millisecond, "hang")
	if err == nil || !strings.Contains(err.Error(), "no answer within 200ms") || time.Since(start) > 5*time.Second {
		t.Errorf("a forge that hangs: %v after %s", err, time.Since(start))
	}
	_, err = reader.readJSON(context.Background(), "config", "profile", "show", "lite", "--json")
	if err == nil || err.Error() != "forge config profile show lite --json: exit status 2: lite: no such profile" {
		t.Errorf("an answer that is not JSON: %v", err)
	}
}

// A scan that fails is told with what forge said of it, not with its exit status alone.
func TestAModelScanThatFailsSaysWhatForgeSaid(t *testing.T) {
	root := filepath.Dir(fakeForge(t).program[0])
	body := `#!/bin/sh
case "$*" in
  "models --json") echo '{"version":2}' ;;
  *) echo 'Traceback' >&2; echo 'no room for it' >&2; exit 1 ;;
esac
`
	if err := os.WriteFile(filepath.Join(root, "forge"), []byte(body), 0o755); err != nil {
		t.Fatal(err)
	}
	read := modelsReader(forgefind.Result{State: forgefind.Found, Root: root})
	if out, err := read(context.Background(), ""); err != nil || string(out) != "{\"version\":2}\n" {
		t.Errorf("the list: %q %v", out, err)
	}
	if _, err := read(context.Background(), "scan"); err == nil ||
		err.Error() != "forge models --json --scan: exit status 1: no room for it" {
		t.Errorf("the scan: %v", err)
	}
}

func TestWithoutForgeTheSetupSaysWhy(t *testing.T) {
	_, err := setupReader(forgefind.Result{State: forgefind.Missing})(context.Background())
	if err == nil || err.Error() != "forge was not found" {
		t.Errorf("err %v", err)
	}
}

func TestOnlyRunningHarnessSessionsUseAHarness(t *testing.T) {
	started := time.UnixMilli(1_700_000_000_000)
	ended := started.Add(time.Minute)
	uses := harnessSessions([]term.Info{
		{ID: "a", Title: "codex · app", Dir: "/src/app", Harness: "codex", Running: true, Started: started},
		{ID: "b", Title: "zsh", Running: true},
		{ID: "c", Title: "claude · site", Harness: "claude", Running: false, Ended: &ended},
	})
	if len(uses) != 1 || uses[0] != (harness.Use{Harness: "codex", Kind: "session", Title: "codex · app", Detail: "/src/app",
		Since: 1_700_000_000_000, Session: "a"}) {
		t.Errorf("uses %+v", uses)
	}
}

func TestTheUpdatesToldAreTheReadyOnesTheUserDidNotSkip(t *testing.T) {
	report := harness.Report{
		Scan: harness.Scan{Harnesses: []harness.Found{
			{ID: "codex", Version: "0.164.2", Channel: harness.Install{Name: "npm under nvm"}},
			{ID: "claude", Version: "2.3.0"},
			{ID: "gemini", Version: "1.0.0"},
		}},
		Newest: map[string]harness.Newest{
			"codex":  {Version: "0.165.0", State: harness.UpdateReady},
			"claude": {Version: "2.4.0", State: harness.UpdateReady},
			"gemini": {Version: "1.0.0", State: harness.Current},
		},
	}
	got := readyUpdates(report, func(key string) string {
		if key == harness.SkipSetting+"claude" {
			return "2.4.0"
		}
		return ""
	})
	if len(got) != 1 || got[0].Harness != "codex" || got[0].Version != "0.165.0" || got[0].Installed != "0.164.2" || got[0].Channel != "npm under nvm" {
		t.Fatalf("%+v", got)
	}
}
