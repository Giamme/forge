package server

import (
	"encoding/json"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"
)

func TestPlacesAreFoundByAPieceOfTheirPath(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{"README.md", "src/cart.js", "src/orders.js", "src/pages/cart.html", "src/pages/old/cart.html", "tests/cart_test.js", ".env", ".github/ci.yml", "built/cart.js"} {
		file := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(root, ".gitignore"), []byte("built/\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if out, err := exec.Command("git", "-C", root, "init", "-q").CombinedOutput(); err != nil {
		t.Skipf("git: %v %s", err, out)
	}
	f := newFixture(t, nil, func(o *Options) {})
	headers := map[string]string{TokenHeader: token}
	get := func(folder, find, more string, want int) []string {
		t.Helper()
		response := f.do(t, "GET", "/app/places?folder="+url.QueryEscape(folder)+"&find="+url.QueryEscape(find)+more, headers, "")
		if response.StatusCode != want {
			t.Fatalf("%s: %d, want %d", find, response.StatusCode, want)
		}
		var found placesFound
		_ = json.NewDecoder(response.Body).Decode(&found)
		names := []string{}
		for _, one := range found.Places {
			names = append(names, one.Path+map[bool]string{true: "/"}[one.Folder])
		}
		return names
	}
	for _, c := range []struct {
		find, more string
		want       []string
	}{
		{"", "", []string{"src/", "tests/", "README.md"}}, // the top, without what is hidden or not kept
		{"cart", "", []string{"src/cart.js", "src/pages/cart.html", "src/pages/old/cart.html", "tests/cart_test.js"}},
		{"CART test", "", []string{"tests/cart_test.js"}},
		{"src/", "", []string{"src/pages/", "src/cart.js", "src/orders.js", "src/pages/cart.html", "src/pages/old/", "src/pages/old/cart.html"}},
		{"src/pages/c", "", []string{"src/pages/cart.html"}},
		{"pa", "&folders=1", []string{"src/pages/", "src/pages/old/"}},
		{"nothing", "", []string{}},
	} {
		got := get(root, c.find, c.more, 200)
		if c.find == "src/" {
			got = got[:3] // what stands in it comes first
			c.want = c.want[:3]
		}
		if !slices.Equal(got, c.want) {
			t.Errorf("%q%s: %v, want %v", c.find, c.more, got, c.want)
		}
	}
	get("relative", "", "", 400)
	get(filepath.Join(root, "gone"), "", "", 404)
	shows := newFixture(t, nil, func(o *Options) { o.ReadOnly = true })
	if got := shows.do(t, "GET", "/app/places?folder="+url.QueryEscape(root), headers, "").StatusCode; got != 403 {
		t.Errorf("read-only: %d, want 403", got)
	}
}
