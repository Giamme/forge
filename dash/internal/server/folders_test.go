package server

import (
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"testing"
)

func TestTheFoldersListingNamesFoldersAndRepositories(t *testing.T) {
	root := t.TempDir()
	for _, dir := range []string{"shop/.git", "shop/src/cart", "blog", ".cache", "Notes"} {
		if err := os.MkdirAll(filepath.Join(root, dir), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(root, "readme.txt"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	f := newFixture(t, nil, func(o *Options) { o.ReadOnly = true })
	headers := map[string]string{TokenHeader: token}
	get := func(query string, want int) folderListing {
		t.Helper()
		response := f.do(t, "GET", "/app/folders?"+query, headers, "")
		if response.StatusCode != want {
			t.Fatalf("%s: %d, want %d", query, response.StatusCode, want)
		}
		var listing folderListing
		_ = json.NewDecoder(response.Body).Decode(&listing)
		return listing
	}
	listing := get("path="+url.QueryEscape(root), 200)
	names := []string{}
	for _, folder := range listing.Folders {
		names = append(names, folder.Name)
		if folder.Repo != (folder.Name == "shop") {
			t.Errorf("%s: repo %v", folder.Name, folder.Repo)
		}
	}
	if len(names) != 3 || names[0] != "blog" || names[1] != "Notes" || names[2] != "shop" {
		t.Errorf("folders %v (no file, no hidden folder, sorted)", names)
	}
	if listing.Path != filepath.Clean(root) || listing.Parent != filepath.Dir(filepath.Clean(root)) || listing.Repo || len(listing.Roots) == 0 {
		t.Errorf("listing %+v", listing)
	}
	if hidden := get("hidden=1&path="+url.QueryEscape(root), 200); len(hidden.Folders) != 4 {
		t.Errorf("hidden=1 lists %d folders", len(hidden.Folders))
	}
	shop := filepath.Join(root, "shop")
	if got := get("path="+url.QueryEscape(shop), 200); !got.Repo || got.Top != shop {
		t.Errorf("shop is a repository: %+v", got)
	}
	if got := get("path="+url.QueryEscape(filepath.Join(shop, "src", "cart")), 200); got.Repo || got.Top != shop {
		t.Errorf("a folder of shop is in it: %+v", got)
	}
	if listing.Top != "" {
		t.Errorf("no repository above: %q", listing.Top)
	}
	// A home folder that is a repository is one, and nothing below it is in it. ~ is it.
	t.Setenv("HOME", root)
	t.Setenv("USERPROFILE", root)
	if err := os.Mkdir(filepath.Join(root, ".git"), 0o755); err != nil {
		t.Fatal(err)
	}
	if got := get("path=~", 200); got.Path != filepath.Clean(root) || got.Top != filepath.Clean(root) {
		t.Errorf("home: %+v", got)
	}
	if got := get("path=~/blog", 200); got.Path != filepath.Join(root, "blog") || got.Top != "" {
		t.Errorf("a folder at home: %+v", got)
	}
	get("path=relative/path", 400)
	get("path="+url.QueryEscape(filepath.Join(root, "readme.txt")), 400)
	get("path="+url.QueryEscape(filepath.Join(root, "gone")), 404)
	if response := f.do(t, "GET", "/app/folders", nil, ""); response.StatusCode != 401 {
		t.Errorf("no token: %d", response.StatusCode)
	}
}
