package term

import (
	"regexp"
	"strings"
	"time"
	"unicode"
)

// Turn is whose turn it is in a terminal.
type Turn string

const (
	TurnWork Turn = "work" // its program works
	TurnYou  Turn = "you"  // it did its part and waits for the person
	TurnAsks Turn = "asks" // it stopped on a question: it goes on once the person answers
)

// A harness says how it stands in the title of its window: a sign that turns while it works, a still one once
// it waits, and with some of them words. Read from the CLIs themselves: Claude Code turns ◐ ◑ (before that,
// dots of braille) and rests on ✳; Codex turns dots of braille and writes "[!] Action Required | folder";
// Gemini CLI writes "✦ Working…", "◇ Ready" and "✋ Action Required"; Cursor's writes the words alone.
var (
	worksWords = regexp.MustCompile(`(?i)^working\b`)
	asksWords  = regexp.MustCompile(`(?i)^(action required|waiting for (confirmation|approval|permission))\b`)
	youWords   = regexp.MustCompile(`(?i)^(ready|waiting for you)\b`)
	// What stands between such words and what the title is about.
	afterWords = regexp.MustCompile(`^[\s.…|:·•(\-–—]+`)
	// A sign of one character in brackets, which some let blink: [!] and [.].
	bracketed = regexp.MustCompile(`^\[ ?\S ?\]\s*`)
	// The person and the machine, which a shell writes before the folder: ayoub@mac: ~/code.
	atMachine = regexp.MustCompile(`^[\w.-]+@[\w.-]+:\s*`)
)

// maxWords is how many characters of a title are kept.
const maxWords = 100

// readTitle takes a title apart: whose turn its sign or its first words say it is ("" when they say nothing),
// and what it says without them. The words stay the same while a sign turns before them.
func readTitle(title string) (words string, turn Turn) {
	title = strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		if unicode.Is(unicode.Cf, r) || r == '\ufe0f' || r == '\ufe0e' { // no mark of its own: a joiner, a picture's variant
			return -1
		}
		return r
	}, strings.ToValidUTF8(title, ""))), " ")
	if at := strings.IndexFunc(title, starts); at > 0 {
		for _, r := range title[:at] {
			if sign := signTurn(r); sign != "" {
				turn = sign
				break
			}
		}
		title = title[at:]
	} else if at < 0 {
		for _, r := range title {
			if sign := signTurn(r); sign != "" {
				return "", sign
			}
		}
		return "", ""
	}
	title = bracketed.ReplaceAllString(title, "")
	for _, say := range []struct {
		words *regexp.Regexp
		turn  Turn
	}{{asksWords, TurnAsks}, {worksWords, TurnWork}, {youWords, TurnYou}} {
		found := say.words.FindString(title)
		// "Ready player one" is a title: the words of a state stand alone, or with a mark after them.
		if found == "" || (len(title) > len(found) && !afterWords.MatchString(strings.TrimLeft(title[len(found):], " "))) {
			continue
		}
		turn = say.turn
		title = strings.TrimSpace(afterWords.ReplaceAllString(title[len(found):], ""))
		if strings.Count(title, ")") > strings.Count(title, "(") {
			title = strings.TrimSuffix(title, ")")
		}
		break
	}
	title = strings.TrimSpace(atMachine.ReplaceAllString(title, ""))
	if runes := []rune(title); len(runes) > maxWords {
		title = strings.TrimSpace(string(runes[:maxWords]))
	}
	return title, turn
}

// starts says whether the words of a title can start with r: anything else before them is a sign.
func starts(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsNumber(r) || strings.ContainsRune("~/.([{\"'#$@", r)
}

// signTurn is what a sign in front of a title says.
func signTurn(r rune) Turn {
	switch {
	case r >= 0x2800 && r <= 0x28ff, // dots of braille
		r >= 0x25d0 && r <= 0x25d3, r >= 0x25f4 && r <= 0x25f7, r >= 0x25dc && r <= 0x25df, // circles that turn
		r == '✦', r == '⏳', r == '⌛', r == '⏲':
		return TurnWork
	case r == '✋':
		return TurnAsks
	case r == '✳', r == '◇':
		return TurnYou
	}
	return ""
}

