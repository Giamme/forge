package extensions

import (
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

// otherName answers the short name the disk gave a dot file or folder (GIT~1 for .git).
func otherName(t *testing.T, at string) string {
	t.Helper()
	long, err := windows.UTF16PtrFromString(at)
	if err != nil {
		t.Fatal(err)
	}
	short := make([]uint16, windows.MAX_LONG_PATH)
	n, err := windows.GetShortPathName(long, &short[0], uint32(len(short)))
	if err != nil {
		t.Fatal(err)
	}
	name := filepath.Base(windows.UTF16ToString(short[:n]))
	if !strings.Contains(name, "~") {
		t.Skipf("this disk gives no short names: %s", name)
	}
	return name
}
