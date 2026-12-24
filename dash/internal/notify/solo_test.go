package notify

import (
	"strings"
	"testing"
)

func TestARunOfOneTaskHasOneNoteThatSaysHowItEnded(t *testing.T) {
	ended := func(role string, exit any) map[string]any {
		state := "done"
		if exit == nil {
			state = "orphaned"
		}
		return map[string]any{"role": role, "state": state, "exit_code": exit}
	}
	dwarf := []map[string]any{ended("solo", 0), ended("dwarf", 0)}
	both := append(dwarf[:2:2], ended("qa", 0))
	for name, c := range map[string]struct {
		status string
		task   map[string]any
		want   string
	}{
		"it passed": {"PASS", map[string]any{"executions": both}, "green | Finished: Add a search box | shop · the change passed its review and is in your files"},
		"it changed nothing": {"NOCHANGES", map[string]any{"executions": dwarf, "stopped": map[string]any{"why": "empty", "said": "It is there already."}},
			"hollow-green | Nothing changed: Add a search box | shop · its dwarf ended without changing anything"},
		"it asked something": {"NOCHANGES", map[string]any{"executions": dwarf, "stopped": map[string]any{"why": "empty", "said": "There are two lists.", "asks": "Which list?"}},
			"hollow-green | Nothing changed: Add a search box | shop · its dwarf asks: Which list?"},
		"it failed": {"FAIL", map[string]any{"executions": both, "findings": map[string]any{"confirmed": 2, "worst": "P1"}},
			"red | Failed: Add a search box | shop · the change failed its review · 2 findings, the worst P1"},
		"it broke": {"ERROR", map[string]any{"executions": append(dwarf[:1:1], ended("dwarf", 1)), "stopped": map[string]any{"why": "error", "said": "segmentation fault"}},
			"red | Failed: Add a search box | shop · its dwarf stopped with an error"},
		"it could not start": {"ERROR", map[string]any{"executions": []any{}, "stopped": map[string]any{"why": "error", "said": "forge: unknown model 'opsu'"}},
			"red | Could not start: Add a search box | shop · Unknown model 'opsu'"},
		"it took too long": {"TIMEOUT", map[string]any{"executions": append(dwarf[:2:2], ended("qa", 124))}, "red | Failed: Add a search box | shop · its reviewer ran out of time"},
		"it met a limit": {"INFRA", map[string]any{"executions": append(dwarf[:1:1], ended("dwarf", 8)), "infra": map[string]any{"cause": "usage_limit", "harness": "claude"}},
			"hollow-amber | Stopped: Add a search box | shop · Claude's usage limit is reached"},
		"it is signed out": {"INFRA", map[string]any{"executions": append(dwarf[:1:1], ended("dwarf", 8)), "infra": map[string]any{"cause": "auth", "harness": "claude", "needs_you": true}},
			"hollow-red | Stopped: Add a search box | shop · Claude is not signed in"},
		"it was cut off": {"INTERRUPTED", map[string]any{"executions": append(dwarf[:1:1], ended("dwarf", nil))}, "hollow-amber | Stopped: Add a search box | shop · its dwarf was cut off"},
		"files changed under its review": {"INVALIDATED", map[string]any{"executions": both},
			"hollow-amber | Stopped: Add a search box | shop · files changed while the review read them, so it does not count"},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			f.settings[SettingPrefix+TaskFailed] = true // its task's failure is not told beside it
			r := run{key: "a1", kind: "solo", goal: "Add a search box", repo: "/src/shop", tasks: []task{{"solo", "RUNNING", "Add a search box"}}, atWork: "solo"}
			f.look(r)
			c.task["id"] = "solo"
			f.forge.tasks = []map[string]any{c.task}
			r.tasks, r.atWork = []task{{"solo", c.status, "Add a search box"}}, ""
			notes := f.look(r)
			if says(notes) != c.want || notes[0].Kind != RunEnded || notes[0].Task != "" {
				t.Fatalf("%+v", notes)
			}
			var names []string
			for _, event := range f.sentEvents() {
				names = append(names, event.Name)
			}
			want := EventTaskStatus + " " + EventRunEnded
			if brokenStatus[c.status] {
				want = EventTaskStatus + " " + EventTaskFailed + " " + EventRunEnded
			}
			if got := strings.Join(names, " "); got != want {
				t.Fatalf("extensions hear all of it: %s", got)
			}
		})
	}
}

func TestARunOfOneTaskThatIsRunAgainIsToldAgain(t *testing.T) {
	f := newFixture(t)
	stands := func(status string) run {
		return run{key: "a1", kind: "solo", goal: "Add a search box", repo: "/src/shop", tasks: []task{{"solo", status, ""}}}
	}
	f.look(stands("RUNNING"))
	if got := says(f.look(stands("INTERRUPTED"))); got != "hollow-amber | Stopped: Add a search box | shop · the run was cut off before its work began" {
		t.Fatal(got)
	}
	f.look(stands("RUNNING"))
	if got := says(f.look(stands("PASS"))); got != "green | Finished: Add a search box | shop · the change passed its review and is in your files" {
		t.Fatal(got)
	}
	// One that was too quick to be seen at work is told by its state alone.
	f.forge.failing = true
	if got := says(f.look(stands("NOCHANGES"))); got != "hollow-green | Nothing changed: Add a search box | shop · its dwarf ended without changing anything" {
		t.Fatal(got)
	}
}

func TestAFailedRunOfOneTaskIsToldToWhoWantsFailuresAlone(t *testing.T) {
	f := newFixture(t)
	f.settings[SettingPrefix+RunEnded], f.settings[SettingPrefix+TaskFailed] = false, true
	r := run{key: "a1", kind: "solo", goal: "Add a search box", repo: "/src/shop", tasks: []task{{"solo", "RUNNING", ""}}}
	f.look(r)
	r.tasks = []task{{"solo", "FAIL", ""}}
	if notes := f.look(r); len(notes) != 1 || notes[0].Kind != TaskFailed || notes[0].Title != "Failed: Add a search box" {
		t.Fatalf("%+v", notes)
	}
}
