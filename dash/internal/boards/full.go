package boards

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"path/filepath"
	"strings"

	"github.com/Giamme/forge/dash/internal/browser"
	"github.com/Giamme/forge/dash/internal/extensions"
)

// Finding is one thing that Design's own check has to say of a board as it is drawn, in the words of the app.
type Finding struct {
	ID     string   `json:"id"`               // the same as long as it is there
	Kind   string   `json:"kind"`             // which rule found it: words, press, system …
	Title  string   `json:"title"`            // "Hard to read"
	Text   string   `json:"text"`             // what is so, and what would be right
	Grave  bool     `json:"grave"`            // a problem, else a warning
	Frames []string `json:"frames,omitempty"` // the ids of the frames it shows on, component:<name> for one that has none
	File   string   `json:"file,omitempty"`   // the page or the stylesheet
	At     []string `json:"at,omitempty"`     // selectors of the elements
	As     string   `json:"as,omitempty"`     // the variant, or the state, that it is so in
	Mend   string   `json:"mend,omitempty"`   // what a press in the app does about it
}

// Problem is a finding of the board b as the rest of the check says one: at its page and its elements, with the frames where only
// some of those that show the page have it.
func (f Finding) Problem(b *Board) extensions.Problem {
	where, field := f.File, some(f.At, 3)
	if where == "" {
		where = BoardName
	}
	shown := 0
	for _, frame := range b.Frames {
		if frame.File == f.File {
			shown++
		}
	}
	var more []string
	if len(f.Frames) > 0 && len(f.Frames) < shown {
		more = append(more, "on "+some(f.Frames, 3))
	}
	if f.As != "" {
		more = append(more, f.As)
	}
	if len(more) > 0 {
		field = strings.TrimSpace(field + " (" + strings.Join(more, ", ") + ")")
	}
	fix := ""
	if f.Mend != "" {
		fix = "one press in Design: " + f.Mend
	}
	return extensions.Problem{File: where, Field: field, Problem: f.Title + ". " + f.Text, Fix: fix}
}

// some names the first few of a list, and how many more there are.
func some(names []string, most int) string {
	if len(names) <= most {
		return strings.Join(names, ", ")
	}
	return fmt.Sprintf("%s and %d more", strings.Join(names[:most], ", "), len(names)-most)
}

// Score says how much of a board goes by its tokens.
type Score struct {
	Word string `json:"word"`
	Text string `json:"text"`
}

// Full is what Design's check says of a board that a browser draws: each frame at its size, in the light and the dark, and
// each component as each of its variants.
type Full struct {
	Browser    string    `json:"browser"`
	SystemOnly bool      `json:"system_only"` // the board is held to its design system
	Drawn      int       `json:"drawn"`       // the frames and components that were looked at
	Score      *Score    `json:"score,omitempty"`
	Findings   []Finding `json:"findings"`
}

// fullBrowser is the browser that the full check draws with, or why there is none.
func fullBrowser(m browser.Machine) (*browser.Chromium, error) {
	c, err := m.FindChromium()
	if err != nil {
		return nil, fmt.Errorf("%w: the full check draws the board with the browser the app's window uses", err)
	}
	if c == nil {
		return nil, ErrNoBrowserToCheck
	}
	return c, nil
}

// ErrNoBrowserToCheck is CheckFull's answer when this computer has no browser to draw with.
var ErrNoBrowserToCheck = errors.New("no Chrome, Edge, Brave or Chromium was found: the full check draws the board with the browser the app's window uses. " +
	"Install one, name it with " + browser.ChromeVariable + ", or leave --full out for what the files alone tell")

// CheckFull opens the board in dir in the browser that shot uses, with no network, and has Design's own check go over all of
// it: the rules of the app, from the app's files. systemOnly holds the board to its design system, as the switch in the app
// does; a board that uses the project's one is held to it anyway.
func CheckFull(ctx context.Context, m browser.Machine, dir string, systemOnly bool) (Full, error) {
	c, err := fullBrowser(m)
	if err != nil {
		return Full{}, err
	}
	b, err := Read(dir)
	if err != nil {
		return Full{}, err
	}
	s, err := newBench(dir, b)
	if err != nil {
		return Full{}, err
	}
	defer s.close()
	asked := url.Values{"board": {s.name}}
	if systemOnly {
		asked.Set("system-only", "1")
	}
	said, err := s.hearing(ctx, func(done <-chan struct{}) error {
		return m.Visit(ctx, c, s.address("bench.html", asked), done)
	})
	if err != nil {
		return Full{}, fmt.Errorf("%s: %w", filepath.Base(dir), err)
	}
	answer := struct {
		Error string `json:"error"`
		Full
	}{}
	if err := json.Unmarshal(said, &answer); err != nil {
		return Full{}, fmt.Errorf("%s: what the check said does not read: %w", filepath.Base(dir), err)
	}
	if answer.Error != "" {
		return Full{}, fmt.Errorf("%s: the check broke off: %s", filepath.Base(dir), answer.Error)
	}
	answer.Browser = c.Name
	if answer.Findings == nil {
		answer.Findings = []Finding{}
	}
	return answer.Full, nil
}
