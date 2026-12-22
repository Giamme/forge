package command

import (
	"bufio"
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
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
	if err := os.MkdirAll(filepath.Dir(l.path), 0o700); err != nil {
		return
	}
	file, err := os.OpenFile(l.path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	_, _ = file.Write(append(line, '\n'))
	info, statErr := file.Stat()
	file.Close()
	if statErr == nil && info.Size() > logMax {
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

// rewrite keeps the newest logKeep entries of the file, through a temporary file and a rename.
func (l *Log) rewrite() {
	entries := readEntries(l.path)
	if len(entries) > logKeep {
		entries = entries[len(entries)-logKeep:]
	}
	var out bytes.Buffer
	for _, e := range entries {
		line, err := json.Marshal(e)
		if err == nil {
			out.Write(append(line, '\n'))
		}
	}
	temp := l.path + ".tmp"
	if err := os.WriteFile(temp, out.Bytes(), 0o600); err != nil {
		return
	}
	if err := os.Rename(temp, l.path); err != nil {
		os.Remove(temp)
	}
}

// readEntries reads the log's entries, oldest first, skipping lines that are not entries.
func readEntries(path string) []Entry {
	if path == "" {
		return nil
	}
	file, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer file.Close()
	var entries []Entry
	scanner := bufio.NewScanner(file)
	scanner.Buffer(make([]byte, 64<<10), 1<<20)
	for scanner.Scan() {
		var e Entry
		if json.Unmarshal(scanner.Bytes(), &e) == nil && e.ID != "" {
			entries = append(entries, e)
		}
	}
	return entries
}
