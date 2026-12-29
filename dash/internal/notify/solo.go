package notify

// This file has the end of a run of one task: forge solo, which /forge "goal" starts in an agent's session. Its dwarf worked
// in the user's own files, one review read what it changed, and nothing is merged. It has one note, for the task is the run.

import "strings"

// step is a dwarf or a reviewer at its work on a task.
type step struct {
	Role   string `json:"role"`
	Shadow bool   `json:"shadow"`
	State  string `json:"state"` // done, running or orphaned
	Exit   *int   `json:"exit_code"`
}

func (s step) well() bool { return s.State == "done" && s.Exit != nil && *s.Exit == 0 }

// lastStep is what worked on the task last, its dwarf or its reviewer; nil when neither began.
func (t taskDetail) lastStep() *step {
	for i := len(t.Steps) - 1; i >= 0; i-- {
		if s := &t.Steps[i]; !s.Shadow && (s.Role == "dwarf" || s.Role == "qa") {
			return s
		}
	}
	return nil
}

// soloNote says how such a run ended.
func (c *Center) soloNote(run summary, d *detail, at int64) *Note {
	if len(run.Tasks) == 0 {
		return nil
	}
	status, own := run.Tasks[0].Status, d.task(run.Tasks[0].ID)
	n := &Note{Kind: RunEnded, Title: "Stopped: ", Lamp: "hollow-amber", At: at, Run: run.Key}
	how := strings.TrimSuffix(own.howItEnded(status), ".")
	switch status {
	case "PASS":
		n.Title, n.Lamp = "Finished: ", "green"
		how += " and is in your files"
	case "NOCHANGES":
		n.Title, n.Lamp = "Nothing changed: ", "hollow-green"
		if own.Stopped != nil && own.Stopped.Asks != "" {
			how = "its dwarf asks: " + own.Stopped.Asks
		}
	case "FAIL", "TIMEOUT", "ERROR":
		n.Title, n.Lamp = "Failed: ", "red"
		if status == "FAIL" && own.Findings != nil {
			how = join(how, foundWords(own.Findings.Confirmed, own.Findings.Worst))
		}
		if status == "ERROR" && own.lastStep() == nil && own.Stopped != nil {
			n.Title, how = "Could not start: ", lastWord(own.Stopped.Said)
		}
		if !c.On(RunEnded) {
			n.Kind = TaskFailed // for who wants to hear of those alone
		}
	case "INFRA":
		if own.Infra != nil && own.Infra.NeedsYou {
			n.Lamp = "hollow-red"
		}
	}
	n.Title += goalOf(run)
	n.Meta = join(repoName(run), how)
	return n
}

// howItEnded is what the run's page says of its end (web/src/lib/solo.ts), as it goes on after another word.
func (t taskDetail) howItEnded(status string) string {
	last, who := t.lastStep(), "the run"
	reviewed := last != nil && last.Role == "qa"
	if reviewed {
		who = "its reviewer"
	} else if last != nil {
		who = "its dwarf"
	}
	switch status {
	case "PASS":
		return "the change passed its review."
	case "NOCHANGES":
		return "its dwarf ended without changing anything."
	case "FAIL":
		return "the change failed its review."
	case "TIMEOUT":
		return who + " ran out of time."
	case "ERROR":
		switch {
		case last == nil:
			return "the run could not start."
		case last.well():
			return "the run stopped with an error."
		}
		return who + " stopped with an error."
	case "INTERRUPTED":
		switch {
		case last == nil:
			return "the run was cut off before its work began."
		case last.well():
			return "the run was cut off."
		}
		return who + " was cut off."
	case "INFRA":
		if t.Infra != nil {
			return stopText(*t.Infra)
		}
		return "the provider stopped the run."
	case "INVALIDATED":
		if reviewed {
			return "files changed while the review read them, so it does not count."
		}
		return "files changed before the review began, so there was none."
	case "UNKNOWN":
		if reviewed {
			return "the review has no clear verdict."
		}
		return "forge did not write down how the run ended."
	}
	return ""
}
