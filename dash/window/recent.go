package main

import (
	"cmp"
	"encoding/json"
	"net/http"
	"net/url"
	"path/filepath"
	"slices"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// The projects that were worked in last. On a Mac they stand where a person looks for what a program had open: under File, Open
// Recent, and in the menu of Forge's icon in the Dock, also while Forge is not open. A press on one opens its folder, as when it
// is let go of on the icon (openFolders).

// project is one of the app's, as GET /api/projects has it.
type project struct {
	Name   string  `json:"name"`
	Root   string  `json:"root"`
	Exists bool    `json:"exists"`
	Last   float64 `json:"last"`   // when a run was last at work in it
	Opened float64 `json:"opened"` // when the person opened its folder
}

// mostRecent is how many are listed: as many as a Mac lists of anything.
const mostRecent = 10

// recentOf is what of all is listed, the one of now first.
func recentOf(all []project) []project {
	there := slices.DeleteFunc(slices.Clone(all), func(p project) bool { return !p.Exists || p.Root == "" })
	slices.SortStableFunc(there, func(a, b project) int { return cmp.Compare(max(b.Last, b.Opened), max(a.Last, a.Opened)) })
	return there[:min(len(there), mostRecent)]
}

// titlesOf names them for a menu. Two folders of one name have the folder that each is in beside it.
func titlesOf(projects []project) []string {
	named := map[string]int{}
	for _, p := range projects {
		named[p.Name]++
	}
	titles := make([]string, len(projects))
	for i, p := range projects {
		titles[i] = p.Name
		if named[p.Name] > 1 {
			titles[i] += " (" + filepath.Base(filepath.Dir(p.Root)) + ")"
		}
	}
	return titles
}

func rootsOf(projects []project) []string {
	roots := make([]string, len(projects))
	for i, p := range projects {
		roots[i] = p.Root
	}
	return roots
}

// projectsOf asks the app at link for its projects. It cannot say them in its first moments, before it can read forge's data.
func projectsOf(link *url.URL) (all []project, ok bool) {
	req, err := http.NewRequest(http.MethodGet, origin(link)+"/api/projects", nil)
	if err != nil {
		return nil, false
	}
	req.Header.Set("X-Forge-Dash-Token", link.Query().Get("token"))
	res, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	if err != nil {
		return nil, false
	}
	defer res.Body.Close()
	var said struct {
		Projects []project `json:"projects"`
	}
	if res.StatusCode != http.StatusOK || json.NewDecoder(res.Body).Decode(&said) != nil {
		return nil, false
	}
	return said.Projects, true
}

// recent is where they stand.
type recent struct {
	wanted chan struct{}           // asks for them (wantRecent)
	roots  []string                // their folders, the one of now first; nil until they were looked up, and under desktop.mu
	menu   *application.MenuItem   // Open Recent, grey while there is none
	items  []*application.MenuItem // its items, from the start, and hidden until each has a project
}

// followRecent looks them up each time that wantRecent asks for it.
func (d *desktop) followRecent() {
	for range d.recent.wanted {
		for range 10 {
			link := d.current()
			if link == nil {
				break // its page asks once it is there
			}
			if all, ok := projectsOf(link); ok {
				d.setRecent(recentOf(all))
				break
			}
			time.Sleep(time.Second)
		}
	}
}

// wantRecent is for the moments in which they may be others than before. However often it is called while they are being looked
// up, they are looked up once more.
func (d *desktop) wantRecent() {
	select {
	case d.recent.wanted <- struct{}{}:
	default:
	}
}

// addRecent adds the menu of them to into.
func (d *desktop) addRecent(into *application.Menu, title string) {
	menu := into.AddSubmenu(title)
	d.recent.menu = into.FindByLabel(title).SetEnabled(false)
	for i := range mostRecent {
		d.recent.items = append(d.recent.items, menu.Add("").SetHidden(true).OnClick(func(*application.Context) { d.openRecent(i) }))
	}
}

func (d *desktop) openRecent(i int) {
	d.mu.Lock()
	root := d.recent.roots[i]
	d.mu.Unlock()
	d.takeOpen(nil, "", []string{root})
}

// setRecent puts them into the menu, and tells the system of them.
func (d *desktop) setRecent(now []project) {
	roots, titles := rootsOf(now), titlesOf(now)
	d.mu.Lock()
	same := d.recent.roots != nil && slices.Equal(d.recent.roots, roots)
	d.recent.roots = roots
	d.mu.Unlock()
	if same {
		return
	}
	d.onMain(func() {
		for i, item := range d.recent.items {
			if i < len(titles) {
				item.SetLabel(titles[i])
			}
			item.SetHidden(i >= len(titles))
		}
		d.recent.menu.SetEnabled(len(titles) > 0)
	})
	if keepsRecent {
		d.keepRecent(roots)
	}
}

// recentPause is the moment that the system gets for each thing it is told. On macOS 15 it loses what it hears in the turn of the
// main thread in which its list is emptied.
const recentPause = 50 * time.Millisecond

// keepRecent tells the system of the folders that Forge had open last, the one of now first. The Dock lists them in the menu of
// Forge's icon from the bottom up, as it does for every program: the one of now is the nearest to the icon.
func (d *desktop) keepRecent(roots []string) {
	var known []string
	d.onMain(func() { known = knownRecent() })
	empty, note := recentSteps(known, roots)
	if empty {
		d.onMain(forgetRecent)
		time.Sleep(recentPause)
	}
	for _, root := range note {
		d.onMain(func() { noteRecent(root) })
		time.Sleep(recentPause)
	}
}

// recentSteps is how a list that has had comes to have want: what is noted, one after the other, and whether the list is emptied
// before. What is noted goes to the front of it.
func recentSteps(had, want []string) (empty bool, note []string) {
	if slices.Equal(had, want) {
		return false, nil
	}
	if len(want) > 0 {
		next := append([]string{want[0]}, slices.DeleteFunc(slices.Clone(had), func(root string) bool { return root == want[0] })...)
		if slices.Equal(next[:min(len(next), mostRecent)], want) {
			return false, want[:1]
		}
	}
	note = slices.Clone(want)
	slices.Reverse(note)
	return len(had) > 0, note // one that was taken off the list in the app goes only with all
}
