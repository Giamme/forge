package term

import "testing"

func TestATitleSaysWhoseTurnItIs(t *testing.T) {
	for _, c := range []struct {
		title, words string
		turn         Turn
	}{
		{"✳ Claude Code", "Claude Code", TurnYou},
		{"◐ Fix the login tests", "Fix the login tests", TurnWork},
		{"◑ Fix the login tests", "Fix the login tests", TurnWork},
		{"⠐ Fix the login tests", "Fix the login tests", TurnWork},
		{"⠋ payments-api", "payments-api", TurnWork},
		{"[!] Action Required | payments-api", "payments-api", TurnAsks},
		{"[.] Action Required | payments-api", "payments-api", TurnAsks},
		{"[ ! ] Action Required | payments-api", "payments-api", TurnAsks},
		{"✋  Action Required (payments-api)", "payments-api", TurnAsks},
		{"✦  Working… (payments-api)", "payments-api", TurnWork},
		{"◇  Ready (payments-api)", "payments-api", TurnYou},
		{"Working…", "", TurnWork},
		{"Waiting for confirmation", "", TurnAsks},
		{"Waiting for you", "", TurnYou},
		{"⠹", "", TurnWork},
		// Words of a title, and not of a state.
		{"Ready player one", "Ready player one", ""},
		{"Working tree notes", "Working tree notes", ""},
		{"notes (draft)", "notes (draft)", ""},
		{"ayoub@mac: ~/code/forge", "~/code/forge", ""},
		{"~/code/forge", "~/code/forge", ""},
		{"vim [No Name]", "vim [No Name]", ""},
		{"[1/3] build", "[1/3] build", ""},
		{"🚀 deploy", "deploy", ""},
		{"⚙️  settings", "settings", ""},
		{"日本語のタイトル", "日本語のタイトル", ""},
		{"one\ttwo \x1b three", "one two three", ""},
		{"", "", ""},
		{"—", "", ""},
	} {
		if words, turn := readTitle(c.title); words != c.words || turn != c.turn {
			t.Errorf("%q reads %q, %q; not %q, %q", c.title, words, turn, c.words, c.turn)
		}
	}
	long := ""
	for range 300 {
		long += "é"
	}
	if words, _ := readTitle(long); len([]rune(words)) != maxWords {
		t.Errorf("a long title keeps %d characters", len([]rune(words)))
	}
}

func TestWhichCommandsWork(t *testing.T) {
	for runs, want := range map[string]bool{
		"npm run dev": true, "make": true, "sleep 100": true, "python3 train": true, "node build": true, "bash deploy": true, "sudo make": true,
		"bash": false, "zsh": false, "ssh example.com": false, "tmux": false, "tmux attach": false, "python3": false, "psql": false,
	} {
		if atWork(runs) != want {
			t.Errorf("%q at work: %v", runs, !want)
		}
	}
}
