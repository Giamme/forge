package paths

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"testing"
)

func TestAReasonNamesNoCallAndNoPath(t *testing.T) {
	cases := map[string]error{
		"it is locked": &fs.PathError{Op: "open", Path: "/home/ana/.forge-write-29", Err: errors.New("it is locked.")},
		"it is held":   fmt.Errorf("kept: %w", &os.LinkError{Op: "rename", Old: "/a", New: "/b", Err: errors.New("it is held")}),
		"it broke off": errors.New("it broke off"),
	}
	for want, err := range cases {
		if got := Reason(err); got != want {
			t.Errorf("%v: %q", err, got)
		}
	}
	for _, full := range noRoom {
		if got := Reason(&fs.PathError{Op: "write", Path: "/home/ana/.forge-write-29", Err: full}); got != "the disk is full" {
			t.Errorf("%v: %q", full, got)
		}
	}
}
