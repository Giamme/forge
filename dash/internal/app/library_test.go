package app

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/live"
)

func TestAProjectsFoldersComeFromForgesData(t *testing.T) {
	root := filepath.Join(t.TempDir(), "payments-api")
	linked := filepath.Join(t.TempDir(), "payments-hotfix")
	answers := map[string]any{
		"/api/projects/530a5f12": map[string]any{
			"id": "530a5f12", "root": root, "exists": true,
			"checkouts": []map[string]any{
				{"path": root, "exists": true, "root": true},
				{"path": linked, "exists": true},
				{"path": filepath.Join(t.TempDir(), "gone"), "exists": false},
				{"path": "relative", "exists": true},
			},
		},
		"/api/projects/a6be837f": map[string]any{"id": "a6be837f", "root": "/old/web", "exists": false, "checkouts": []any{}},
		"/api/worktrees": map[string]any{"rows": []map[string]any{
			{"path": "/w/a", "status": "finished"},
			{"path": "/w/b", "status": "unknown", "leftover": true},
		}},
	}
	library := forgeLibrary{fetch: func(_ context.Context, path string) ([]byte, error) {
		answer, ok := answers[path]
		if !ok {
			return nil, &live.StatusError{Path: path, Code: http.StatusNotFound}
		}
		return json.Marshal(answer)
	}}
	ctx := context.Background()
	p, err := library.Project(ctx, "530a5f12")
	if err != nil {
		t.Fatal(err)
	}
	if p.Root != root || p.RootGone || len(p.Checkouts) != 2 || p.Checkouts[0] != root || p.Checkouts[1] != linked {
		t.Errorf("project %+v", p)
	}
	gone, err := library.Project(ctx, "a6be837f")
	if err != nil || !gone.RootGone || len(gone.Checkouts) != 0 {
		t.Errorf("a project whose folder is gone: %+v, %v", gone, err)
	}
	if _, err := library.Project(ctx, "ffffffff"); !errors.Is(err, command.ErrNoProject) {
		t.Errorf("a project forge does not list: %v", err)
	}
	rows, err := library.Worktrees(ctx)
	if err != nil || len(rows) != 2 || rows[1] != (command.Worktree{Path: "/w/b", Status: "unknown", Leftover: true}) {
		t.Errorf("worktrees %+v, %v", rows, err)
	}
	down := forgeLibrary{fetch: func(context.Context, string) ([]byte, error) { return nil, live.ErrDown }}
	if _, err := down.Project(ctx, "530a5f12"); !errors.Is(err, command.ErrNoData) {
		t.Errorf("while the data server is down: %v", err)
	}
}

func TestForgeIsAskedInTheFolderOfTheProject(t *testing.T) {
	reader := fakeForge(t)
	root, linked := t.TempDir(), t.TempDir()
	script := reader.program[0]
	body := "#!/bin/sh\necho \"{\\\"args\\\": \\\"$*\\\"}\"\n"
	if err := os.WriteFile(script, []byte(body), 0o755); err != nil {
		t.Fatal(err)
	}
	library := forgeLibrary{fetch: func(_ context.Context, path string) ([]byte, error) {
		if path == "/api/projects/530a5f12" {
			return json.Marshal(map[string]any{"id": "530a5f12", "root": root, "exists": true})
		}
		if path == "/api/projects/a6be837f" { // its root is gone, a linked worktree is there
			return json.Marshal(map[string]any{"id": "a6be837f", "root": "/old/web", "exists": false,
				"checkouts": []map[string]any{{"path": linked, "exists": true}}})
		}
		return nil, &live.StatusError{Path: path, Code: http.StatusNotFound}
	}}
	config, screens := inProject(reader, library, readConfig), inProject(reader, library, readScreens)
	for _, c := range []struct {
		read          projectReader
		project, want string
	}{
		{config, "", "config show --json"},
		{config, "530a5f12", "config show --json --repo " + root},
		{config, "a6be837f", "config show --json --repo " + linked},
		{screens, "530a5f12", "screens --repo " + root + " --json"},
	} {
		got, err := c.read(context.Background(), c.project)
		if err != nil {
			t.Fatal(err)
		}
		var answer struct {
			Args string `json:"args"`
		}
		if err := json.Unmarshal(got.(json.RawMessage), &answer); err != nil || answer.Args != c.want {
			t.Errorf("project %q: forge was asked %q, want %q", c.project, answer.Args, c.want)
		}
	}
	var bad *command.Invalid
	for _, read := range []projectReader{config, screens} {
		if _, err := read(context.Background(), "ffffffff"); !errors.Is(err, command.ErrNoProject) {
			t.Errorf("an unknown project: %v", err)
		}
		if _, err := read(context.Background(), "../x"); !errors.As(err, &bad) {
			t.Errorf("a project that is not an id: %v", err)
		}
	}
	if _, err := screens(context.Background(), ""); !errors.As(err, &bad) {
		t.Errorf("the pages of no project: %v", err)
	}
}
