package extensions

// What whoever plans a piece of work is told of the extensions: what each is for, in its own words, and whether it is on. The
// app says it to forge in a planning chat, which can then suggest one and ask some of them small questions by itself, and
// `forge dash ext list --for-planning` says it to an agent in a terminal and to forge's planner. It is kept short: it goes
// along with every conversation.

import (
	"fmt"
	"path"
	"strings"
)

// Useful is an extension as whoever plans is told of it.
type Useful struct {
	ID    string `json:"id"`
	Key   string `json:"key"`
	Name  string `json:"name"`
	About string `json:"about,omitempty"` // what it is, in a few words
	When  string `json:"when,omitempty"`  // when to use it, as its own skill says
	On    bool   `json:"on"`
	Skill string `json:"skill,omitempty"` // the skill that it brings for an agent in a terminal
	// Chat is its chat that can take a conversation over, "" when it has none; Reads are its tools, by their whole names,
	// that forge may call by itself while a run is talked over.
	Chat  string   `json:"chat,omitempty"`
	Reads []string `json:"reads,omitempty"`
}

const (
	longestAbout = 160 // characters
	longestWhen  = 420
)

// Useful are the extensions that somebody who plans work in project can use, those that are on first. One that is off is among
// them too, since the person can turn it on, but what nobody ever allowed is left out unless it is the app's own: its words
// would reach a model before anybody has read them.
func (m *Manager) Useful(project string) []Useful {
	var on, off []Useful
	for _, e := range m.List(project).Extensions {
		if e.Manifest == nil || e.ID == "" || !(len(e.Manifest.Chats) > 0 || len(e.Manifest.Tools) > 0) {
			continue
		}
		mayCome := e.State == StateOff || e.Source == SourceBuiltIn && (e.State == StateConsent || e.State == StateChanged)
		if !e.On() && !mayCome {
			continue
		}
		u := Useful{ID: e.ID, Key: e.Key, Name: e.Name, About: shortAbout(e.About), When: e.when(), On: e.On()}
		if a := e.Manifest.App; a != nil && a.Title != "" {
			u.Name = a.Title
		}
		if len(e.Manifest.Chats) > 0 {
			u.Chat = e.Manifest.Chats[0].ID
		}
		if len(e.Manifest.Skills) > 0 {
			u.Skill = path.Base(e.Manifest.Skills[0])
		}
		if !u.On {
			off = append(off, u)
			continue
		}
		for _, name := range e.Manifest.Planning {
			u.Reads = append(u.Reads, e.ID+ToolSeparator+name)
		}
		on = append(on, u)
	}
	return append(on, off...)
}

// shortAbout is what an extension says of itself, up to where it begins to explain.
func shortAbout(about string) string {
	about = strings.TrimSpace(about)
	for _, end := range []string{". ", ": ", "; "} {
		about, _, _ = strings.Cut(about, end)
	}
	return clipText(strings.TrimSuffix(about, "."), longestAbout)
}

// when says when to use the extension: its skill's own words, from "Use when" on, or else what its agents are good at.
func (e Extension) when() string {
	for _, folder := range e.Manifest.Skills {
		text, err := readLimited(e.FS(), path.Join(folder, "SKILL.md"), 1<<20)
		if err != nil {
			continue
		}
		said := headOf(string(text))["description"]
		if at := strings.Index(said, "Use when"); at >= 0 {
			said = said[at:]
		}
		if said != "" {
			return clipText(said, longestWhen)
		}
	}
	var good []string
	for _, name := range sortedKeys(e.Manifest.Agents) {
		if about := strings.TrimSpace(e.Manifest.Agents[name].About); about != "" {
			good = append(good, strings.TrimSuffix(about, ".")+".")
		}
	}
	return clipText(strings.Join(good, " "), longestWhen)
}

