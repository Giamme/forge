package chats

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// fakeForge answers `forge run chat ...` from a table, and records each call.
type fakeForge struct {
	calls  [][]string
	stdins []string
	answer func(args []string) (string, string, int)
}

func (f *fakeForge) run(_ context.Context, _ time.Duration, stdin string, args ...string) (string, string, int, error) {
	f.calls = append(f.calls, args)
	f.stdins = append(f.stdins, stdin)
	out, errs, code := f.answer(args[2:])
	return out, errs, code, nil
}

func newFake(answer func(args []string) (string, string, int)) (*Manager, *fakeForge, *[]Changed) {
	fake := &fakeForge{answer: answer}
	var published []Changed
	m := New(Options{Forge: fake.run, Publish: func(topic string, data any) {
		if topic == Topic {
			published = append(published, data.(Changed))
		}
	}})
	return m, fake, &published
}

const dir = "/data/forge/chats/shop-1"

// repo is an absolute path on every system (a bare repo is not one on Windows).
var repo, _ = filepath.Abs(filepath.Join("testdata", "shop"))

func chatJSON(state string) string {
	return `{"chat_dir":"` + dir + `","state":"` + state + `","messages":[]}`
}

func TestNewSaysTheFirstMessageAndPublishes(t *testing.T) {
	m, fake, published := newFake(func(args []string) (string, string, int) {
		switch args[0] {
		case "new":
			return chatJSON("idle"), "", 0
		case "say":
			return chatJSON("replying"), "", 0
		}
		return "", "unexpected", 2
	})
	out, err := m.New(context.Background(), repo, "sol", Message{Text: "Add limits."})
	if err != nil {
		t.Fatal(err)
	}
	var body map[string]any
	_ = json.Unmarshal(out, &body)
	if body["state"] != "replying" || body["key"] != Key(dir) {
		t.Fatalf("answer %v", body)
	}
	want := [][]string{
		{"run", "chat", "new", "--repo", repo, "--model", "sol"},
		{"run", "chat", "say", dir, "--text-file", "-", "--detach"},
	}
	if len(fake.calls) != 2 || strings.Join(fake.calls[0], " ") != strings.Join(want[0], " ") ||
		strings.Join(fake.calls[1], " ") != strings.Join(want[1], " ") {
		t.Fatalf("calls %q", fake.calls)
	}
	if fake.stdins[1] != "Add limits." {
		t.Fatalf("stdin %q", fake.stdins[1])
	}
	if len(*published) != 1 || (*published)[0].Key != Key(dir) {
		t.Fatalf("published %v", *published)
	}
}

func TestRequestsAreCheckedBeforeForgeRuns(t *testing.T) {
	m, fake, _ := newFake(func([]string) (string, string, int) { return chatJSON("idle"), "", 0 })
	ctx := context.Background()
	newFails := func(message Message) error { _, err := m.New(ctx, repo, "sol", message); return err }
	var bad *Invalid
	for name, err := range map[string]error{
		"relative repo": func() error { _, err := m.New(ctx, "shop", "sol", Message{}); return err }(),
		"no model":      func() error { _, err := m.New(ctx, repo, "", Message{}); return err }(),
		"bad model":     func() error { _, err := m.New(ctx, repo, "sol; rm -rf /", Message{}); return err }(),
		"long text":     newFails(Message{Text: strings.Repeat("x", MaxText+1)}),
		"long context":  newFails(Message{Text: "hi", Context: []Item{{Title: "a", Text: strings.Repeat("x", MaxContext+1)}}}),
		"nameless item": newFails(Message{Text: "hi", Context: []Item{{Text: "a"}}}),
		"many items":    newFails(Message{Text: "hi", Context: make([]Item, MaxItems+1)}),
		"many pictures": newFails(Message{Text: "hi", Pictures: make([]Picture, MaxPictures+1)}),
		"no picture":    newFails(Message{Text: "hi", Pictures: []Picture{{}}}),
	} {
		if !errors.As(err, &bad) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if len(fake.calls) != 0 {
		t.Fatalf("forge ran: %q", fake.calls)
	}
}

func TestListKeysEachChatAndActsFindTheirFolder(t *testing.T) {
	m, fake, _ := newFake(func(args []string) (string, string, int) {
		switch args[0] {
		case "list":
			return `{"chats":[{"chat_dir":"` + dir + `","title":"Add limits","count":2}]}`, "", 0
		case "goal", "retry":
			return chatJSON("drafting"), "", 0
		}
		return "", "", 2
	})
	list, err := m.List(context.Background())
	if err != nil || len(list) != 1 || !strings.Contains(string(list[0]), `"key":"`+Key(dir)+`"`) {
		t.Fatalf("list %s %v", list, err)
	}
	if _, err := m.Goal(context.Background(), Key(dir), "opus:high"); err != nil {
		t.Fatal(err)
	}
	last := fake.calls[len(fake.calls)-1]
	if strings.Join(last, " ") != "run chat goal "+dir+" --detach --model opus:high" {
		t.Fatalf("goal ran %q", last)
	}
	// What failed is asked for again with the model the page has now, and by the agent the chat has then.
	if _, err := m.Retry(context.Background(), Key(dir), Message{Model: "opus:high", Setup: &Setup{Brief: "Draw."}, Timeout: time.Hour}); err != nil {
		t.Fatal(err)
	}
	last = fake.calls[len(fake.calls)-1]
	if len(last) != 11 || strings.Join(last[:5], " ") != "run chat retry "+dir+" --detach" || last[5] != "--setup" ||
		strings.Join(last[7:], " ") != "--model opus:high --timeout 3600" {
		t.Fatalf("retry ran %q", last)
	}
	if _, err := os.Stat(last[6]); !os.IsNotExist(err) {
		t.Fatalf("the setup handed to forge is still there: %v", err)
	}
	if _, err := m.Show(context.Background(), "000000000000", 10); !errors.Is(err, ErrUnknown) {
		t.Fatalf("an unknown key: %v", err)
	}
}

func TestForgesRefusalCarriesItsWordsAndTheChat(t *testing.T) {
	m, _, _ := newFake(func(args []string) (string, string, int) {
		switch args[0] {
		case "list":
			return `{"chats":[{"chat_dir":"` + dir + `"}]}`, "", 0
		case "say":
			return `{"chat_dir":"` + dir + `","error":"the model is still answering: wait, or stop it first"}`,
				"forge run chat say: the model is still answering: wait, or stop it first\n", 3
		case "show":
			return "", "forge run chat show: /x is not a chat: it has no readable chat.json\n", 2
		}
		return "", "", 2
	})
	_, err := m.Say(context.Background(), Key(dir), Message{Text: "more"})
	var refused *Refused
	if !errors.As(err, &refused) || refused.Detail != "the model is still answering: wait, or stop it first" || refused.Chat == nil {
		t.Fatalf("say: %#v", err)
	}
	if _, err := m.Show(context.Background(), Key(dir), 10); !errors.Is(err, ErrUnknown) {
		t.Fatalf("show of a removed chat: %v", err)
	}
}

func TestNoForgeNoChat(t *testing.T) {
	m := New(Options{})
	if _, err := m.List(context.Background()); !errors.Is(err, ErrUnavailable) {
		t.Fatal(err)
	}
}
