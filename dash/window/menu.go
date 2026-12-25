package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// The menu bar, on a Mac. Wails brings one of its own: its Help opens Wails' website in the window, its zoom works against
// the app's interface size, it has no Settings, and its Close closes the window from a terminal too. This one is Forge's:
// what the page can do stands there under the page's own keys (menu.json, which dash/web/src/workbench/window-menu.test.ts
// holds to the page's table of keys), and the rest is the system's.
//
// A key goes to the page first, as in any browser, and to the menu only when the page left it. An item is for the pointer,
// for whoever looks for a command by its name, and for the time when the window is closed.

//go:embed menu.json
var menuJSON []byte

// menuEntry is a menu, an item of one, or, with no title, the line between two groups of items.
type menuEntry struct {
	Title string `json:"title"`
	Shown string `json:"shown,omitempty"` // the title while what Needs names is shown: Hide, for Show
	Keys  string `json:"keys,omitempty"`
	// What it does: something of the system's (roles), a command of the page's as its keys have it
	// (dash/web/src/workbench/keys.ts), or an address for the browser of the person.
	Role    string          `json:"role,omitempty"`
	Command json.RawMessage `json:"command,omitempty"`
	Open    string          `json:"open,omitempty"`
	Needs   string          `json:"needs,omitempty"` // what the page must be able to do now (menuState.Can)
	Opens   bool            `json:"opens,omitempty"` // it shows something, so a closed window comes back for it
	Box     bool            `json:"box,omitempty"`   // the box about Forge closes instead, when it has the keyboard
	Items   []menuEntry     `json:"items,omitempty"`
}

// roles are what a Mac does by itself for an item: AppKit sends it to whoever has the keyboard, so Copy copies in a page of an
// extension too. Two of them have a word of the window's own in it: quit (mayQuit) and close-window (mayClose).
var roles = map[string]application.Role{
	"services":    application.ServicesMenu,
	"hide":        application.Hide,
	"hide-others": application.HideOthers,
	"show-all":    application.ShowAll,
	"quit":        application.Quit,
	"undo":        application.Undo,
	"redo":        application.Redo,
	"cut":         application.Cut,
	"copy":        application.Copy,
	"paste":       application.Paste,
	"delete":      application.Delete,
	"select-all":  application.SelectAll,
	"window":      application.WindowMenu,
	"front":       application.BringAllToFront,
	// These four are the window's, and grey while it is closed.
	"full-screen":  application.ToggleFullscreen,
	"minimize":     application.Minimise,
	"zoom":         application.Zoom,
	"close-window": application.CloseWindow, // performClose:, which is what the red button does
}

var windowRoles = []string{"full-screen", "minimize", "zoom", "close-window"}

func menuEntries() []menuEntry {
	var entries []menuEntry
	if err := json.Unmarshal(menuJSON, &entries); err != nil {
		panic("menu.json: " + err.Error()) // a test reads it too
	}
	return entries
}

// menuItem is an item of the menu bar that changes with the page or the window.
type menuItem struct {
	menuEntry
	item *application.MenuItem
}

// menuBar builds the menu bar. Until the page says what it can do, the items that need it are grey.
func (d *desktop) menuBar() *application.Menu {
	bar := application.NewMenu()
	for _, menu := range menuEntries() {
		into := bar.AddSubmenu(menu.Title)
		if role, ok := roles[menu.Role]; ok {
			bar.FindByLabel(menu.Title).SetRole(role)
		}
		for _, entry := range menu.Items {
			d.addItem(into, entry)
		}
	}
	return bar
}

func (d *desktop) addItem(into *application.Menu, entry menuEntry) {
	switch {
	case entry.Title == "":
		into.AddSeparator()
		return
	case entry.Role == "services":
		into.AddRole(application.ServicesMenu) // the system fills it
		return
	case entry.Role == "recent":
		d.addRecent(into, entry.Title)
		return
	}
	item := into.Add(entry.Title)
	if entry.Keys != "" {
		item.SetAccelerator(entry.Keys)
	}
	switch {
	case entry.Role == "about":
		item.OnClick(func(*application.Context) { d.onMain(func() { about(d.starter.Version) }) })
	case entry.Role != "":
		item.SetRole(roles[entry.Role])
	case entry.Open != "":
		item.OnClick(func(*application.Context) { d.openAddress(entry.Open) })
	default:
		item.SetEnabled(false)
		item.OnClick(func(*application.Context) {
			box := false
			if entry.Box {
				d.onMain(func() { box = closeBox(d.win) })
			}
			if !box {
				d.command(entry.Command)
			}
		})
	}
	if entry.Command != nil || slices.Contains(windowRoles, entry.Role) {
		d.items = append(d.items, menuItem{entry, item})
	}
}

// menuState is what the page says of itself for the menu bar, the Dock and the taskbar (dash/web/src/workbench/window-menu.ts).
type menuState struct {
	Can     []string `json:"can"`     // what it can do now: "app" once it is there, "page" with the desk, and what an item Needs
	Shown   []string `json:"shown"`   // what of it is shown: the sidebar, the drawer, the detail pane
	Waiting int      `json:"waiting"` // how many things wait for the person
	Stopped bool     `json:"stopped"` // the app behind the page is gone
}

// menuMessage begins the page's word of its state.
const menuMessage = "forge:menu:"

// maxMenuMessage is far more than the page has to say.
const maxMenuMessage = 1024

