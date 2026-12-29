package server

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// The security review says of each check which tests hold it. A test that gets another name takes it there along: a
// check that names a test nobody has says that something is held that may not be.
func TestTheSecurityReviewNamesTestsThatExist(t *testing.T) {
	root := filepath.Join("..", "..", "..")
	review, err := os.ReadFile(filepath.Join(root, "dash", "SECURITY-REVIEW.md"))
	if err != nil {
		t.Fatal(err)
	}
	have := map[string]bool{}
	test := regexp.MustCompile(`(?m)^(?:func|\s*def) (Test\w+|test_\w+)\(`)
	for _, dir := range []string{"dash", "tests", filepath.Join("ui", "tests")} {
		err := filepath.WalkDir(filepath.Join(root, dir), func(path string, entry fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if entry.IsDir() {
				if entry.Name() == "node_modules" || entry.Name() == "dist" {
					return filepath.SkipDir
				}
				return nil
			}
			have[entry.Name()] = true
			if name := entry.Name(); strings.HasSuffix(name, "_test.go") || strings.HasPrefix(name, "test_") && strings.HasSuffix(name, ".py") {
				text, err := os.ReadFile(path)
				if err != nil {
					return err
				}
				for _, found := range test.FindAllSubmatch(text, -1) {
					have[string(found[1])] = true
				}
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	named := regexp.MustCompile("`(Test[A-Z]\\w+|test_\\w+|[\\w./-]+(?:\\.test\\.\\w+|_test\\.go|\\.mjs|/test_\\w+\\.py))`").FindAllSubmatch(review, -1)
	if len(named) < 100 {
		t.Fatalf("the review names %d tests: this test does not read it right any more", len(named))
	}
	for _, name := range named {
		path := strings.Split(string(name[1]), "/")
		if !have[path[len(path)-1]] {
			t.Errorf("the review names %s, which does not exist", name[1])
		}
	}
}
