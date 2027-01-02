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
	out, err := m.New(context.Background(), []string{repo}, "sol", Message{Text: "Add limits."})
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

func TestATalkAboutARunInSeveralRepositories(t *testing.T) {
	m, fake, _ := newFake(func(args []string) (string, string, int) {
		if args[0] == "list" {
			return `{"chats":[{"chat_dir":"` + dir + `","count":2}]}`, "", 0
		}
		return chatJSON("idle"), "", 0
	})
	ctx, api, key := context.Background(), filepath.Join(filepath.Dir(repo), "api"), Key(dir)
	both := []string{repo, api}
	for want, act := range map[string]func() (json.RawMessage, error){
		"new --repo " + repo + " --repo " + api + " --model sol":                   func() (json.RawMessage, error) { return m.New(ctx, both, "sol", Message{}) },
		"say " + dir + " --text-file - --detach --repo " + repo + " --repo " + api: func() (json.RawMessage, error) { return m.Say(ctx, key, Message{Text: "And the api.", Repos: both}) },
		"goal " + dir + " --detach --model sol --repo " + repo:                     func() (json.RawMessage, error) { return m.Goal(ctx, key, Message{Model: "sol", Repos: both[:1]}) },
		"retry " + dir + " --detach --repo " + repo + " --repo " + api:             func() (json.RawMessage, error) { return m.Retry(ctx, key, Message{Repos: both}) },
	} {
		if _, err := act(); err != nil {
			t.Errorf("%s: %v", want, err)
		}
		if got := strings.Join(fake.calls[len(fake.calls)-1][2:], " "); got != want {
			t.Errorf("ran  %s\nwant %s", got, want)
		}
	}
	var bad *Invalid
	for name, repos := range map[string][]string{"a relative one": {repo, "api"}, "too many": make([]string, MaxRepos+1), "an empty one": {repo, ""}} {
		if _, err := m.Say(ctx, key, Message{Text: "hi", Repos: repos}); !errors.As(err, &bad) {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestRequestsAreCheckedBeforeForgeRuns(t *testing.T) {
	m, fake, _ := newFake(func([]string) (string, string, int) { return chatJSON("idle"), "", 0 })
	ctx := context.Background()
	newFails := func(message Message) error { _, err := m.New(ctx, []string{repo}, "sol", message); return err }
	var bad *Invalid
	for name, err := range map[string]error{
		"relative repo":            func() error { _, err := m.New(ctx, []string{"shop"}, "sol", Message{}); return err }(),
		"no repo":                  func() error { _, err := m.New(ctx, nil, "sol", Message{}); return err }(),
		"no model":                 func() error { _, err := m.New(ctx, []string{repo}, "", Message{}); return err }(),
		"bad model":                func() error { _, err := m.New(ctx, []string{repo}, "sol; rm -rf /", Message{}); return err }(),
		"long text":                newFails(Message{Text: strings.Repeat("x", MaxText+1)}),
		"long context":             newFails(Message{Text: "hi", Context: []Item{{Title: "a", Text: strings.Repeat("x", MaxContext+1)}}}),
		"nameless item":            newFails(Message{Text: "hi", Context: []Item{{Text: "a"}}}),
		"a folder that is no path": newFails(Message{Text: "hi", Reads: []Read{{Name: "api", Path: "src/api"}}}),
		"many items":               newFails(Message{Text: "hi", Context: make([]Item, MaxItems+1)}),
		"many pictures":            newFails(Message{Text: "hi", Pictures: make([]Picture, MaxPictures+1)}),
		"no picture":               newFails(Message{Text: "hi", Pictures: []Picture{{}}}),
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
	if _, err := m.Goal(context.Background(), Key(dir), Message{Model: "opus:high"}); err != nil {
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
	for key, want := range map[string]string{Key(dir): dir, "000000000000": ""} {
		if got, err := m.Dir(context.Background(), key); got != want || err != nil {
			t.Fatalf("the folder of %s: %q %v", key, got, err)
		}
	}
}

func TestAListComesToItsEndAndServesWhoeverAsksNext(t *testing.T) {
	reads, goOn := make(chan context.Context, 4), make(chan struct{})
	now := time.Now()
	m := New(Options{Now: func() time.Time { return now }, Forge: func(ctx context.Context, _ time.Duration, _ string, _ ...string) (string, string, int, error) {
		reads <- ctx
		<-goOn
		return `{"chats":[{"chat_dir":"` + dir + `"}]}`, "", 0, ctx.Err()
	}})
	ask := func() (func(), <-chan error) {
		ctx, leave := context.WithCancel(context.Background())
		over := make(chan error, 1)
		go func() {
			list, err := m.List(ctx)
			if err == nil && len(list) != 1 {
				err = errors.New("the list is empty")
			}
			over <- err
		}()
		return leave, over
	}
	// The page asks again, and gives the first request up: forge goes on.
	leave, first := ask()
	reading := <-reads
	leave()
	if reading.Err() != nil {
		t.Error("forge was ended in the middle of a list")
	}
	// Nor does one who waits for that list and goes stay in the line.
	leave, second := ask()
	leave()
	select {
	case err := <-second:
		if !errors.Is(err, context.Canceled) {
			t.Errorf("one who went away: %v", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("one who went away still waits for the list")
	}
	leave, third := ask()
	defer leave()
	close(goOn)
	for name, over := range map[string]<-chan error{"the first": first, "the third": third} {
		if err := <-over; err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	if len(reads) != 0 {
		t.Error("forge read the list twice for people who asked at once")
	}
}

func TestAListReadWhileAChatChangedIsNotKept(t *testing.T) {
	state, lists := "idle", 0
	reading, goOn := make(chan struct{}), make(chan struct{})
	now := time.Now()
	m := New(Options{Now: func() time.Time { return now }, Forge: func(_ context.Context, _ time.Duration, _ string, args ...string) (string, string, int, error) {
		if args[2] != "list" {
			state = "replying"
			return chatJSON(state), "", 0, nil
		}
		out := `{"chats":[` + chatJSON(state) + `]}`
		if lists++; lists == 2 {
			close(reading)
			<-goOn
		}
		return out, "", 0, nil
	}})
	ctx := context.Background()
	if _, err := m.List(ctx); err != nil {
		t.Fatal(err)
	}
	now = now.Add(2 * Fresh)
	over := make(chan struct{})
	go func() {
		_, _ = m.List(ctx)
		close(over)
	}()
	<-reading // the state is read, and the answer on its way
	if _, err := m.Say(ctx, Key(dir), Message{Text: "Draw a kettle."}); err != nil {
		t.Fatal(err)
	}
	close(goOn)
	<-over
	list, err := m.List(ctx)
	if err != nil || len(list) != 1 || !strings.Contains(string(list[0]), "replying") {
		t.Errorf("after the message: %s, %v", list, err)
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
