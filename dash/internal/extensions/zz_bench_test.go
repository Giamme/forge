package extensions

import (
	"context"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

// before is a look as it was: each file followed from the root on.
func before(root string, names []string) (n int) {
	for _, name := range names {
		if DotPart(name) || !localPath(name) {
			continue
		}
		real, err := shown(root, filepath.FromSlash(name))
		if err != nil {
			continue
		}
		info, err := os.Stat(real)
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		n++
	}
	return n
}

func TestZZLook(t *testing.T) {
	dir := t.TempDir()
	root, _ := filepath.EvalSymlinks(dir)
	for i := range 100 {
		sub := filepath.Join(root, "packages", fmt.Sprintf("part-%d", i%10), "assets", fmt.Sprintf("set-%d", i))
		if err := os.MkdirAll(sub, 0o755); err != nil {
			t.Fatal(err)
		}
		for j := range 20 {
			if err := os.WriteFile(filepath.Join(sub, fmt.Sprintf("icon-%d.svg", j)), []byte("<svg/>"), 0o644); err != nil {
				t.Fatal(err)
			}
		}
	}
	for _, args := range [][]string{{"init", "-q"}, {"add", "-A"}} {
		c := exec.Command("git", args...)
		c.Dir = root
		if out, err := c.CombinedOutput(); err != nil {
			t.Fatal(string(out))
		}
	}
	fmt.Println("ZZ root", root)
	for range 5 {
		began := time.Now()
		names, late := kindNames(context.Background(), root, []string{"svg"})
		git := time.Since(began)
		began = time.Now()
		n := before(root, names)
		was := time.Since(began)
		began = time.Now()
		found := entriesOf(root, names, func(string) bool { return true })
		is := time.Since(began)
		began = time.Now()
		l := folderList{root: root, deep: true, read: os.ReadDir}
		err := l.look(root, "")
		fmt.Printf("ZZ git %v (%d names, late %v), entries before %v (%d), after %v (%d), folder list after %v (%d, %v)\n", git, len(names), late, was, n, is, len(found.entries), time.Since(began), len(l.entries), err)
	}
	var _ fs.FileInfo
}