// UsefulText is the list in words, a line for each. skills: with the skill of each, for an agent that works with it itself.
func UsefulText(list []Useful, skills bool) string {
	var b strings.Builder
	for _, u := range list {
		more := ""
		if skills && u.Skill != "" {
			more = ", skill `" + u.Skill + "`"
		}
		if !u.On {
			more += ", not turned on"
		}
		fmt.Fprintf(&b, "- %s (`%s`%s)", u.Name, u.ID, more)
		said := strings.TrimSpace(strings.Join([]string{dotted(u.About), u.When}, " "))
		if said != "" {
			b.WriteString(": " + said)
		}
		b.WriteString("\n")
	}
	return b.String()
}

func dotted(text string) string {
	if text == "" || strings.HasSuffix(text, ".") || strings.HasSuffix(text, "…") {
		return text
	}
	return text + "."
}

// SuggestFence opens the block that an answer suggests an extension with; the app's page shows it as a card
// (dash/web/src/lib/suggested.ts).
const SuggestFence = "```forge-suggest"

// ChatKnows is what forge is told of the extensions while it answers in a planning chat. declined are the ids of those that the
// person does not want in this chat.
func ChatKnows(list []Useful, declined []string) string {
	var can []Useful
	var reads, no []string
	for _, u := range list {
		if len(u.Reads) > 0 {
			reads = append(reads, u.Name)
		}
		if u.Chat == "" {
			continue
		}
		can = append(can, u)
		for _, id := range declined {
			if id == u.ID {
				no = append(no, u.Name)
			}
		}
	}
	var parts []string
	if len(can) > 0 {
		parts = append(parts, `This conversation is in forge's app, which has extensions: each has a page of its own, and an AI that can take this very
conversation over, do its work on that page beside it, and give the conversation back to you. No run starts for that.

`+strings.TrimSpace(UsefulText(can, false))+`

When one of them would help more than words before anything is built, suggest it: screens that nobody has drawn yet, a change
whose reach nobody knows, an icon or a logo, a check that fails. Most requests need none of them; then name none. To suggest
one, end your answer with a block like this, and write nothing after it:

`+SuggestFence+`
extension: design
title: Draw the three screens first
text: Design takes over this chat and draws them on a board beside it. Nothing is built yet.
key: Draw it in Design
ask: Draw the three screens of the checkout, for a phone and a desktop: cart, delivery, payment. Keep the app's own look.
`+"```"+`

The user sees a card with that key and "Not now". The key hands the conversation over, with ask as the first thing to do.
- Each of the five is one line, in the user's language. extension is its name in the list as written between the backticks; title says
  what it would do, in eight words at most; text is what happens then; key has four words at most; ask says all that it has to do.
- What one of them makes is made there and never by you: not with its skill, not with its tools from a shell, and not by writing its
  files, for the user would be left in this chat and see nothing of it grow. Asked outright for such a thing, suggest it at once: one
  sentence, then the block.
- Answer first. The block is an offer at the end, never a reason to hold back what you can say now.
- One at a time, and each extension once in a conversation. One that is not turned on can be suggested like the others: the
  key asks the user to turn it on.
- You suggest, and the user decides. When they go on without it, so do you.`)
	}
	if len(reads) > 0 {
		parts = append(parts, "You have tools that read what "+inWords(reads)+" know"+map[bool]string{true: "s"}[len(reads) == 1]+
			". Use them by yourself where an answer hangs on it, such as what a change would reach, whether an\n"+
			"issue is there already or why a check fails, rather than ask the user or suggest the extension for it. They change nothing.")
	}
	if len(no) > 0 {
		parts = append(parts, "The user said \"Not now\" to "+inWords(no)+" in this conversation: do not suggest it again.")
	}
	return strings.Join(parts, "\n\n")
}

// inWords is names as a sentence has them: a, b and c.
func inWords(names []string) string {
	if len(names) < 2 {
		return strings.Join(names, "")
	}
	return strings.Join(names[:len(names)-1], ", ") + " and " + names[len(names)-1]
}
