package term

import (
	"math/rand"
	"strings"
	"testing"
)

// after is the follower of a whole output.
func after(output string) *follower {
	f := &follower{}
	f.write([]byte(output))
	return f
}

func TestTheFollowerKeepsWhatAProgramSetInItsTerminal(t *testing.T) {
	for _, c := range []struct{ name, output, state string }{
		{"plain text", "hello\r\nworld", ""},
		{"bracketed paste and focus", "\x1b[?2004h$ \x1b[?1004h", "\x1b[?2004h\x1b[?1004h"},
		{"set and taken back", "\x1b[?2004h$ ls\r\n\x1b[?2004l", ""},
		{"several in one", "\x1b[?1;1004h", "\x1b[?1h\x1b[?1004h"},
		{"the last of the mouse's", "\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006h", "\x1b[?1003h\x1b[?1006h"},
		{"any of the mouse's ends it", "\x1b[?1000h\x1b[?1003h\x1b[?1000l", ""},
		{"the full screen comes first", "\x1b[?2004h\x1b[?1049h\x1b[?25l", "\x1b[?1047h\x1b[?2004h\x1b[?25l"},
		{"left again", "\x1b[?1049h\x1b[?25l\x1b[?1049l\x1b[?25h", ""},
		{"what a terminal starts with on", "\x1b[?7l\x1b[?12l", "\x1b[?7l\x1b[?12l"},
		{"synchronised output is not kept", "\x1b[?2026h", ""},
		{"a colour", "\x1b[31mred", "\x1b[31m"},
		{"a colour reset", "\x1b[31mred\x1b[0m", ""},
		{"an empty reset", "\x1b[1;31mred\x1b[m", ""},
		{"reset and set in one", "\x1b[31mred\x1b[0;1m", "\x1b[0;1m"},
		{"colour 0 is no reset", "\x1b[1m\x1b[38;5;0m\x1b[48;2;0;0;0m", "\x1b[1m\x1b[38;5;0m\x1b[48;2;0;0;0m"},
		{"xterm's key orders are no look", "\x1b[>4;2m\x1b[?4m", ""},
		{"insert, keypad and the cursor's shape", "\x1b[4h\x1b=\x1b[5 q", "\x1b[4h\x1b=\x1b[5 q"},
		{"the cursor's own shape again", "\x1b[5 q\x1b[0 q", ""},
		{"line drawing", "\x1b(0lqqk", "\x1b(0"},
		{"line drawing left", "\x1b(0lqqk\x1b(B", ""},
		{"line drawing shifted", "\x1b)0\x0elqqk", "\x1b)0\x0e"},
		{"a soft reset", "\x1b[?1049h\x1b[?1000h\x1b[?25l\x1b[?2004h\x1b[4h\x1b[5 q\x1b[31m\x1b[!p", "\x1b[?1047h\x1b[?1000h"},
		{"a full reset", "\x1b[?1049h\x1b[?25l\x1b[31m\x1b[5 q\x1bc", ""},
		{"a look kept with the cursor", "\x1b[31m\x1b7\x1b[0;1m", "\x1b[31m\x1b7\x1b[m\x1b[0;1m"},
		{"and taken back", "\x1b[31m\x1b7\x1b[0m\x1b8", "\x1b[31m\x1b7\x1b[m\x1b[31m"},
		{"the look before the full screen", "\x1b[31m\x1b[?1049h\x1b[0m", "\x1b[31m\x1b7\x1b[m\x1b[?1047h"},
		{"a link", "\x1b]8;id=1;https://x.dev\x07here", "\x1b]8;id=1;https://x.dev\x1b\\"},
		{"a link's end", "\x1b]8;;https://x.dev\x07here\x1b]8;;\x07", ""},
		{"half a sequence", "text\x1b[?20", "\x1b[?20"},
		{"half an escape", "text\x1b", "\x1b"},
		{"half a title", "text\x1b]0;my ti", "\x1b]0;my ti"},
		{"half a picture", "text\x1bPq#0;2;0;0;0#0~~", "\x1b_"},
		{"a dropped sequence", "text\x1b[?25\x18l", ""},
		{"a title is not what the terminal is set to", "\x1b]0;my title\x07", ""},
	} {
		if got := after(c.output).state(); got != c.state {
			t.Errorf("%s: %q puts the terminal at %q, not at %q", c.name, c.output, got, c.state)
		}
	}
	// A sequence too long to keep: what is left of it says nothing, and what follows it counts.
	f := after("\x1b]52;c;" + strings.Repeat("A", 3*maxSequence))
	if got := f.state(); got != "\x1b]9999;" {
		t.Errorf("a long sequence under way: %q", got)
	}
	f.write([]byte("AA\x07\x1b[?25l"))
	if got := f.state(); got != "\x1b[?25l" {
		t.Errorf("after a long sequence: %q", got)
	}
}