// waitsForTyping are programs a shell runs that wait at a prompt of their own: they are not at work, whatever
// they do. A program on the full screen (an editor, a pager) is none either.
var waitsForTyping = map[string]bool{
	"ssh": true, "mosh": true, "mosh-client": true, "tmux": true, "screen": true, "su": true, "sudo": true, "login": true,
	"python": true, "python3": true, "node": true, "irb": true, "ghci": true, "psql": true, "mysql": true, "sqlite3": true,
	"redis-cli": true, "mongosh": true, "gdb": true, "lldb": true, "bc": true, "cat": true,
}

// atWork says whether a command that runs in a shell works, as far as its name tells.
func atWork(runs string) bool {
	name, _, more := strings.Cut(runs, " ")
	if interactive[name] {
		return more
	}
	// With something to run it works (python3 train), without it is a prompt.
	return !waitsForTyping[name] || (more && name != "ssh" && name != "mosh" && name != "tmux" && name != "screen")
}

const (
	// newsDelay: a harness that waits for the person a moment is at work again when it was only between two
	// steps, so what a terminal has to say is told once it has stayed so this long.
	newsDelay = 1500 * time.Millisecond
	// callsApart is the least time between two bells or messages of one terminal that are told.
	callsApart = 10 * time.Second
	// longCommand: a command that ran at least this long in a shell is told when it ends.
	longCommand = 20 * time.Second
	// lookDelay: how long after its output or its input a session looks at what runs in it.
	lookDelay = 150 * time.Millisecond
	// soonDelay gathers the changes a program makes in a moment (its title, say) into one word to the pages.
	soonDelay = 120 * time.Millisecond
)

// NewsKind is what a terminal has to say to a person who does not look at it.
type NewsKind string

const (
	NewsYou   NewsKind = "you"   // its program did its part and waits for the person
	NewsAsks  NewsKind = "asks"  // its program asks something
	NewsDone  NewsKind = "done"  // a long command ended in a shell
	NewsEnded NewsKind = "ended" // its program ended by itself
	NewsSays  NewsKind = "says"  // its program sent the person a message (OSC 9, 777 or 99)
	NewsRang  NewsKind = "rang"  // its program rang the bell
)

// News is told once, of a terminal no page shows to the person (Options.OnNews).
type News struct {
	Kind    NewsKind
	Session Info
	Text    string        // NewsSays: the message; NewsDone: the command
	Took    time.Duration // NewsDone: how long the command ran
}

// The rest of a session's side of it. Each is called with mu held, and says whether the pages should be told.

// hear takes what the output said beside the screen.
func (s *Session) hear(h heard) bool {
	changed := false
	if h.title != nil {
		words, sign := readTitle(*h.title)
		changed = words != s.said
		s.said, s.sign, s.titler = words, sign, s.prog.Foreground()
	}
	if h.busy != nil {
		s.busy = *h.busy
	}
	changed = s.takeTurn() || changed
	if message, _ := readTitle(h.message); message != "" {
		if s.tellNow(News{Kind: NewsSays, Text: message}) {
			s.spoke = s.turns
		}
	} else if h.bell && !s.noted {
		s.tellNow(News{Kind: NewsRang})
	}
	return changed
}

// turnNow is whose turn it is by all that is known.
func (s *Session) turnNow() Turn {
	switch {
	case s.exited:
		return ""
	case s.busy || s.sign == TurnWork:
		return TurnWork
	case s.sign == TurnAsks:
		return TurnAsks
	case s.sign == TurnYou:
		if s.worked {
			return TurnYou
		}
		return "" // it has only started: nothing waits
	case s.runs != "" && !s.all.fullScreen() && atWork(s.runs):
		return TurnWork
	}
	return ""
}

// takeTurn works out whose turn it is, and has it told in a moment when it is the person's now.
func (s *Session) takeTurn() bool {
	turn := s.turnNow()
	if turn == TurnWork {
		s.worked = true
	}
	if turn == s.turn {
		return false
	}
	was := s.turn
	s.turn, s.turned = turn, time.Now()
	s.turns++
	switch {
	case turn == TurnAsks:
		s.tellLater(News{Kind: NewsAsks})
	case turn == TurnYou && was != "":
		s.tellLater(News{Kind: NewsYou})
	case turn == TurnWork: // it goes on: what it waited for came
		s.unseen = false
		if s.noted && s.m.opts.OnSeen != nil {
			go s.m.opts.OnSeen(s.id) // not under mu
		}
		s.noted = false
	}
	return true
}

