package chats

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// talk is a chat in a folder of the test, as forge keeps it, and what the app was told of it.
type talk struct {
	t      *testing.T
	m      *Manager
	forge  *fakeForge
	dir    string
	clock  time.Time
	state  string
	last   map[string]any // the newest message
	about  map[string]any
	repos  []map[string]any // of a chat about several repositories
	told   []Answer
	gone   []string
	listed bool
}

func newTalk(t *testing.T) *talk {
	k := &talk{t: t, dir: t.TempDir(), clock: time.Date(2026, 12, 23, 14, 0, 0, 0, time.UTC), state: "idle", listed: true}
	k.forge = &fakeForge{answer: func(args []string) (string, string, int) {
		switch args[0] {
		case "list":
			if !k.listed {
				return `{"chats":[]}`, "", 0
			}
			return `{"chats":[` + k.json() + `]}`, "", 0
		case "say", "goal", "retry":
			k.state = map[string]string{"say": "replying", "goal": "drafting", "retry": "replying"}[args[0]]
			k.last = map[string]any{"role": "user", "kind": "message", "text": "What about coupons?", "at": k.clock.Unix()}
			k.wrote()
		case "stop":
			k.came(map[string]any{"role": "assistant", "kind": "stopped", "text": "Stopped."})
		case "show":
			if !k.listed {
				return "", "forge run chat show: " + k.dir + " is not a chat", 2
			}
		}
		return k.json(), "", 0
	}}
	k.m = New(Options{Forge: k.forge.run, Answered: func(a Answer) { k.told = append(k.told, a) },
		Gone: func(key string) { k.gone = append(k.gone, key) }, Now: func() time.Time { return k.clock }})
	k.m.dirs[Key(k.dir)] = k.dir
	return k
}

func (k *talk) json() string {
	body, _ := json.Marshal(map[string]any{"chat_dir": k.dir, "state": k.state, "title": "What about coupons?", "repo": "/src/shop",
		"repos": k.repos, "about": k.about, "messages": []any{k.last}})
	return string(body)
}

// wrote is forge writing the chat's file now.
func (k *talk) wrote() {
	k.t.Helper()
	path := filepath.Join(k.dir, "chat.json")
	if err := os.WriteFile(path, []byte("{}"), 0o600); err != nil {
		k.t.Fatal(err)
	}
	if err := os.Chtimes(path, k.clock, k.clock); err != nil {
		k.t.Fatal(err)
	}
}

// came is an answer that forge writes.
func (k *talk) came(message map[string]any) {
	message["at"] = k.clock.Unix()
	k.state, k.last = "idle", message
	k.wrote()
}

func (k *talk) say() {
	k.t.Helper()
	if _, err := k.m.Say(context.Background(), Key(k.dir), Message{Text: "What about coupons?"}); err != nil {
		k.t.Fatal(err)
	}
}

func (k *talk) pass(d time.Duration) {
	k.clock = k.clock.Add(d)
	k.m.follow(context.Background())
}

// asked is how often forge was asked to show the chat.
func (k *talk) asked() int {
	n := 0
	for _, call := range k.forge.calls {
		if call[2] == "show" {
			n++
		}
	}
	return n
}

func (k *talk) says() string {
	var out []string
	for _, a := range k.told {
		out = append(out, fmt.Sprintf("%s/%s goal=%v failed=%v %s", filepath.Base(a.Repo), a.Title, a.Goal, a.Failed, a.Text))
	}
	return strings.Join(out, "\n")
}

func TestAnAnswerAboutSeveralRepositoriesNamesThem(t *testing.T) {
	k := newTalk(t)
	k.repos = []map[string]any{{"name": "shop", "path": "/src/shop"}, {"name": "api", "path": "/src/api"}}
	k.say()
	k.came(map[string]any{"role": "assistant", "kind": "message", "text": "Each has a part of it."})
	k.pass(followEvery)
	if len(k.told) != 1 || k.told[0].Repo != "shop + api" {
		t.Fatalf("told %+v", k.told)
	}
}

func TestAnAnswerIsToldOnceItCame(t *testing.T) {
	k := newTalk(t)
	k.say()
	for range 10 {
		k.pass(followEvery)
	}
	if k.asked() > 1 || len(k.told) != 0 || k.m.Waiting() != 1 {
		t.Fatalf("a model that works for 20 s cost %d questions to forge, and told %s; %d wait", k.asked(), k.says(), k.m.Waiting())
	}
	before := k.asked()
	k.pass(followEvery)
	k.came(map[string]any{"role": "assistant", "kind": "message", "text": "They live in `src/shop/coupons.py`."})
	at := k.clock
	k.pass(followEvery)
	if k.says() != "shop/What about coupons? goal=false failed=false They live in `src/shop/coupons.py`." || !k.told[0].At.Equal(at) || k.told[0].Key != Key(k.dir) {
		t.Fatalf("told %+v", k.told)
	}
	for range 40 {
		k.pass(followEvery)
	}
	if k.asked() != before+1 || len(k.told) != 1 || k.m.Waiting() != 0 {
		t.Fatalf("a chat with its answer is left alone: %d questions, %d told, %d wait", k.asked()-before, len(k.told), k.m.Waiting())
	}
}

