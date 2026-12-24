package main

import (
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"strings"
)

// The system's notifications. The webview has none for its page on a Mac, and on Linux nothing that would show them: there the
// window shows them, in Forge's name. The page says what to show and what to take back, and hears which one the person pressed
// (dash/web/src/lib/system-notes.ts). On Windows WebView2 does it for the page.

// note is one of them.
type note struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Body  string `json:"body,omitempty"`
}

// What the person lets the window notify, in the words that a browser has for it.
const (
	notesGranted = "granted"
	notesDenied  = "denied"
	notesUnasked = "default"
)

// notifier is the system's side. Its calls wait for the system, some of them for the person: none is made on the main thread.
type notifier interface {
	may() string // one of the words above, or empty when nothing here shows notifications
	ask() string // asks the person, once, and answers what they said
	show(note) error
	takeBack(id string)
	settings() // opens the place where the person can change what they said
}

// notesWord is what the page says of its notifications.
type notesWord struct {
	Ask      bool     `json:"ask"`
	Show     *note    `json:"show"`
	Gone     []string `json:"gone"`
	Settings bool     `json:"settings"` // the person wants to change what they said
}

const notesMessage = "forge:notes:"

// readNotes reads such a word: forge:notes:<key>:{...}. Nothing that an extension says is to stand under Forge's name.
func readNotes(message, key string) (w notesWord, ok bool) {
	words, ok := keyed(message, notesMessage, key)
	return w, ok && json.Unmarshal([]byte(words), &w) == nil
}

// keyed is what the page says after its key, in a message that begins with kind. The key is the window's, which tells it to the
// page alone: an extension's frame has the bridge too.
func keyed(message, kind, key string) (words string, ok bool) {
	rest, ours := strings.CutPrefix(message, kind)
	said, words, whole := strings.Cut(rest, ":")
	return words, ours && whole && key != "" && subtle.ConstantTimeCompare([]byte(said), []byte(key)) == 1
}

// heardNotes does what the page says.
func (d *desktop) heardNotes(w notesWord) {
	if d.notes == nil {
		return
	}
	if w.Ask {
		d.sayNotes(d.notes.ask())
	}
	if w.Show != nil && w.Show.ID != "" && w.Show.Title != "" {
		if err := d.notes.show(*w.Show); err != nil {
			fmt.Fprintf(d.stderr, "forge-dash-window: a notification was not shown: %v\n", err)
		}
	}
	for _, id := range w.Gone {
		d.notes.takeBack(id)
	}
	if w.Settings {
		d.notes.settings()
	}
}

// lookAtNotes tells the page what may be shown: as it comes, and each time the person is back, who may have changed it in the
// system's settings.
func (d *desktop) lookAtNotes() {
	if d.notes != nil {
		go func() { d.sayNotes(d.notes.may()) }()
	}
}

func (d *desktop) sayNotes(may string) {
	d.mu.Lock()
	d.notesMay = may
	d.mu.Unlock()
	d.track()
}

// notePressed brings the window forward, and the page to what the note is about. token is the word of a Linux desktop that lets
// the window come (letForward).
func (d *desktop) notePressed(id, token string) {
	d.allow(token)
	d.forward(nil)
	command, _ := json.Marshal(map[string]string{"kind": "note", "id": id})
	d.mu.Lock()
	there := d.told != nil
	if !there {
		d.pressed = command // a press on an old one has started the app: track hands it on when the page is there
	}
	d.mu.Unlock()
	if there {
		d.command(command)
	}
}