// readMenu reads the page's word of its state.
func readMenu(message string) (menuState, bool) {
	var s menuState
	said, ok := strings.CutPrefix(message, menuMessage)
	if !ok || len(said) > maxMenuMessage || json.Unmarshal([]byte(said), &s) != nil || s.Waiting < 0 {
		return menuState{}, false
	}
	return s, true
}

func (s menuState) can(what string) bool   { return slices.Contains(s.Can, what) }
func (s menuState) shown(what string) bool { return slices.Contains(s.Shown, what) }

// face is how an item stands in the menu while the page is in state s and the window full screen, closed, or covered by a dialog of
// the system's: its title, and whether it can be picked.
func (e menuEntry) face(s menuState, fullscreen, closed, covered bool) (title string, enabled bool) {
	shown := s.shown(e.Needs)
	if e.Role == "full-screen" {
		shown = fullscreen
	}
	enabled = !closed || e.Opens
	if e.Command != nil {
		enabled = enabled && s.can("page") && (e.Needs == "" || s.can(e.Needs))
	}
	if covered && (e.Command != nil || e.Role == "close-window") {
		enabled = false // the dialog comes first: what happened under it nobody would see
	}
	if e.Shown != "" && shown {
		return e.Shown, enabled
	}
	return e.Title, enabled
}

// showMenu brings the menu bar and the icon in the Dock, or in the taskbar of Windows, in step with the page and the window. The
// caller holds no lock.
func (d *desktop) showMenu() {
	if d.goos == "linux" {
		return
	}
	d.onMain(func() {
		d.mu.Lock()
		s, fullscreen, closed, covered := d.menu, d.told != nil && d.told.Fullscreen, d.closed, d.folderFor != ""
		lately := len(d.recent.roots) > 0
		d.mu.Unlock()
		for _, m := range d.items {
			title, enabled := m.face(s, fullscreen, closed, covered)
			if m.item.Label() != title {
				m.item.SetLabel(title)
			}
			if m.item.Enabled() != enabled {
				m.item.SetEnabled(enabled)
			}
		}
		if d.recent.menu != nil {
			d.recent.menu.SetEnabled(lately && !covered)
		}
		badge(d.win, s.Waiting)
	})
}

// setMenu takes the page's word of its state, or none while another page loads.
func (d *desktop) setMenu(s menuState) {
	d.mu.Lock()
	d.menu = s
	over := s.Stopped && d.closed
	d.mu.Unlock()
	if over {
		d.end() // nothing is left that its icon in the Dock could stand for
		return
	}
	d.showMenu()
}

// badgeText is what the icon in the Dock says of n things that wait: nothing of none.
func badgeText(n int) string {
	switch {
	case n <= 0:
		return ""
	case n > 99:
		return "99+"
	}
	return strconv.Itoa(n)
}

// waitingWords says it for whoever hears the taskbar and does not see it.
func waitingWords(n int) string {
	if n == 1 {
		return "1 thing waits for you"
	}
	return strconv.Itoa(n) + " things wait for you"
}

// command has the page do what an item of the menu says. A closed window comes back for it.
func (d *desktop) command(c json.RawMessage) {
	if d.isClosed() {
		d.forward()
	}
	d.tell(commandScript(c))
}

// What the side buttons of a mouse do, as in a browser (takeMouse).
const (
	backCommand    = `{"kind":"back"}`
	forwardCommand = `{"kind":"forward"}`
)

// openAddress opens an address in the browser of the person: the window has no way back from another site.
func (d *desktop) openAddress(address string) {
	if err := d.app.Browser.OpenURL(address); err != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: %s did not open: %v\n", address, err)
	}
}

// quitCommand asks the page to end the app: at once, or, when something still runs in it, once the person has said so.
const quitCommand = `{"kind":"quit"}`

// quitWait is how long the page has to say that it takes care of it. One that hangs must not keep the window open.
const quitWait = 2 * time.Second

// mayQuit is asked before the program ends, whoever ends it: Quit in the menu bar or the Dock, or the system as the person logs
// out, which is kept waiting by nothing. On a Mac Quit ends the app and not its window alone, and the page sees to that.
func (d *desktop) mayQuit() bool {
	if d.goos != "darwin" || d.leaving.Load() || !d.there() || systemQuits() {
		d.leaving.Store(true)
		return true
	}
	if d.asking.CompareAndSwap(false, true) {
		go func() {
			defer d.asking.Store(false)
			d.askQuit(quitWait)
		}()
	}
	return false
}

// askQuit asks the page, and ends the window, with the app left running, when the page does not answer.
func (d *desktop) askQuit(wait time.Duration) {
	select {
	case <-d.took: // an answer that came too late, to a question before this one
	default:
	}
	d.dropFolder() // what the page asks would stand under it
	d.tell(commandScript([]byte(quitCommand)))
	select {
	case <-d.took:
	case <-time.After(wait):
		fmt.Fprintf(d.stderr, "forge-dash-window: the page did not take Quit: closing the window alone\n")
		d.end()
	}
}

// mayClose is asked before the window closes. On a Mac a program goes on without its window, and so does this one as long as
// there is an app behind it: its icon stays in the Dock, with the number of what waits for the person, and a press on it brings
// the window back as it was.
func (d *desktop) mayClose() bool {
	if d.goos != "darwin" || d.leaving.Load() {
		return true
	}
	if d.there() {
		d.hide()
	} else {
		go d.end() // it waits for the main thread, which may wait for this answer
	}
	return false
}

// there says whether the app's page is in the window, with the app behind it.
func (d *desktop) there() bool { return d.pageCan("app") }

func (d *desktop) pageCan(what string) bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.menu.can(what)
}
