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
func configReader(found forgefind.Result, library forgeLibrary) projectReader {
	return projectReaderOf(found, library, readConfig)
}

func readConfig(ctx context.Context, reader forgeReader, repo string) (any, error) {
	args := []string{"config", "show", "--json"}
	if repo != "" {
		args = append(args, "--repo", repo)
	}
	return reader.readJSON(ctx, args...)
}

// screensReader answers GET /app/screens: `forge screens --json` of a project's repository, which says how the project's
// reviews see its pages, and what is in the way.
func screensReader(found forgefind.Result, library forgeLibrary) projectReader {
	return projectReaderOf(found, library, readScreens)
}

func readScreens(ctx context.Context, reader forgeReader, repo string) (any, error) {
	if repo == "" {
		return nil, &command.Invalid{Detail: "project is required"}
	}
	return reader.readJSON(ctx, "screens", "--repo", repo, "--json")
}

// projectReader answers what a page asks of forge about a project, by its id; "" is for forge as a whole.
type projectReader = func(context.Context, string) (any, error)

func projectReaderOf(found forgefind.Result, library forgeLibrary, read func(context.Context, forgeReader, string) (any, error)) projectReader {
	reader, ok := newForgeReader(found)
	if !ok {
		return func(context.Context, string) (any, error) {
			return nil, &command.Unavailable{Detail: "forge was not found"}
		}
	}
	return inProject(reader, library, read)
}

// inProject has read ask forge in the repository of the project that the page names.
func inProject(reader forgeReader, library forgeLibrary, read func(context.Context, forgeReader, string) (any, error)) projectReader {
	return func(ctx context.Context, project string) (any, error) {
		repo, err := library.repo(ctx, project)
		if err != nil {
			return nil, err
		}
		return read(ctx, reader, repo)
	}
}

// repo is the folder of a project that is on disk: its root, else the first of its checkouts. "" for no project.
func (l forgeLibrary) repo(ctx context.Context, project string) (string, error) {
	if project == "" {
		return "", nil
	}
	if !projectID.MatchString(project) {
		return "", &command.Invalid{Detail: "project is not a project's id"}
	}
	p, err := l.Project(ctx, project)
	switch {
	case err != nil:
		return "", err
	case p.Root != "" && !p.RootGone:
		return p.Root, nil
	case len(p.Checkouts) > 0:
		return p.Checkouts[0], nil
	}
	return "", &command.Invalid{Detail: "no folder of this project is on this machine any more"}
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
