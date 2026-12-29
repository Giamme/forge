package app

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/live"
	"github.com/Giamme/forge/dash/internal/opened"
	"github.com/Giamme/forge/dash/internal/server"
)

func TestAFolderIsOpenedAsTheProjectItIsIn(t *testing.T) {
	home := t.TempDir()
	root := filepath.Join(home, "code", "shop & co")
	inside := filepath.Join(root, "src")
	file := filepath.Join(root, "readme.md")
	if err := os.MkdirAll(inside, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	list := filepath.Join(home, "settings", "projects.json")
	told := 0
	answer := map[string]any{"id": "0a1b2c3d", "root": root, "name": "shop & co", "git": true}
	failure := error(nil)
	var asked string
	waited := 0
	folders := projectFolders{kept: opened.New(list), home: home, changed: func() { told++ }, started: func(context.Context) { waited++ },
		library: forgeLibrary{fetch: func(_ context.Context, path string) ([]byte, error) {
			asked = path
			if failure != nil {
				return nil, failure
			}
			return json.Marshal(answer)
		}}}
	ctx := context.Background()

	project, err := folders.Open(ctx, inside+string(filepath.Separator))
	if err != nil || project != (server.OpenedProject{ID: "0a1b2c3d", Root: root, Name: "shop & co"}) || told != 1 {
		t.Fatalf("opened %+v, %v, told %d times", project, err, told)
	}
	if waited != 1 {
		t.Errorf("waited %d times for forge's data to be there", waited)
	}
	if want := "/api/projects/of?folder=" + url.QueryEscape(inside); asked != want {
		t.Fatalf("asked %s, want %s", asked, want)
	}
	kept := func() (roots []string) {
		data, _ := os.ReadFile(list)
		var file struct {
			Folders []struct {
				Root string `json:"root"`
			} `json:"folders"`
		}
		if err := json.Unmarshal(data, &file); err != nil {
			t.Fatalf("%v in %s", err, data)
		}
		for _, folder := range file.Folders {
			roots = append(roots, folder.Root)
		}
		return roots
	}
	if got := kept(); len(got) != 1 || got[0] != root {
		t.Fatalf("kept %q", got)
	}

	var bad *command.Invalid
	for _, folder := range []string{"code", file, filepath.Join(home, "nothing"), home, filepath.Dir(home), filepath.VolumeName(home) + string(filepath.Separator)} {
		if _, err := folders.Open(ctx, folder); !errors.As(err, &bad) {
			t.Errorf("%s: %v", folder, err)
		}
	}
	if link := filepath.Join(t.TempDir(), "me"); os.Symlink(home, link) == nil { // Windows wants a right for it
		if _, err := folders.Open(ctx, link); !errors.As(err, &bad) {
			t.Errorf("a link to the home folder: %v", err)
		}
		linked := folders
		linked.home = link
		for _, folder := range []string{home, filepath.Dir(home), link} {
			if _, err := linked.Open(ctx, folder); !errors.As(err, &bad) {
				t.Errorf("%s, where the home folder is a link to %s: %v", folder, home, err)
			}
		}
	}
	answer["root"] = home // a home folder that is a repository, told by a forge that does not know better
	if _, err := folders.Open(ctx, inside); !errors.As(err, &bad) {
		t.Errorf("the home folder as the project of a folder: %v", err)
	}
	var missing *command.Unavailable
	failure = &live.StatusError{Path: asked, Code: http.StatusNotFound}
	if _, err := folders.Open(ctx, root); !errors.As(err, &missing) {
		t.Errorf("a forge that cannot say: %v", err)
	}
	failure = live.ErrDown
	for _, why := range []string{"no Python 3.9 or later was found", ""} { // the words are all that a window opened with the folder shows
		folders.why = func() string { return why }
		if _, err := folders.Open(ctx, root); !errors.As(err, &missing) || !strings.Contains(missing.Detail, root) || !strings.HasSuffix(missing.Detail, why) {
			t.Errorf("while there is no data server (%q): %v", why, err)
		}
	}
	if told != 1 {
		t.Errorf("told %d times after what failed", told)
	}

	if err := folders.Close(root); err != nil || told != 2 {
		t.Fatalf("closed: %v, told %d times", err, told)
	}
	if got := kept(); len(got) != 0 {
		t.Fatalf("kept %q", got)
	}
}
