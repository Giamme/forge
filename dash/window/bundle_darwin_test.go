package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestABundleIsComparedOnlyAfterAnUpdate(t *testing.T) {
	dir := t.TempDir()
	put := func(name string) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(name), 0o755); err != nil {
			t.Fatal(err)
		}
		return path
	}
	window, app := put("forge-dash-window"), put("forge-dash")
	run := put("Forge")
	if changedSince(run, window, app) {
		t.Error("nothing came after the bundle, and it is compared")
	}

	// What comes out of an archive is as old as it says there.
	lastHour := time.Now().Add(-time.Hour)
	for _, path := range []string{run, app} {
		if err := os.Chtimes(path, lastHour, lastHour.Add(-time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	if !changedSince(run, app) {
		t.Error("an update that says an old day of itself is not seen")
	}
	if !changedSince(run, filepath.Join(dir, "gone")) || !changedSince(filepath.Join(dir, "gone"), run) {
		t.Error("a program that is not there is no reason to compare")
	}
}
