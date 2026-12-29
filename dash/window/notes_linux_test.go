package main

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/godbus/dbus/v5"
)

// someDesktop shows notifications, and gives each a number, from 7 on.
type someDesktop struct {
	can   []string
	fails error
	last  uint32
	calls []string
	sent  []any // with the last call
}

func (s *someDesktop) CallWithContext(_ context.Context, method string, _ dbus.Flags, args ...any) *dbus.Call {
	name := strings.TrimPrefix(method, busName+".")
	s.sent = args
	switch name {
	case "GetCapabilities":
		s.calls = append(s.calls, name)
		return &dbus.Call{Body: []any{s.can}, Err: s.fails}
	case "Notify":
		number := args[1].(uint32)
		s.calls = append(s.calls, fmt.Sprintf("%s in the place of %d: %s, %s", name, number, args[3], args[4]))
		if number == 0 {
			s.last = max(s.last+1, 7)
			number = s.last
		}
		return &dbus.Call{Body: []any{number}, Err: s.fails}
	}
	return &dbus.Call{Err: errors.New("no " + method)}
}

func (s *someDesktop) Go(method string, _ dbus.Flags, _ chan *dbus.Call, args ...any) *dbus.Call {
	s.calls = append(s.calls, fmt.Sprintf("%s %d", strings.TrimPrefix(method, busName+"."), args[0]))
	return &dbus.Call{}
}

// done is what it was asked since the last look.
func (s *someDesktop) done() string {
	did := strings.Join(s.calls, " | ")
	s.calls = nil
	return did
}

func tryBus(t *testing.T, can ...string) (*tried, *busNotes, *someDesktop) {
	t.Helper()
	w, at := tryDesktop("linux"), &someDesktop{can: can}
	w.o.stateDir = "/state"
	b := systemNotes(w.desktop).(*busNotes)
	if err := b.meet(at); err != nil {
		t.Fatal(err)
	}
	b.at = at
	at.calls = nil
	w.told = &windowState{} // the page is there
	return w, b, at
}

func TestADesktopShowsANoteAndTakesItBack(t *testing.T) {
	_, b, at := tryBus(t, "body", "actions")
	if b.may() != notesGranted || b.ask() != notesGranted {
		t.Error("nobody is asked on a Linux desktop")
	}
	question := note{ID: "n1", Title: "Which <date>?", Body: "shop & <more>"}
	if err := b.show(question); err != nil {
		t.Fatal(err)
	}
	want := []any{"Forge", uint32(0), "/state/forge.png", "Which <date>?", "shop & <more>", []string{"default", "Show"},
		map[string]dbus.Variant{"desktop-entry": dbus.MakeVariant("io.github.giamme.forge")}, int32(-1)}
	if !reflect.DeepEqual(at.sent, want) {
		t.Errorf("sent %v\nwant %v", at.sent, want)
	}
	_ = b.show(note{ID: "n2", Title: "Another"})
	_ = b.show(question) // told again: it takes the place of the first
	b.takeBack("n1")
	b.takeBack("n1")
	b.takeBack("n3")
	if did := at.done(); did != "Notify in the place of 0: Which <date>?, shop & <more> | Notify in the place of 0: Another,  | "+
		"Notify in the place of 7: Which <date>?, shop & <more> | CloseNotification 7" {
		t.Error(did)
	}
	at.fails = errors.New("not now")
	if err := b.show(question); err == nil {
		t.Error("one that was not shown is said to be")
	}
}

// Where the body is read as markup, a title of the person's run is no part of it.
func TestTheWordsOfANoteAreNoMarkup(t *testing.T) {
	_, b, at := tryBus(t, "body-markup")
	_ = b.show(note{ID: "n1", Title: "Which <date>?", Body: "shop & <b>more</b>"})
	if did := at.done(); did != "Notify in the place of 0: Which <date>?, shop &amp; &lt;b&gt;more&lt;/b&gt;" {
		t.Error(did)
	}
}

func TestTheDesktopSaysWhatBecameOfANote(t *testing.T) {
	const leads = `forward | window.__forgeCommand && window.__forgeCommand({"id":"n1","kind":"note"});`
	w, b, at := tryBus(t)
	says := func(name string, number uint32, with any) {
		b.hear(&dbus.Signal{Name: busName + "." + name, Body: []any{number, with}})
	}
	_ = b.show(note{ID: "n1", Title: "A question"}) // 7
	says("ActivationToken", 8, "another program's")
	says("ActionInvoked", 8, "default")
	says("ActivationToken", 7, "a word")
	says("ActionInvoked", 7, "default")
	w.waitFor(t, append([]string{"let forward by a word"}, strings.Split(leads, " | ")...)...)

	// It has left the screen for the desktop's list, from where it is pressed later.
	says("NotificationClosed", 7, uint32(noteExpired))
	says("ActionInvoked", 7, "default")
	w.waitFor(t, strings.Split(leads, " | ")...)

	const byThePerson = 2
	says("NotificationClosed", 7, uint32(byThePerson))
	says("ActionInvoked", 7, "default")
	b.hear(&dbus.Signal{Name: busName + ".ActionInvoked"}) // half a word
	at.done()
	b.takeBack("n1")
	if did := at.done() + w.done(); did != "" {
		t.Errorf("one that is gone: %s", did)
	}
}

func TestAWindowWithoutSomebodyWhoShowsThemHasNone(t *testing.T) {
	t.Setenv("DBUS_SESSION_BUS_ADDRESS", "unix:path=/nowhere/at/all")
	b := systemNotes(tryDesktop("linux").desktop).(*busNotes)
	if may := b.may(); may != "" {
		t.Errorf("it may notify: %q", may)
	}
	if err := b.show(note{ID: "n1", Title: "A question"}); err != nil {
		t.Error(err)
	}
	b.takeBack("n1")
	alert("Forge did not start", "Nobody hears this")
	silent := &busNotes{shown: map[string]uint32{}}
	if err := silent.meet(&someDesktop{fails: errors.New("the bus has no such name")}); err == nil {
		t.Error("a desktop that does not answer shows them")
	}
}
