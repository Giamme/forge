package extensions

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

const triggering = `{"forge_dash_extension": 1, "id": "triggering", "name": "Triggering",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {"runs": "read", "programs": ["forge-test-tool"]},
  "actions": {
    "note": {"title": "Note", "run": ["forge-test-tool", "echo", "{branch}"], "fields": {"branch": {"pattern": "^[a-z/]{1,40}$"}}},
    "open-pr": {"title": "Open a pull request", "run": ["forge-test-tool", "echo", "{branch}"], "changes": true,
      "fields": {"branch": {"pattern": "^[a-z/]{1,40}$"}}}
  },
  "on": [
    {"event": "run.ended", "when": {"outcome": "finished"}, "act": "note", "fields": {"branch": "{event.branch}"}, "title": "Note the branch"},
    {"event": "run.ended", "when": {"outcome": "finished"}, "act": "open-pr", "fields": {"branch": "{event.branch}"}, "title": "Open a pull request"}
  ]}`

func ended(seq int64, at time.Time, outcome string) RunEvent {
	return RunEvent{Seq: seq, Name: "run.ended", At: at.UnixMilli(), Data: map[string]any{"run": "r1", "outcome": outcome, "branch": "feat/login", "goal": "x"}}
}

func TestAnEventFiresItsTriggersOnceWithinTheLimits(t *testing.T) {
	toolPath(t)
	l := newLab(t, nil)
	e := l.on("triggering", triggering, "index.html")
	if len(e.Problems) > 0 || len(e.Triggers) != 2 || e.Triggers[1].Line != "forge-test-tool echo {branch}" || !e.Triggers[1].Changes || e.Triggers[1].Auto {
		t.Fatalf("the extension: %+v %+v", e.Problems, e.Triggers)
	}
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)

	if got := l.m.Fire(ended(1, now, "failed"), now); len(got) != 0 {
		t.Fatalf("a failed run fired %+v", got)
	}
	got := l.m.Fire(ended(2, now.Add(-time.Minute), "finished"), now)
	if len(got) != 2 || got[0].Act.Changes || !got[1].Act.Changes || got[1].Auto || got[0].Label() != "run.ended #2" {
		t.Fatalf("fired %+v", got)
	}
	if shown := strings.Join(got[0].Act.Shown, " "); shown != "forge-test-tool echo feat/login" {
		t.Fatalf("the filled line: %s", shown)
	}
	result, err := l.m.RunRead(context.Background(), got[0])
	if err != nil || result.Code != 0 || !strings.Contains(result.Stdout, "feat/login") {
		t.Fatalf("the read: %+v %v", result, err)
	}
	if again := l.m.Fire(ended(2, now.Add(-time.Minute), "finished"), now); len(again) != 0 {
		t.Fatalf("the same event fired again: %+v", again)
	}

	// Too old: missed, and listed.
	if old := l.m.Fire(ended(3, now.Add(-11*time.Minute), "finished"), now); len(old) != 0 {
		t.Fatalf("an old event fired %+v", old)
	}
	e = l.one(e.Key, "")
	if len(e.Fired) != 2 || e.Fired[0].Outcome != FiredMissed || e.Fired[0].Seq != 3 {
		t.Fatalf("missed: %+v", e.Fired)
	}

	// Ten firings an hour: two came already; four events of two each fill it.
	fired := 2
	for seq := int64(10); seq < 20; seq++ {
		fired += len(l.m.Fire(ended(seq, now, "finished"), now))
	}
	if fired != TriggerPerHour {
		t.Fatalf("%d fired in the hour", fired)
	}
	if e = l.one(e.Key, ""); e.Fired[0].Outcome != FiredLimited {
		t.Fatalf("limited: %+v", e.Fired[0])
	}
	later := now.Add(61 * time.Minute)
	if got := l.m.Fire(ended(30, later, "finished"), later); len(got) != 2 {
		t.Fatalf("an hour later: %+v", got)
	}
}

