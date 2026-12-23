package proc

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestProgramNamesWhatAProcessRuns(t *testing.T) {
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	if got := Program(os.Getpid()); !strings.EqualFold(filepath.Base(got), filepath.Base(self)) {
		t.Fatalf("this process runs %q, and it says %q", self, got)
	}
	if got := Program(1 << 30); got != "" {
		t.Fatalf("no process, and it says %q", got)
	}
}
