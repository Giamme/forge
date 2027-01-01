package notify

import (
	"testing"
	"time"
)

func TestAChatsAnswerIsTold(t *testing.T) {
	f := newFixture(t)
	answer := func(goal, failed bool, text string) Answer {
		return Answer{Key: "c1", Title: "What about coupons?", Repo: "/src/shop", Goal: goal, Failed: failed, Text: text, At: t0.Add(-time.Second)}
	}
	for want, a := range map[string]Answer{
		"green | Answer ready: What about coupons? | shop · Coupons live in src/shop/coupons.py": answer(false, false, "## Coupons live in `src/shop/coupons.py`.\n\nThey never expire."),
		"green | Answer ready: What about coupons? | shop · The shop has one module": answer(false, false,
			"The shop has one module. Before anything else I would settle that."),
		"green | Answer ready: What about coupons? | shop · Prices are floats in every module of the shop that reads them, and a total drifts by a…": answer(false, false,
			"Prices are floats in every module of the shop that reads them, and a total drifts by a cent, which a customer sees."),
		"green | Answer ready: What about coupons? | shop · Yes, in two places":         answer(false, false, "---\n\n1. **Yes**, in two places"),
		"green | Answer ready: What about coupons? | shop":                              answer(false, false, "```forge-suggest\nextension: design\ntitle: Draw it first\n```"),
		"green | Goal ready: What about coupons? | shop · Coupons that expire":          answer(true, false, "\n# Coupons that expire\n\nEach has a last day."),
		"red | No answer: What about coupons? | shop · Claude's usage limit is reached": answer(false, true, "Claude's usage limit is reached."),
		"red | No goal: What about coupons? | shop · It was cut off":                    answer(true, true, "It was cut off."),
		"green | Answer ready: a chat | shop":                                           {Key: "c1", Repo: "/src/shop", At: t0},
	} {
		f.c.ChatAnswered(a)
		// One note for a chat, of what came last.
		if notes := f.c.List().Notes; says(notes) != want || notes[0].Kind != Chat || notes[0].Chat != "c1" || notes[0].Run != "" {
			t.Errorf("%+v, want %s", notes, want)
		}
		if fresh := f.lastFresh(); len(fresh) != 1 {
			t.Errorf("%s: %v is new", want, fresh)
		}
	}
	other := answer(false, false, "Yes.")
	other.Key = "c2"
	f.c.ChatAnswered(other)
	f.c.ChatGone("c1")
	if notes := f.c.List().Notes; len(notes) != 1 || notes[0].Chat != "c2" {
		t.Fatalf("a chat that is removed takes its own note with it: %+v", notes)
	}
	f.settings["notifications.chat"] = false
	f.c.ChatGone("c2")
	f.c.ChatAnswered(other)
	if notes := f.c.List().Notes; len(notes) != 0 {
		t.Fatalf("the user wants none of these: %+v", notes)
	}
}