func TestOnlyTheUserLetsAChangeRunWithoutAskingAndAChangedLineTurnsItOff(t *testing.T) {
	toolPath(t)
	l := newLab(t, nil)
	e := l.on("triggering", triggering, "index.html")
	project := l.project
	if _, err := l.m.SetAuto(e.Key, project, 0, true); !errors.Is(err, ErrNotOn) {
		t.Fatalf("a read's switch: %v", err)
	}
	// The page names the project as git writes its path, with / on Windows too.
	if _, err := l.m.SetAuto(e.Key, filepath.ToSlash(project), 1, true); err != nil {
		t.Fatal(err)
	}
	if e = l.one(e.Key, project); !e.Triggers[1].Auto {
		t.Fatalf("on in the project: %+v", e.Triggers)
	}
	if e = l.one(e.Key, ""); e.Triggers[1].Auto {
		t.Fatal("on in another project")
	}
	now := time.Now()
	ev := ended(1, now, "finished")
	ev.Data["project"] = project
	if got := l.m.Fire(ev, now); len(got) != 2 || !got[1].Auto {
		t.Fatalf("fired %+v", got)
	}
	// A new line for the action: the switch is off, and the card asks again.
	writeExtension(t, filepath.Join(Dir(filepath.Join(l.config, "prefs.json")), "triggering"),
		strings.Replace(triggering, `"run": ["forge-test-tool", "echo", "{branch}"], "changes": true`, `"run": ["forge-test-tool", "echo", "--force", "{branch}"], "changes": true`, 1), "index.html")
	e = l.one(e.Key, project)
	if e, err := l.m.Allow(e.Key, project, e.Digest); err != nil || e.Triggers[1].Auto {
		t.Fatalf("after a new line: %v %+v", err, e.Triggers)
	}
	ev.Seq = 2
	if got := l.m.Fire(ev, now); len(got) != 2 || got[1].Auto {
		t.Fatalf("fired after a new line: %+v", got)
	}
}

func TestTheCheckReadsTriggers(t *testing.T) {
	var m map[string]any
	_ = json.Unmarshal([]byte(triggering), &m)
	on := []map[string]any{
		{"event": "run.ended", "when": map[string]any{"color": "red"}, "act": "note", "fields": map[string]any{"branch": "{event.branch}"}, "title": "a"},
		{"event": "task.failed", "act": "note", "fields": map[string]any{"branch": "{event.branch}"}, "title": "b"},
		{"event": "run.ended", "act": "note", "fields": map[string]any{"branch": "NOT A BRANCH"}, "title": "c"},
		{"event": "run.ended", "act": "note", "title": "d"},
		{"event": "run.ended", "act": "gone", "title": "e"},
	}
	m["on"] = on
	data, _ := json.Marshal(m)
	_, problems := Check(fsWith(string(data)), "")
	var said []string
	for _, p := range problems {
		said = append(said, p.Field+": "+p.Problem)
	}
	want := []string{
		`/on/0/when/color: run.ended carries no field "color"`,
		`/on/1/fields/branch: task.failed carries no field "branch"`,
		`/on/2/fields/branch: "NOT A BRANCH" does not match the field's pattern ^[a-z/]{1,40}$`,
		`/on/3/fields: the action "note" needs the field "branch"`,
		`/on/4/act: there is no action "gone" in this extension`,
	}
	for _, w := range want {
		if !strings.Contains(strings.Join(said, "\n"), w) {
			t.Errorf("no %q in\n%s", w, strings.Join(said, "\n"))
		}
	}
}

// fsWith is an extension folder holding this manifest and an empty page.
func fsWith(manifest string) fstest.MapFS {
	return fstest.MapFS{
		ManifestName: {Data: []byte(manifest)},
		"index.html": {Data: []byte("<!doctype html><title>x</title>")},
	}
}
