package chats

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

// flag is what a command line gives a flag, once for each time it is there.
func flag(args []string, name string) []string {
	var out []string
	for i, arg := range args {
		if arg == name && i+1 < len(args) {
			out = append(out, args[i+1])
		}
	}
	return out
}

func TestAMessageHandsForgeItsSetupContextAndPictures(t *testing.T) {
	setup := &Setup{
		Brief:   "You are the Designer.",
		Agent:   &Agent{Name: "Designer", Instructions: "Draw.", Skills: []Skill{{Path: "/ext/skills/canvas", Name: "design-canvas"}}, Mode: "isolated"},
		Servers: []Server{{Name: "forge", Command: []string{"forge-dash", "mcp"}, Tools: []ServerTool{{Name: "design__add"}}}},
		About:   map[string]any{"extension": "design", "chat": "designer"},

		Commands: CommandsRead,
	}
	context_ := []Item{{Title: "Frame: Login", Text: "id=f1 390 by 844", Icon: "frame"}}
	pictures := []Picture{{Data: []byte("first")}, {Data: []byte("second")}}
	var read map[string]string
	m, fake, _ := newFake(func(args []string) (string, string, int) {
		read = map[string]string{}
		for _, name := range []string{"--setup", "--context-file", "--image"} {
			for _, file := range flag(args, name) {
				data, err := os.ReadFile(file)
				if err != nil {
					t.Errorf("%s names a file that is not there: %v", name, err)
				}
				read[name] += string(data) + "|"
				read["file"] = file
			}
		}
		if args[0] == "list" {
			return `{"chats":[{"chat_dir":"` + dir + `"}]}`, "", 0
		}
		return chatJSON("replying"), "", 0
	})
	message := Message{Text: "Make this blue.", Model: "opus:high", Context: context_, Pictures: pictures, Setup: setup, Timeout: time.Hour}
	if _, err := m.Say(context.Background(), Key(dir), message); err != nil {
		t.Fatal(err)
	}
	last := fake.calls[len(fake.calls)-1]
	if got := flag(last, "--timeout"); !reflect.DeepEqual(got, []string{"3600"}) {
		t.Errorf("--timeout %q", got)
	}
	if got := flag(last, "--model"); !reflect.DeepEqual(got, []string{"opus:high"}) {
		t.Errorf("--model %q", got)
	}
	if !strings.Contains(read["--setup"], `"commands":"read"`) {
		t.Errorf("the setup as forge reads it: %s", read["--setup"])
	}
	if read["--image"] != "first|second|" {
		t.Errorf("pictures %q", read["--image"])
	}
	var gotSetup Setup
	if err := json.Unmarshal([]byte(strings.TrimSuffix(read["--setup"], "|")), &gotSetup); err != nil || !reflect.DeepEqual(&gotSetup, setup) {
		t.Errorf("setup %q: %v", read["--setup"], err)
	}
	var gotContext []Item
	if err := json.Unmarshal([]byte(strings.TrimSuffix(read["--context-file"], "|")), &gotContext); err != nil || !reflect.DeepEqual(gotContext, context_) {
		t.Errorf("context %q: %v", read["--context-file"], err)
	}
	if _, err := os.Stat(filepath.Dir(read["file"])); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the handed files stay behind: %v", err)
	}

	// A new chat with no words yet still says who answers it; with words, its first message does.
	if _, err := m.New(context.Background(), []string{repo}, "sol", Message{Setup: setup}); err != nil {
		t.Fatal(err)
	}
	if last := fake.calls[len(fake.calls)-1]; last[2] != "new" || len(flag(last, "--setup")) != 1 {
		t.Errorf("new ran %q", last)
	}
	if _, err := m.New(context.Background(), []string{repo}, "sol", Message{Text: "hi", Setup: setup}); err != nil {
		t.Fatal(err)
	}
	made, said := fake.calls[len(fake.calls)-2], fake.calls[len(fake.calls)-1]
	if made[2] != "new" || len(flag(made, "--setup")) != 0 || said[2] != "say" || len(flag(said, "--setup")) != 1 {
		t.Errorf("new and say ran %q, %q", made, said)
	}
}

func TestAChatsPictureIsReadOnlyByItsOwnName(t *testing.T) {
	folder := t.TempDir()
	turn := filepath.Join(folder, "turns", "1")
	if err := os.MkdirAll(turn, 0o700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"picture-1.png", "reply.md"} {
		if err := os.WriteFile(filepath.Join(turn, name), []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	quoted, _ := json.Marshal(folder)
	m, _, _ := newFake(func([]string) (string, string, int) { return `{"chats":[{"chat_dir":` + string(quoted) + `}]}`, "", 0 })
	key := Key(folder)
	if file, err := m.Picture(context.Background(), key, "turns/1/picture-1.png"); err != nil || file != filepath.Join(turn, "picture-1.png") {
		t.Errorf("a picture: %q %v", file, err)
	}
	for _, name := range []string{"turns/1/picture-2.png", "turns/1/reply.md", "turns/../turns/1/picture-1.png", "../secret.png", "/etc/passwd", ""} {
		if file, err := m.Picture(context.Background(), key, name); !errors.Is(err, ErrUnknown) {
			t.Errorf("%q answered %q, %v", name, file, err)
		}
	}
	if _, err := m.Picture(context.Background(), "000000000000", "turns/1/picture-1.png"); !errors.Is(err, ErrUnknown) {
		t.Errorf("a chat that is not there: %v", err)
	}
}
