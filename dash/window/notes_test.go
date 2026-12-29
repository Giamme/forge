package main

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"
)

// notesSaid is a system that notes what it is to show. says is what the person lets the window notify, and answers what they say
// once they are asked.
type notesSaid struct {
	w             *tried
	says, answers string
	fails         error
}

func (n *notesSaid) may() string { return n.says }
func (n *notesSaid) ask() string {
	n.w.note("asked")
	n.says = n.answers
	return n.says
}
func (n *notesSaid) show(one note) error {
	n.w.note("shown: " + strings.Join([]string{one.ID, one.Title, one.Body}, ", "))
	return n.fails
}
func (n *notesSaid) takeBack(id string) { n.w.note("taken back: " + id) }
func (n *notesSaid) settings()          { n.w.note("settings") }

func tryNotes(goos, says string) (*tried, *notesSaid) {
	w := tryDesktop(goos)
	n := &notesSaid{w: w, says: says}
	w.notes, w.key = n, "KEY7"
	return w, n
}

// waitFor is what is done to the window until it has all of want, whose parts come in any order from goroutines of their own.
func (w *tried) waitFor(t *testing.T, want ...string) {
	t.Helper()
	var did []string
	for range 2000 {
		if now := w.done(); now != "" {
			did = append(did, strings.Split(now, " | ")...)
		}
		if len(did) >= len(want) {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	if !slices.Equal(did, want) {
		t.Fatalf("got\n  %s\nwant\n  %s", strings.Join(did, "\n  "), strings.Join(want, "\n  "))
	}
}

func TestOnlyWhoHasTheKeyNotifies(t *testing.T) {
	const show = `{"show":{"id":"n1","title":"A question","body":"shop"}}`
	if w, ok := readNotes("forge:notes:KEY7:"+show, "KEY7"); !ok || w.Show == nil || *w.Show != (note{"n1", "A question", "shop"}) {
		t.Fatalf("%+v, %v", w, ok)
	}
	for message, key := range map[string]string{
		"forge:notes:KEY8:" + show:   "KEY7",
		"forge:notes::" + show:       "", // a window without a key has none that is right
		"forge:notes:" + show:        "KEY7",
		"forge:notes:KEY7":           "KEY7",
		"forge:notes:KEY7:":          "KEY7",
		"forge:notes:KEY7:{\"show\"": "KEY7",
		"forge:menu:KEY7:" + show:    "KEY7",
	} {
		if _, ok := readNotes(message, key); ok {
			t.Errorf("%q was heard by the key %q", message, key)
		}
	}
}

func TestThePageHasTheSystemNotify(t *testing.T) {
	w, n := tryNotes("darwin", notesUnasked)
	n.answers = notesGranted
	w.pageReady()
	w.waitFor(t, tellsPage+`{"maximised":false,"fullscreen":false,"folders":true,"key":"KEY7"});`,
		tellsPage+`{"maximised":false,"fullscreen":false,"notes":"default","folders":true,"key":"KEY7"});`)

	say := func(words string) { w.hear("forge:notes:KEY7:"+words, pageItself) }
	say(`{"ask":true}`)
	if did := w.done(); did != `asked | `+tellsPage+`{"maximised":false,"fullscreen":false,"notes":"granted","folders":true,"key":"KEY7"});` {
		t.Errorf("asked: %s", did)
	}
	say(`{"show":{"id":"n1","title":"A question","body":"shop"}}`)
	say(`{"show":{"id":"n1"}}`)        // nothing to say
	say(`{"show":{"title":"Whose?"}}`) // nobody could take it back
	say(`{"gone":["n1","n2"]}`)
	say(`{"settings":true}`)
	if did := w.done(); did != "shown: n1, A question, shop | taken back: n1 | taken back: n2 | settings" {
		t.Errorf("then: %s", did)
	}

	// An extension's frame says it in the page's words, but does not know the key; on a Mac it is not even heard.
	w.hear(`forge:notes:KEY8:{"show":{"id":"n1","title":"A question"}}`, pageItself)
	w.hear(`forge:notes:KEY7:{"show":{"id":"n1","title":"A question"}}`, nil)
	if did := w.done(); did != "" {
		t.Errorf("somebody else: %s", did)
	}

	var said strings.Builder
	w.stderr, n.fails = &said, errors.New("not now")
	say(`{"show":{"id":"n1","title":"A question"}}`)
	if said.String() != "forge-dash-window: a notification was not shown: not now\n" {
		t.Errorf("one that failed: %q", said.String())
	}
}

func TestAWindowThatShowsNoneSaysNothingOfThem(t *testing.T) {
	w := tryDesktop("windows")
	w.key = "KEY7"
	w.pageReady()
	w.hear(`forge:notes:KEY7:{"ask":true,"show":{"id":"n1","title":"A question"},"gone":["n1"],"settings":true}`, nil)
	w.waitFor(t, tellsPage+`{"maximised":false,"fullscreen":false,"folders":true,"key":"KEY7"});`)
}

// The person can change their mind in the system's settings, from where they come back to the window.
func TestWhatThePersonLetsItNotifyIsReadAgainOnceTheyAreBack(t *testing.T) {
	w, n := tryNotes("darwin", notesDenied)
	w.pageReady()
	w.waitFor(t, tellsPage+`{"maximised":false,"fullscreen":false,"folders":true,"key":"KEY7"});`,
		tellsPage+`{"maximised":false,"fullscreen":false,"notes":"denied","folders":true,"key":"KEY7"});`)
	n.says = notesGranted
	w.setBehind(true)
	w.waitFor(t, tellsPage+`{"maximised":false,"fullscreen":false,"behind":true,"notes":"denied","folders":true,"key":"KEY7"});`)
	w.setBehind(false)
	w.waitFor(t, tellsPage+`{"maximised":false,"fullscreen":false,"notes":"denied","folders":true,"key":"KEY7"});`,
		tellsPage+`{"maximised":false,"fullscreen":false,"notes":"granted","folders":true,"key":"KEY7"});`)
}

func TestAPressOnOneLeadsThePageThere(t *testing.T) {
	const command = `window.__forgeCommand && window.__forgeCommand({"id":"n1","kind":"note"});`
	w, _ := tryNotes("linux", "")
	w.pageReady()
	w.waitFor(t, tellsPage+`{"maximised":false,"fullscreen":false,"folders":true,"key":"KEY7"});`)
	w.notePressed("n1", "a word")
	if did := w.done(); did != "let forward by a word | forward | "+command {
		t.Errorf("pressed: %s", did)
	}

	// One that starts the program is pressed before there is a page. It is told once.
	w, _ = tryNotes("darwin", "")
	w.notePressed("n1", "")
	if did := w.done(); did != "forward" {
		t.Errorf("pressed without a page: %s", did)
	}
	w.pageReady()
	w.waitFor(t, tellsPage+`{"maximised":false,"fullscreen":false,"folders":true,"key":"KEY7"});`, command)
	w.pageReady() // the page loads anew
	w.waitFor(t, tellsPage+`{"maximised":false,"fullscreen":false,"folders":true,"key":"KEY7"});`)
}
