package command

import (
	"encoding/json"
	"slices"
	"sync"

	"github.com/Giamme/forge/dash/internal/userfile"
)

// Entry is one command run from the app, as the command log keeps it. The log keeps the command line,
// never what the command read on its input (an answer, a message) nor its output.
type Entry struct {
	At     int64  `json:"at"` // when it started, epoch milliseconds
	ID     string `json:"id"`
	Kind   string `json:"kind"`
	Run    string `json:"run,omitempty"`
	Task   string `json:"task,omitempty"`
	Line   string `json:"line"`
	State  string `json:"state"`
	Exit   *int   `json:"exit,omitempty"`
	Millis int64  `json:"ms"`
	// Extension is the id of the extension whose action it ran (extension.act), or that asked for the
	// run control (runs.control).
	Extension string `json:"extension,omitempty"`
	// Trigger is the run event whose trigger ran it ("run.ended #12"), for an extension's action that
	// ran because of an event (manifest on), asked for or not.
	Trigger string `json:"trigger,omitempty"`
	// Tool is the extension's tool an AI called that ran it, by its name.
	Tool string `json:"tool,omitempty"`
}

const (
	recentEntries = 100     // kept in memory and sent on the "commands" topic
	logKeep       = 500     // entries kept when the file is rewritten
	logMax        = 1 << 20 // the file is rewritten past this size
)

// Log is the command log: one JSON object per line in commands.jsonl in the app's state folder,
// and its newest entries in memory. Writing it is best effort: a command is never refused because the
// log cannot be written.
type Log struct {
	path   string
	mu     sync.Mutex
	recent []Entry // oldest first
}

// OpenLog reads the newest entries of the log at path; the file is made on the first Add.
func OpenLog(path string) *Log {
	l := &Log{path: path}
	entries := readEntries(path)
	if len(entries) > recentEntries {
		entries = entries[len(entries)-recentEntries:]
	}
	l.recent = entries
	return l
}

// Add appends an entry.
func (l *Log) Add(e Entry) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.recent = append(l.recent, e)
	if len(l.recent) > recentEntries {
		l.recent = l.recent[len(l.recent)-recentEntries:]
	}
	if l.path == "" {
		return
	}
	line, err := json.Marshal(e)
	if err != nil {
		return
	}
	if size, err := userfile.AddLine(l.path, line); err == nil && size > logMax {
		l.rewrite()
	}
}

// Recent is the newest entries, newest first.
func (l *Log) Recent() []Entry {
	l.mu.Lock()
	defer l.mu.Unlock()
	out := make([]Entry, len(l.recent))
	for i, e := range l.recent {
		out[len(l.recent)-1-i] = e
	}
	return out
}

// rewrite keeps the newest entries of the file: logKeep of them, and half of what it may grow to at most.
func (l *Log) rewrite() {
	entries := readEntries(l.path)
	var lines [][]byte // newest first
	size := 0
	for _, e := range slices.Backward(entries) {
		line, err := json.Marshal(e)
		if err != nil {
			continue
		}
		if size += len(line) + 1; len(lines) == logKeep || size > logMax/2 {
			break
		}
		lines = append(lines, append(line, '\n'))
	}
	slices.Reverse(lines)
	file := userfile.File{Path: l.path, Name: "the command log"}
	_ = file.Replace(slices.Concat(lines...))
}

// readEntries reads the log's entries, oldest first, skipping lines that are not entries.
func readEntries(path string) []Entry {
	if path == "" {
		return nil
	}
	var entries []Entry
	_ = userfile.EachLine(path, func(line []byte) {
		var e Entry
		if json.Unmarshal(line, &e) == nil && e.ID != "" {
			entries = append(entries, e)
		}
	})
	return entries
}
