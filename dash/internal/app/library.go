package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"path/filepath"
	"regexp"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/forgefind"
	"github.com/Giamme/forge/dash/internal/live"
)

// forgeLibrary finds what the library commands act on in forge's own data, as forge-ui's write routes
// do: a project's folders (control.py _triage_repo, projects.checkouts) and the Worktrees screen's
// rows. The page never sends a folder these commands write in.
type forgeLibrary struct {
	fetch func(context.Context, string) ([]byte, error)
}

func (l forgeLibrary) read(ctx context.Context, path string, into any) error {
	body, err := l.fetch(ctx, path)
	if errors.Is(err, live.ErrDown) {
		return command.ErrNoData
	}
	var status *live.StatusError
	if errors.As(err, &status) && status.Code == http.StatusNotFound {
		return command.ErrNoProject
	}
	if err != nil {
		return fmt.Errorf("cannot read forge's data: %w", err)
	}
	if err := json.Unmarshal(body, into); err != nil {
		return fmt.Errorf("cannot read forge's data: %w", err)
	}
	return nil
}

// Project is a project as forge-ui's /api/projects/{id} tells it: its root first, then the other
// checkouts its runs started in, each with whether it is on disk.
func (l forgeLibrary) Project(ctx context.Context, id string) (command.Project, error) {
	var answer struct {
		ID        string `json:"id"`
		Root      string `json:"root"`
		Exists    bool   `json:"exists"`
		Checkouts []struct {
			Path   string `json:"path"`
			Exists bool   `json:"exists"`
		} `json:"checkouts"`
	}
	if err := l.read(ctx, "/api/projects/"+id, &answer); err != nil {
		return command.Project{}, err
	}
	if answer.ID != id {
		return command.Project{}, command.ErrNoProject
	}
	p := command.Project{ID: id, RootGone: !answer.Exists}
	if filepath.IsAbs(answer.Root) {
		p.Root = answer.Root
	} else {
		p.RootGone = true
	}
	for _, c := range answer.Checkouts {
		if c.Exists && filepath.IsAbs(c.Path) {
			p.Checkouts = append(p.Checkouts, c.Path)
		}
	}
	return p, nil
}

// configReader answers GET /app/config: `forge config show --json`, with --repo for a project's
// repository, so that the page shows every key as forge itself reads it.
func configReader(found forgefind.Result, library forgeLibrary) func(context.Context, string) (any, error) {
	reader, ok := newForgeReader(found)
	if !ok {
		return func(context.Context, string) (any, error) {
			return nil, &command.Unavailable{Detail: "forge was not found"}
		}
	}
	return configFrom(reader, library)
}

func configFrom(reader forgeReader, library forgeLibrary) func(context.Context, string) (any, error) {
	return func(ctx context.Context, project string) (any, error) {
		args := []string{"config", "show", "--json"}
		if project != "" {
			if !projectID.MatchString(project) {
				return nil, &command.Invalid{Detail: "project is not a project's id"}
			}
			p, err := library.Project(ctx, project)
			if err != nil {
				return nil, err
			}
			if p.Root == "" || p.RootGone {
				if len(p.Checkouts) == 0 {
					return nil, &command.Invalid{Detail: "no folder of this project is on this machine any more"}
				}
				p.Root = p.Checkouts[0]
			}
			args = append(args, "--repo", p.Root)
		}
		return reader.readJSON(ctx, args...)
	}
}

var projectID = regexp.MustCompile(`^[0-9a-f]{8}$`)

// Worktrees are the rows of forge-ui's Worktrees screen.
func (l forgeLibrary) Worktrees(ctx context.Context) ([]command.Worktree, error) {
	var answer struct {
		Rows []struct {
			Path     string `json:"path"`
			Status   string `json:"status"`
			Leftover bool   `json:"leftover"`
		} `json:"rows"`
	}
	if err := l.read(ctx, "/api/worktrees", &answer); err != nil {
		if errors.Is(err, command.ErrNoProject) {
			return nil, errors.New("forge's data server lists no worktrees")
		}
		return nil, err
	}
	rows := make([]command.Worktree, 0, len(answer.Rows))
	for _, row := range answer.Rows {
		rows = append(rows, command.Worktree{Path: row.Path, Status: row.Status, Leftover: row.Leftover})
	}
	return rows, nil
}
