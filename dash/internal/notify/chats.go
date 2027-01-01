package notify

import (
	"regexp"
	"strings"
	"time"
	"unicode"
)

// Answer is what came of something the user asked in a planning chat.
type Answer struct {
	Key    string // the chat's
	Title  string
	Repo   string // its folder, or the names of several
	Goal   bool   // they asked for a draft of the goal
	Failed bool   // nothing came
	Text   string // what the model wrote, in Markdown, or in a sentence why nothing came
	At     time.Time
}

// ChatAnswered tells of an answer in a chat that the user does not have in front of them. A chat has one note, of what
// came last.
func (c *Center) ChatAnswered(a Answer) {
	what, lamp := "Answer ready: ", "green"
	switch {
	case a.Failed && a.Goal:
		what, lamp = "No goal: ", "red"
	case a.Failed:
		what, lamp = "No answer: ", "red"
	case a.Goal:
		what = "Goal ready: "
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.drop(func(n Note) bool { return n.Chat == a.Key })
	c.changed(c.add([]Note{{Kind: Chat, Title: what + firstNonEmpty(a.Title, "a chat"),
		Meta: join(folderName(a.Repo), opening(a.Text)), Lamp: lamp, At: a.At.UnixMilli(), Chat: a.Key}}))
}

// ChatGone forgets the note of a chat that was removed: it leads nowhere.
func (c *Center) ChatGone(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.drop(func(n Note) bool { return n.Chat == key }) {
		c.changed(nil)
	}
}

// maxOpening: characters of an answer that its note has, a line at most beside the chat's name.
const maxOpening = 90

// opening is how a text in Markdown begins: its first sentence, without its full stop, cut after a word where it is long.
func opening(text string) string {
	sentences := sentencesOf(plainLine(text))
	if len(sentences) == 0 {
		return ""
	}
	first := []rune(strings.TrimSuffix(sentences[0], "."))
	if len(first) <= maxOpening {
		return string(first)
	}
	cut := string(first[:maxOpening])
	if at := strings.LastIndexByte(cut, ' '); at > len(cut)/2 {
		cut = cut[:at]
	}
	return strings.TrimRight(cut, " ,;:") + "…"
}

// marks are what a line of Markdown begins with: a heading's, a list's, a quote's.
var marks = regexp.MustCompile(`^(?:(?:#{1,6}|>|[-*+]|\d+[.)])\s+)+`)

// plainLine is the first line of a Markdown text that has words, without its marks.
func plainLine(text string) string {
	fenced := false // in a block: code, or what forge suggests (extensions.SuggestFence)
	for line := range strings.Lines(text) {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "```") {
			fenced = !fenced
			continue
		}
		if fenced || !strings.ContainsFunc(line, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }) {
			continue
		}
		return strings.NewReplacer("**", "", "`", "").Replace(marks.ReplaceAllString(line, ""))
	}
	return ""
}
