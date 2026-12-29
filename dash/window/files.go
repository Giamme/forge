package main

import "encoding/json"

// Files dropped on the page. It is told no more of one than its name and what is in it, and a terminal wants its path, which
// every terminal writes for a file that is dropped on it: so the page asks the window where they are, right after the drop
// (droppedPaths in dash/web/src/lib/desktop.ts). On Windows WebView2 hands the files over with the question, and Wails answers.

// filesMessage begins the question, forge:files:<key>:<number>. The answer has its number.
const filesMessage = "forge:files:"

func (d *desktop) tellFiles(number string) {
	paths := d.files()
	if paths == nil {
		paths = []string{}
	}
	answer, _ := json.Marshal(struct {
		Kind  string   `json:"kind"`
		ID    string   `json:"id"`
		Paths []string `json:"paths"`
	}{"files", number, paths})
	d.tell(commandScript(answer))
}