// Wherever the output is cut, a terminal set to the state before the cut and given the rest ends as one that
// had all of it.
func TestTheStateBeforeACutStandsForAllThatCameBefore(t *testing.T) {
	pieces := []string{
		"text", "\r\n", "é✳日本", "\x07", "\x0e", "\x0f", "\x1bc", "\x1b=", "\x1b>", "\x1b(0", "\x1b(B", "\x1b)0", "\x1bn", "\x1b7", "\x1b8",
		"\x1b[31m", "\x1b[1;38;5;0m", "\x1b[m", "\x1b[0;4m", "\x1b[48;2;1;2;0m", "\x1b[?1048h", "\x1b[?1048l", "\x1b[s", "\x1b[u", "\x1b]8;;\x07", "\x1b[>4;1m", "\x1b[!p", "\x1b[4h", "\x1b[4l", "\x1b[2 q", "\x1b[0 q",
		"\x1b[?1049h", "\x1b[?1049l", "\x1b[?47h", "\x1b[?25l", "\x1b[?25h", "\x1b[?7l", "\x1b[?2004h", "\x1b[?2004l", "\x1b[?1;1004h", "\x1b[?1000h",
		"\x1b[?1003h", "\x1b[?1002l", "\x1b[?1006h", "\x1b[?1016l", "\x1b[?2026h", "\x1b[2J", "\x1b[10;20H", "\x1b]0;a title\x07", "\x1b]8;;https://x.dev\x1b\\",
		"\x1bPq#0~~\x1b\\", "\x1b_note\x1b\\", "\x1b[?2\x18", "\x1b[1\x07m",
	}
	random := rand.New(rand.NewSource(1))
	for round := 0; round < 300; round++ {
		var all strings.Builder
		for n := 3 + random.Intn(12); n > 0; n-- {
			all.WriteString(pieces[random.Intn(len(pieces))])
		}
		output := all.String()
		want := after(output).state()
		for cut := 0; cut <= len(output); cut++ {
			before := after(output[:cut]).state()
			if got := after(before + output[cut:]).state(); got != want {
				t.Fatalf("%q cut at %d: %q before it, %q in the end, not %q", output, cut, before, got, want)
			}
		}
	}
}

func TestTheFollowerHearsWhatIsSaidBesideTheScreen(t *testing.T) {
	yes, no := true, false
	title := func(s string) *string { return &s }
	for _, c := range []struct {
		name, output string
		want         heard
	}{
		{"nothing", "text\x1b[31m\r\n", heard{}},
		{"a title", "\x1b]0;my; title\x07", heard{title: title("my; title")}},
		{"a title ended by ESC \\", "\x1b]2;my title\x1b\\", heard{title: title("my title")}},
		{"the last title", "\x1b]0;one\x07\x1b]0;two\x07", heard{title: title("two")}},
		{"no title", "\x1b]0;\x07", heard{title: title("")}},
		{"an icon's name is no title", "\x1b]1;icon\x07", heard{}},
		{"the bell", "ding\x07", heard{bell: true}},
		{"the bell that ends a title is none", "\x1b]0;t\x07", heard{title: title("t")}},
		{"a message", "\x1b]9;The build is done\x07", heard{message: "The build is done"}},
		{"a message with a title", "\x1b]777;notify;Build;done\x1b\\", heard{message: "Build: done"}},
		{"kitty's message", "\x1b]99;i=1:d=0;Hello\x1b\\", heard{message: "Hello"}},
		{"kitty's question is none", "\x1b]99;i=1:p=?;\x1b\\", heard{}},
		{"a progress", "\x1b]9;4;1;40\x07", heard{busy: &yes}},
		{"no progress any more", "\x1b]9;4;0;\x07", heard{busy: &no}},
		{"another order of Windows terminals", "\x1b]9;9;C:\\\x07", heard{}},
	} {
		f := &follower{}
		got := f.write([]byte(c.output))
		same := func(a, b *string) bool { return (a == nil) == (b == nil) && (a == nil || *a == *b) }
		busy := func(a, b *bool) bool { return (a == nil) == (b == nil) && (a == nil || *a == *b) }
		if !same(got.title, c.want.title) || got.bell != c.want.bell || got.message != c.want.message || !busy(got.busy, c.want.busy) {
			t.Errorf("%s: heard %+v", c.name, got)
		}
		// In pieces of one byte, as a slow program writes.
		f = &follower{}
		var last heard
		for i := range []byte(c.output) {
			if h := f.write([]byte(c.output)[i : i+1]); h.title != nil || h.bell || h.message != "" || h.busy != nil {
				last = h
			}
		}
		if !same(last.title, c.want.title) || last.bell != c.want.bell || last.message != c.want.message || !busy(last.busy, c.want.busy) {
			t.Errorf("%s, byte by byte: heard %+v", c.name, last)
		}
	}
}

func BenchmarkFollower(b *testing.B) {
	line := "\x1b[38;5;246m  12 \x1b[0m| the quick brown fox jumps over the lazy dog, again and again\r\n"
	p := []byte(strings.Repeat(line, MaxFrame/len(line)))
	b.SetBytes(int64(len(p)))
	f := &follower{}
	for b.Loop() {
		f.write(p)
	}
}
