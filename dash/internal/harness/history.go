package harness

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
)

// Record is one thing the app did to a harness: an update (from which version to which), an install,
// or forge linked into the harnesses, and how it ended.
type Record struct {
	At      int64  `json:"at"` // epoch milliseconds
	Harness string `json:"harness"`
	Action  string `json:"action"` // update, install or link
	From    string `json:"from,omitempty"`
	To      string `json:"to,omitempty"`
	Result  string `json:"result"`           // the command's end: done, failed, timeout, stopped, error
	Detail  string `json:"detail,omitempty"` // forge doctor's word after it, or why it failed
	Line    string `json:"line,omitempty"`
}

// HistoryKept is how many records the history keeps.
const HistoryKept = 200

// History is the records, newest last, in <state>/harness-history.jsonl.
type History struct {
	path    string
	mu      sync.Mutex
	records []Record
	lines   int // in the file
}

// OpenHistory reads the history at path; "" keeps it in memory only.
func OpenHistory(path string) *History {
	h := &History{path: path}
	if path == "" {
		return h
	}
	file, err := os.Open(path)
	if err != nil {
		return h
	}
	defer file.Close()
	lines := bufio.NewScanner(file)
	lines.Buffer(make([]byte, 64<<10), 1<<20)
	for lines.Scan() {
		h.lines++
		var r Record
		if json.Unmarshal(lines.Bytes(), &r) == nil && r.Harness != "" {
			h.records = append(h.records, r)
		}
	}
	if len(h.records) > HistoryKept {
		h.records = h.records[len(h.records)-HistoryKept:]
	}
	return h
}

// Add keeps a record, and writes it. The file is rewritten whole when it has grown past twice what is
// kept.
func (h *History) Add(r Record) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.records = append(h.records, r)
	h.lines++
	rewrite := h.lines > 2*HistoryKept
	if len(h.records) > HistoryKept {
		h.records = h.records[len(h.records)-HistoryKept:]
	}
	if h.path == "" {
		return
	}
	_ = os.MkdirAll(filepath.Dir(h.path), 0o700)
	if rewrite {
		tmp := h.path + ".tmp"
		file, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
		if err != nil {
			return
		}
		for _, rec := range h.records {
			line, _ := json.Marshal(rec)
			_, _ = file.Write(append(line, '\n'))
		}
		if file.Close() == nil && os.Rename(tmp, h.path) == nil {
			h.lines = len(h.records)
		}
		return
	}
	file, err := os.OpenFile(h.path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	line, _ := json.Marshal(r)
	_, _ = file.Write(append(line, '\n'))
	_ = file.Close()
}

// Recent are the newest n records, newest first.
func (h *History) Recent(n int) []Record {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := []Record{}
	for i := len(h.records) - 1; i >= 0 && len(out) < n; i-- {
		out = append(out, h.records[i])
	}
	return out
}
