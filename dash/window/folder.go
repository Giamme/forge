package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// A folder that the person is to pick for the page. The system asks for it, with the dialog that every other program has there: it
// has their own places at its side, and on a Mac what is picked in it may be read, wherever it is. A page in a browser has a list
// of folders of its own (dash/web/src/components/folder-picker.tsx), and so has one that hears that no dialog came.

// folderMessage begins the question, forge:folder:<key>:{...}.
const folderMessage = "forge:folder:"

// folderWanted is what the page says of the folder that it wants. The answer has its number.
type folderWanted struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	About string `json:"about"` // what becomes of the folder, or of what is in it
	Use   string `json:"use"`   // what stands on the key that takes it
	From  string `json:"from"`  // where the dialog begins
}

// folderAnswer is what became of it: the folder, nothing where the person went back, or that nobody was asked.
type folderAnswer struct {
	Kind    string   `json:"kind"`
	ID      string   `json:"id"`
	Paths   []string `json:"paths,omitempty"`
	Unasked bool     `json:"unasked,omitempty"`
}

// neverThere is the time in which nobody closes a dialog. The systems tell one that did not come from one that the person closed in
// ways of their own, and Linux in none.
const neverThere = 250 * time.Millisecond

// askFolder has the person pick a folder. There is one dialog at a time, over the window: a page that began anew meanwhile, or an
// item of a Mac's menu bar, asks once more, and then the answer is for the last who asked.
func (d *desktop) askFolder(words string) {
	var w folderWanted
	if json.Unmarshal([]byte(words), &w) != nil || w.ID == "" {
		return
	}
	d.mu.Lock()
	open := d.folderFor != ""
	d.folderFor = w.ID
	d.mu.Unlock()
	if open {
		return
	}
	d.showMenu()
	w.From = begins(w.From)
	began := time.Now()
	path, err := d.pick(w)
	d.mu.Lock()
	answer := folderAnswer{Kind: "folder", ID: d.folderFor}
	d.folderFor = ""
	d.mu.Unlock()
	d.showMenu()
	if path != "" {
		answer.Paths = []string{path}
	} else if time.Since(began) < neverThere {
		answer.Unasked = true
		fmt.Fprintf(d.stderr, "forge-dash-window: the system showed no dialog for a folder: %v\n", err)
	}
	said, _ := json.Marshal(answer)
	d.tell(commandScript(said))
}

// pickFolder shows the system's dialog and is back once it is closed, with the folder or with nothing. On Windows there is an
// error too where the person closed it.
func (d *desktop) pickFolder(w folderWanted) (string, error) {
	about := w.About
	if about == "" {
		about = w.Title // a Mac shows no title over a dialog
	}
	return d.app.Dialog.OpenFileWithOptions(&application.OpenFileDialogOptions{
		CanChooseDirectories: true, CanCreateDirectories: true, ResolvesAliases: true,
		Title: w.Title, Message: about, ButtonText: w.Use, Directory: w.From, Window: d.win,
	}).PromptForSingleSelection()
}

// dropFolder closes the dialog for a folder, where one is open, as Cancel in it does.
func (d *desktop) dropFolder() {
	d.mu.Lock()
	open := d.folderFor != ""
	d.mu.Unlock()
	if open {
		d.onMain(func() { closeSheet(d.win) })
	}
}

// begins is where a dialog begins that is to begin at from: there, or in the nearest folder above it that is still there, and at
// home where from names none. On Windows no dialog comes that is to begin where there is nothing.
func begins(from string) string {
	for filepath.IsAbs(from) {
		if at, err := os.Stat(from); err == nil && at.IsDir() {
			return from
		}
		up := filepath.Dir(from)
		if up == from {
			break
		}
		from = up
	}
	home, _ := os.UserHomeDir()
	return home
}
