package harness

import (
	"bufio"
	"os"
	"path/filepath"
	"testing"
)

func TestTheHistoryKeepsWhatTheAppDidNewestFirst(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state", "harness-history.jsonl")
	h := OpenHistory(path)
	h.Add(Record{At: 1, Harness: "codex", Action: "update", From: "0.178.0", To: "0.180.0", Result: "done"})
	h.Add(Record{At: 2, Harness: "claude", Action: "install", To: "2.1.351", Result: "done"})
	h.Add(Record{At: 3, Harness: "forge", Action: "link", Result: "failed", Detail: "forge install: permission denied"})
	got := h.Recent(2)
	if len(got) != 2 || got[0].At != 3 || got[1].At != 2 {
		t.Errorf("Recent(2) = %+v", got)
	}

	again := OpenHistory(path) // as the app finds it after a restart
	if got := again.Recent(10); len(got) != 3 || got[2].From != "0.178.0" || got[0].Detail != "forge install: permission denied" {
		t.Errorf("after a restart: %+v", got)
	}
	if got := OpenHistory("").Recent(5); got == nil || len(got) != 0 {
		t.Errorf("a history in memory starts empty: %v", got)
	}
}

func TestTheHistoryFileStaysSmall(t *testing.T) {
	path := filepath.Join(t.TempDir(), "harness-history.jsonl")
	h := OpenHistory(path)
	for i := 1; i <= 2*HistoryKept+1; i++ {
		h.Add(Record{At: int64(i), Harness: "codex", Action: "update", Result: "done"})
	}
	if lines := countLines(t, path); lines != HistoryKept {
		t.Errorf("the file has %d lines, want %d after it was rewritten", lines, HistoryKept)
	}
	got := OpenHistory(path).Recent(HistoryKept + 10)
	if len(got) != HistoryKept || got[0].At != 2*HistoryKept+1 || got[len(got)-1].At != HistoryKept+2 {
		t.Errorf("kept %d records, newest %d, oldest %d", len(got), got[0].At, got[len(got)-1].At)
	}
	h.Add(Record{At: 9999, Harness: "codex", Action: "update", Result: "done"})
	if lines := countLines(t, path); lines != HistoryKept+1 {
		t.Errorf("after one more: %d lines", lines)
	}
}

func countLines(t *testing.T, path string) int {
	t.Helper()
	file, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	n := 0
	for lines := bufio.NewScanner(file); lines.Scan(); {
		n++
	}
	return n
}
