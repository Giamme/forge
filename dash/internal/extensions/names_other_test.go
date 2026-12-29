//go:build !windows

package extensions

import (
	"os"
	"path/filepath"
	"testing"
)

// otherName gives a dot file or folder a second name beside it, a link, and answers it.
func otherName(t *testing.T, at string) string {
	t.Helper()
	name := "other-" + filepath.Base(at)[1:]
	if err := os.Symlink(filepath.Base(at), filepath.Join(filepath.Dir(at), name)); err != nil {
		t.Fatal(err)
	}
	return name
}
