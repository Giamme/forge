package notify

import (
	"encoding/json"
	"os"
	"testing"
)

// testdata/words.json has what the page and the notes must say alike. The page's test (web/src/lib/notice-words.test.ts)
// reads it too.
func TestTheNotesSpeakOfARunAsItsPageDoes(t *testing.T) {
	raw, err := os.ReadFile("testdata/words.json")
	if err != nil {
		t.Fatal(err)
	}
	var said struct {
		Asks []struct {
			Name  string     `json:"name"`
			Task  taskDetail `json:"task"`
			Title string     `json:"title"`
		} `json:"asks"`
		Waits []struct {
			Task        taskState `json:"task"`
			Title, Meta string
		} `json:"waits"`
		Stops []struct {
			stop
			Says string `json:"says"`
		} `json:"stops"`
		Groups []struct {
			Group group  `json:"group"`
			Says  string `json:"says"`
			Lamp  string `json:"lamp"`
		} `json:"groups"`
		Reviews []struct {
			Verdict, Says, Lamp string
		} `json:"reviews"`
		Unreviewed []struct {
			Infra      stop `json:"infra"`
			Says, Lamp string
		} `json:"unreviewed"`
		States []struct {
			Name  string  `json:"name"`
			Run   summary `json:"run"`
			State string  `json:"state"`
		} `json:"states"`
		Logs []struct {
			Said, Word string
		} `json:"logs"`
		Splits []struct {
			Split      split `json:"split"`
			Title, Why string
		} `json:"splits"`
		Solo []struct {
			Name, Status, Says string
			Steps              []*int `json:"steps"` // the exit code of its dwarf and of its reviewer, null of one that was cut off
			Infra              *stop  `json:"infra"`
		} `json:"solo"`
	}
	if err := json.Unmarshal(raw, &said); err != nil {
		t.Fatal(err)
	}
	var kinds struct {
		Asks []struct {
			Task taskState `json:"task"`
		} `json:"asks"`
	}
	if err := json.Unmarshal(raw, &kinds); err != nil {
		t.Fatal(err)
	}
	run := summary{Key: "k1", Goal: "Import the ledger", RepoRoot: "/src/ledger"}
	for i, c := range said.Asks {
		d := &detail{Tasks: []taskDetail{c.Task}}
		if n := needsNote(run, kinds.Asks[i].Task, d, 0); n.Title != c.Title {
			t.Errorf("%s: %q, not %q", c.Name, n.Title, c.Title)
		}
	}
	for _, c := range said.Waits {
		if n := needsNote(run, c.Task, nil, 0); n.Title != c.Title || n.Meta != c.Meta {
			t.Errorf("%s: %q, %q", c.Title, n.Title, n.Meta)
		}
	}
	for _, c := range said.Stops {
		if got := stopText(c.stop); got != c.Says {
			t.Errorf("%s: %q, not %q", c.Cause, got, c.Says)
		}
	}
	for _, c := range said.Groups {
		if got, lamp := (&detail{Groups: []group{c.Group}}).stuck(); capital(got) != c.Says || lamp != c.Lamp {
			t.Errorf("%s: %s %q, not %s %q", c.Group.Status, lamp, got, c.Lamp, c.Says)
		}
	}
	for _, c := range said.Reviews {
		reviewed := run
		reviewed.FinalReview = c.Verdict
		if n := reviewNote(reviewed, nil, nil, 0); n.Title != c.Says+": "+run.Goal || n.Lamp != c.Lamp {
			t.Errorf("%s: %s %q, not %s %q", c.Verdict, n.Lamp, n.Title, c.Lamp, c.Says)
		}
	}
	for _, c := range said.Unreviewed {
		var d detail
		if err := json.Unmarshal([]byte(`{"final_review": {}}`), &d); err != nil {
			t.Fatal(err)
		}
		d.FinalReview.Infra = &c.Infra
		n := reviewNote(summary{Goal: "Import the ledger"}, &launch{Command: "review"}, &d, 0)
		if n.Title != "The final review did not take place: Import the ledger" || n.Meta != c.Says || n.Lamp != c.Lamp {
			t.Errorf("%s: %s %q %q, not %s %q", c.Infra.Cause, n.Lamp, n.Title, n.Meta, c.Lamp, c.Says)
		}
	}
	for _, c := range said.States {
		if got := stateOf(c.Run); got != c.State {
			t.Errorf("%s: %s, not %s", c.Name, got, c.State)
		}
	}
	for _, c := range said.Logs {
		if got := lastWord(c.Said); got != c.Word {
			t.Errorf("%q: %q, not %q", c.Said, got, c.Word)
		}
	}
	for _, c := range said.Splits {
		if title, why := c.Split.said(); title != c.Title || why != c.Why {
			t.Errorf("%s: %q, %q, not %q, %q", c.Split.State, title, why, c.Title, c.Why)
		}
	}
	for _, c := range said.Solo {
		own := taskDetail{Infra: c.Infra}
		for i, exit := range c.Steps {
			s := step{Role: []string{"dwarf", "qa"}[i], State: "done", Exit: exit}
			if exit == nil {
				s.State = "orphaned"
			}
			own.Steps = append(own.Steps, s)
		}
		if got := own.howItEnded(c.Status); got != c.Says && capital(got) != c.Says {
			t.Errorf("%s: %q, not %q", c.Name, got, c.Says)
		}
	}
	if len(said.Solo) == 0 || len(said.Asks) == 0 || len(said.Waits) == 0 || len(said.Stops) == 0 || len(said.Groups) == 0 || len(said.Reviews) == 0 || len(said.Unreviewed) == 0 || len(said.States) == 0 || len(said.Logs) == 0 || len(said.Splits) == 0 {
		t.Fatal("testdata/words.json has nothing to compare")
	}
}
