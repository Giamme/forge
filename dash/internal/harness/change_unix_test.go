//go:build unix

package harness

import (
	"os"
	"path/filepath"
	"testing"
)

func TestTheSystemSaysWhoMayChangeAFolder(t *testing.T) {
	mine := t.TempDir()
	if !mayChange(mine) || !mayChange(filepath.Join(mine, "not", "there")) {
		t.Error("a folder of one's own, or one that is not there yet, is said to be another's")
	}
	locked := filepath.Join(mine, "locked")
	if err := os.Mkdir(locked, 0o500); err != nil {
		t.Fatal(err)
	}
	if mayChange(locked) != (os.Geteuid() == 0) { // an administrator may change this one too
		t.Error("a folder that nobody may write in is said to be the person's to change")
	}
}
