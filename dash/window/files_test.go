package main

import "testing"

func TestThePageHearsWhereDroppedFilesAre(t *testing.T) {
	const answers = `window.__forgeCommand && window.__forgeCommand(`
	w := tryDesktop("darwin")
	w.key = "KEY7"
	w.files = func() []string { return []string{"/Users/ada/a plan.md", `/tmp/"x"</script>.png`} }
	w.hear("forge:files:KEY7:3", pageItself)
	if did := w.done(); did != answers+`{"kind":"files","id":"3","paths":["/Users/ada/a plan.md","/tmp/\"x\"\u003c/script\u003e.png"]});` {
		t.Errorf("asked: %s", did)
	}
	// What was dragged were no files.
	w.files = func() []string { return nil }
	w.hear("forge:files:KEY7:4", pageItself)
	if did := w.done(); did != answers+`{"kind":"files","id":"4","paths":[]});` {
		t.Errorf("no files: %s", did)
	}

	// An extension's frame lacks the key, and on a Mac it is not even heard.
	w.files = func() []string { t.Error("somebody else hears of the files"); return nil }
	w.hear("forge:files:KEY8:5", pageItself)
	w.hear("forge:files::5", pageItself)
	w.hear("forge:files:5", pageItself)
	w.hear("forge:files:KEY7:5", nil)
	if did := w.done(); did != "" {
		t.Errorf("somebody else: %s", did)
	}
	// Nor is a window heard that has no key yet.
	w.key = ""
	w.hear("forge:files::6", pageItself)
	if did := w.done(); did != "" {
		t.Errorf("without a key: %s", did)
	}
}
