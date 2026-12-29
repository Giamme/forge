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

// TerminalSeen is for a user who looks at a terminal, or whose terminal went on without them: its note is read. One
// that said it waits for them has nothing left to say, and goes.
func (c *Center) TerminalSeen(id string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	i := slices.IndexFunc(c.state.Notes, func(n Note) bool { return n.Terminal == id })
	switch {
	case i < 0:
		return
	case c.state.Notes[i].Waiting:
		c.state.Notes = slices.Delete(c.state.Notes, i, i+1)
	case !c.state.Notes[i].Read:
		c.state.Notes[i].Read = true
	default:
		return
	}
	c.changed(nil)
}
