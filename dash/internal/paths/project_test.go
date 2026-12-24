package paths

import (
	"path/filepath"
	"runtime"
	"testing"
)

func TestAProjectIsKnownByThePathGitWrites(t *testing.T) {
	dir := t.TempDir()
	if root, ok := Project(dir); !ok || root != filepath.ToSlash(dir) {
		t.Fatalf("a folder of this computer: %q %v", root, ok)
	}
	known := map[string]string{"/src/shop": "/src/shop", "/src/a\\b": "/src/a\\b"}
	if runtime.GOOS == "windows" {
		known = map[string]string{
			`C:\code\shop`: "C:/code/shop", "C:/code/shop": "C:/code/shop", `C:\code/shop`: "C:/code/shop", "D:/": "D:/",
			`\\nas\code\shop`: "//nas/code/shop", "//nas/code/shop": "//nas/code/shop",
		}
	}
	for named, want := range known {
		if root, ok := Project(named); !ok || root != want {
			t.Errorf("%s: %q %v, not %q", named, root, ok, want)
		}
	}
	for _, named := range []string{"", ".", "shop", filepath.ToSlash(dir) + "/", filepath.ToSlash(dir) + "/../x", filepath.ToSlash(dir) + "//x"} {
		if root, ok := Project(named); ok || root != "" {
			t.Errorf("%q is no project's root, and is %q", named, root)
		}
	}
}