func TestADraftAndAnAnswerThatNeverComesAreToldAsThat(t *testing.T) {
	k := newTalk(t)
	if _, err := k.m.Goal(context.Background(), Key(k.dir), Message{}); err != nil {
		t.Fatal(err)
	}
	k.pass(5 * time.Second)
	k.came(map[string]any{"role": "assistant", "kind": "goal", "text": "# Coupons"})
	k.pass(followEvery)
	if _, err := k.m.Goal(context.Background(), Key(k.dir), Message{}); err != nil {
		t.Fatal(err)
	}
	k.pass(5 * time.Second)
	k.came(map[string]any{"role": "assistant", "kind": "error", "asked": "goal", "text": "Claude's usage limit is reached."})
	k.pass(followEvery)
	// The process of the third is gone and wrote nothing: forge says so once it is asked, after a while.
	k.say()
	k.pass(5 * time.Second)
	k.state, k.last = "idle", map[string]any{"role": "assistant", "kind": "error", "text": "The answer was cut off.", "at": k.clock.Unix()}
	k.pass(askEvery)
	want := "shop/What about coupons? goal=true failed=false # Coupons\n" +
		"shop/What about coupons? goal=true failed=true Claude's usage limit is reached.\n" +
		"shop/What about coupons? goal=false failed=true The answer was cut off."
	if k.says() != want {
		t.Fatalf("told\n%s\nwant\n%s", k.says(), want)
	}
}

func TestNothingIsToldOfWhatTheUserStoppedOrOfAnExtensionsChat(t *testing.T) {
	k := newTalk(t)
	k.say()
	k.pass(5 * time.Second)
	if _, err := k.m.Stop(context.Background(), Key(k.dir)); err != nil {
		t.Fatal(err)
	}
	k.pass(followEvery)
	k.about = map[string]any{"extension": "design"}
	k.say()
	k.pass(5 * time.Second)
	k.came(map[string]any{"role": "assistant", "kind": "message", "text": "Drawn."})
	k.pass(followEvery)
	if len(k.told) != 0 || len(k.m.waiting) != 0 {
		t.Fatalf("told %s, waits for %v", k.says(), k.m.waiting)
	}
}

func TestAnAnswerAskedForBeforeTheAppWasClosedIsTold(t *testing.T) {
	k := newTalk(t)
	k.state, k.last = "replying", map[string]any{"role": "user", "kind": "message", "text": "What about coupons?"}
	k.wrote()
	if _, err := k.m.List(context.Background()); err != nil { // a page shows the chats
		t.Fatal(err)
	}
	k.pass(5 * time.Second)
	k.came(map[string]any{"role": "assistant", "kind": "message", "text": "They are fine."})
	k.pass(followEvery)
	if len(k.told) != 1 {
		t.Fatalf("told %s", k.says())
	}
}

func TestAnAnswerIsNotToldOnceTheUserAskedSomethingElse(t *testing.T) {
	k := newTalk(t)
	k.say()
	k.pass(5 * time.Second)
	k.came(map[string]any{"role": "assistant", "kind": "message", "text": "They are fine."})
	// The user sends the next message while forge says that the first has its answer.
	show := k.forge.answer
	k.forge.answer = func(args []string) (string, string, int) {
		if args[0] != "show" {
			return show(args)
		}
		k.forge.answer = show
		answer := k.json()
		k.clock = k.clock.Add(time.Second)
		k.say()
		return answer, "", 0
	}
	k.pass(followEvery)
	if len(k.told) != 0 || len(k.m.waiting) != 1 {
		t.Fatalf("told %s, waits for %v", k.says(), k.m.waiting)
	}
}

func TestAChatThatIsRemovedIsForgotten(t *testing.T) {
	k := newTalk(t)
	k.say()
	if err := k.m.Remove(context.Background(), Key(k.dir)); err != nil {
		t.Fatal(err)
	}
	if len(k.gone) != 1 || k.gone[0] != Key(k.dir) || len(k.m.waiting) != 0 {
		t.Fatalf("gone %v, waits for %v", k.gone, k.m.waiting)
	}
	// Or somebody removed it in a terminal.
	k = newTalk(t)
	k.say()
	k.listed = false
	k.pass(askEvery)
	if len(k.told) != 0 || len(k.m.waiting) != 0 {
		t.Fatalf("told %s, waits for %v", k.says(), k.m.waiting)
	}
}

func TestFollowEndsWithTheApp(t *testing.T) {
	k := newTalk(t)
	ctx, cancel := context.WithCancel(context.Background())
	over := make(chan struct{})
	go func() { k.m.Follow(ctx); close(over) }()
	cancel()
	select {
	case <-over:
	case <-time.After(10 * time.Second):
		t.Fatal("it goes on after its app")
	}
}
