package notify

import "slices"

// TerminalNews is what a terminal has to say to a user who does not look at it.
type TerminalNews struct {
	ID    string // the terminal's
	Title string
	Meta  string
	Lamp  string
	Waits bool // it waits for the user
}

// TerminalNote tells what a terminal has to say. A terminal has one note: what it says now takes the place of
// what it said before.
func (c *Center) TerminalNote(news TerminalNews) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.On(Terminal) {
		return
	}
	c.state.Notes = slices.DeleteFunc(c.state.Notes, func(n Note) bool { return n.Terminal == news.ID })
	c.changed(c.add([]Note{{Kind: Terminal, Title: news.Title, Meta: news.Meta, Lamp: news.Lamp, Terminal: news.ID, Waiting: news.Waits}}))
}

// TerminalSeen is for a user who looks at a terminal, or whose terminal went on without them: its note is read,
// and waits no more.
func (c *Center) TerminalSeen(id string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	touched := false
	for i := range c.state.Notes {
		if n := &c.state.Notes[i]; n.Terminal == id && (!n.Read || n.Waiting) {
			n.Read, n.Waiting = true, false
			touched = true
		}
	}
	if touched {
		c.changed(nil)
	}
}
