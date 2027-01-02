package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const answersPage = `window.__forgeCommand && window.__forgeCommand(`

func TestThePersonPicksAFolderForThePage(t *testing.T) {
	w := tryDesktop("darwin")
	w.key = "KEY7"
	here := t.TempDir()
	var asked folderWanted
	picks := `/home/ada/"x"`
	w.pick = func(wanted folderWanted) (string, error) {
		asked = wanted
		time.Sleep(neverThere + 50*time.Millisecond)
		return picks, nil
	}
	w.hear(`forge:folder:KEY7:{"id":"3","title":"Open a folder","about":"It becomes a project.","use":"Open","from":`+jsString(here)+`}`, pageItself)
	if did := w.done(); did != answersPage+`{"kind":"folder","id":"3","paths":["/home/ada/\"x\""]});` {
		t.Errorf("a folder: %s", did)
	}
	if want := (folderWanted{ID: "3", Title: "Open a folder", About: "It becomes a project.", Use: "Open", From: here}); asked != want {
		t.Errorf("asked for %+v, want %+v", asked, want)
	}
	// Whoever goes back is not asked in another way.
	picks = ""
	w.hear(`forge:folder:KEY7:{"id":"4"}`, pageItself)
	if did := w.done(); did != answersPage+`{"kind":"folder","id":"4"});` {
		t.Errorf("none: %s", did)
	}
	// Where no dialog came the page asks by itself.
	w.pick = func(folderWanted) (string, error) { return "", errors.New("class not registered") }
	w.hear(`forge:folder:KEY7:{"id":"5"}`, pageItself)
	if did := w.done(); did != answersPage+`{"kind":"folder","id":"5","unasked":true});` {
		t.Errorf("no dialog: %s", did)
	}
}

func TestOneDialogForAFolderAtATime(t *testing.T) {
	w := tryDesktop("windows")
	w.key = "KEY7"
	open, picks := make(chan struct{}), make(chan string)
	w.pick = func(folderWanted) (string, error) {
		open <- struct{}{}
		return <-picks, nil
	}
	go w.hear(`forge:folder:KEY7:{"id":"1"}`, nil)
	<-open
	w.hear(`forge:folder:KEY7:{"id":"2"}`, nil) // the page began anew, and asks once more
	picks <- "/src/shop"
	w.waitFor(t, answersPage+`{"kind":"folder","id":"2","paths":["/src/shop"]});`)
	go w.hear(`forge:folder:KEY7:{"id":"3"}`, nil)
	<-open
	picks <- "/src/blog"
	w.waitFor(t, answersPage+`{"kind":"folder","id":"3","paths":["/src/blog"]});`)
}

// What stands under the dialog is left alone: nobody would see what a key of the menu bar did there.
func TestTheMenuBarWaitsForTheDialog(t *testing.T) {
	w := tryDesktop("darwin")
	w.key = "KEY7"
	bar := w.menuBar()
	w.hear(pageState, pageItself)
	w.setRecent([]project{{Name: "shop", Root: "/code/shop"}})
	open, picks := make(chan struct{}), make(chan string)
	w.pick = func(folderWanted) (string, error) {
		open <- struct{}{}
		return <-picks, nil
	}
	stand := func(menu string) string {
		var on []string
		for _, title := range []string{"New Chat", "Open Folder…", "Open Recent", "Close", "Close Window"} {
			if bar.FindByLabel(menu).GetSubmenu().FindByLabel(title).Enabled() {
				on = append(on, title)
			}
		}
		return strings.Join(on, ", ")
	}
	all := "New Chat, Open Folder…, Open Recent, Close, Close Window"
	if on := stand("File"); on != all {
		t.Errorf("before it: %s", on)
	}
	go w.hear(`forge:folder:KEY7:{"id":"1"}`, pageItself)
	<-open
	if on := stand("File"); on != "" {
		t.Errorf("while it is open: %s", on)
	}
	if !bar.FindByLabel("Forge").GetSubmenu().FindByLabel("Quit Forge").Enabled() {
		t.Error("Quit waits for it")
	}
	picks <- "/code/shop"
	w.waitFor(t, answersPage+`{"kind":"folder","id":"1","paths":["/code/shop"]});`)
	if on := stand("File"); on != all {
		t.Errorf("after it: %s", on)
	}
}

func TestOnlyThePageAsksForAFolder(t *testing.T) {
	w := tryDesktop("darwin")
	w.key = "KEY7"
	w.pick = func(folderWanted) (string, error) {
		t.Error("somebody else has the person pick a folder")
		return "", nil
	}
	w.hear(`forge:folder:KEY8:{"id":"1"}`, pageItself)
	w.hear(`forge:folder::{"id":"1"}`, pageItself)
	w.hear(`forge:folder:{"id":"1"}`, pageItself)
	w.hear(`forge:folder:KEY7:{"id":"1"}`, nil) // a frame, on a Mac
	w.hear(`forge:folder:KEY7:{}`, pageItself)
	w.hear(`forge:folder:KEY7:no words`, pageItself)
	w.key = ""
	w.hear(`forge:folder::{"id":"1"}`, pageItself)
	if did := w.done(); did != "" {
		t.Errorf("an answer: %s", did)
	}
}

func TestADialogBeginsWhereThereIsAFolder(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	src := filepath.Join(home, "src")
	shop := filepath.Join(src, "shop")
	if err := os.MkdirAll(shop, 0o755); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(shop, "README.md")
	if err := os.WriteFile(file, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	for from, want := range map[string]string{
		shop:                               shop,
		file:                               shop,
		filepath.Join(src, "gone", "away"): src,
		"":                                 home,
		"src":                              home,
	} {
		if got := begins(from); got != want {
			t.Errorf("from %q it begins in %q, want %q", from, got, want)
		}
	}
}