// tellLater tells news once whose turn it is has stayed as it is for a moment, unless its program said itself what
// it waits for.
func (s *Session) tellLater(news News) {
	turn := s.turns
	time.AfterFunc(newsDelay, func() {
		s.mu.Lock()
		if s.turns == turn && s.spoke != turn {
			s.tellNow(news)
		}
		s.mu.Unlock()
	})
}

// tellNow takes news of the session: the pages mark it for a person who is elsewhere, and one who does not see
// it at all is told. A program that calls again and again is heard once in a while. It says whether it took them.
func (s *Session) tellNow(news News) bool {
	if s.closing || (news.Kind == NewsRang || news.Kind == NewsSays) && time.Since(s.told) < callsApart {
		return false
	}
	looked, held := s.looked()
	if held {
		return false
	}
	s.unseen, s.told = true, time.Now()
	tell := !looked && s.m.opts.OnNews != nil
	s.noted = s.noted || tell
	go func() { // not under mu
		s.m.changed()
		if tell {
			news.Session = s.Info()
			s.m.opts.OnNews(news)
		}
	}()
	return true
}

// steady is how long a command has run before it is told: a tab does not flicker with each ls.
const steady = 700 * time.Millisecond

// lookAgain is when a session looks once more while it finds the shell itself in front. On a busy computer a shell takes
// a while to start what was typed, and a command that prints nothing gives no sign of it.
var lookAgain = [...]time.Duration{time.Second, 3 * time.Second, 10 * time.Second}

// stir has the session look at what runs in it a moment after something came out of it or went in, once for all that
// happens until then.
func (s *Session) stir() {
	s.again = 0
	s.lookIn(lookDelay)
}

// lookIn has the session look after that long, unless it does so sooner anyway.
func (s *Session) lookIn(after time.Duration) {
	at := time.Now().Add(after)
	if s.exited || s.closing || (s.looking != nil && !at.Before(s.lookAt)) {
		return
	}
	if s.looking != nil {
		s.looking.Stop()
	}
	s.looking, s.lookAt = time.AfterFunc(after, s.look), at
}

// look reads which command is in front, and where the program is.
func (s *Session) look() {
	s.mu.Lock()
	s.looking = nil
	gone, front, runs, harness := s.exited || s.closing, s.front, s.runs, s.harness != ""
	s.mu.Unlock()
	if gone {
		return
	}
	own := s.prog.Pid()
	now := s.prog.Foreground()
	folder := folderOf(own)
	if now == 0 || now == own || harness { // what a harness has in front is its own affair
		now, runs = own, ""
	} else if now != front || runs == "" {
		runs = runsOf(argumentsOf(now))
	}

	s.mu.Lock()
	changed := folder != "" && folder != s.folder && (s.folder != "" || folder != s.real)
	if folder != "" {
		s.folder = folder
	}
	if now != s.front {
		s.front, s.fronted = now, time.Now()
		if now == own && s.titler != own && s.titler != 0 { // the title of a command that is over
			changed = changed || s.said != ""
			s.said, s.sign, s.titler = "", "", 0
			s.takeTurn()
		}
	}
	if now != own && time.Since(s.fronted) < steady {
		runs = "" // it may be over in a moment
		s.lookIn(steady)
	} else if now == own && !harness && seesCommands && s.again < len(lookAgain) {
		s.lookIn(lookAgain[s.again])
		s.again++
	}
	if runs != s.runs {
		done, took := s.runs, time.Since(s.fronted)
		s.runs = runs
		changed = true
		if s.turn == TurnWork {
			took = time.Since(s.turned)
		}
		s.takeTurn()
		if s.turn == "" && done != "" && runs == "" && took >= longCommand && atWork(done) {
			s.tellLater(News{Kind: NewsDone, Text: done, Took: took})
		}
	}
	s.mu.Unlock()
	if changed {
		s.m.soon()
	}
}
