package app

import (
	"context"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/opened"
	"github.com/Giamme/forge/dash/internal/server"
)

// projectFolders makes a folder one of the projects before any run was in it. forge-ui says which project a folder is in,
// and lists those that are kept.
type projectFolders struct {
	library forgeLibrary
	kept    *opened.Store
	home    string
	changed func() // every page is told that there are others now
}

func (p projectFolders) Open(ctx context.Context, folder string) (server.OpenedProject, error) {
	folder = filepath.Clean(folder)
	if info, err := os.Stat(folder); !filepath.IsAbs(folder) || err != nil || !info.IsDir() {
		return server.OpenedProject{}, &command.Invalid{Detail: folder + " is not a folder on this computer"}
	}
	if p.holdsHome(folder) {
		return server.OpenedProject{}, &command.Invalid{Detail: folder + " holds all that is yours. Pick the folder of one project: its extensions read what is in it"}
	}
	var project server.OpenedProject
	if err := p.library.read(ctx, "/api/projects/of?folder="+url.QueryEscape(folder), &project); err != nil {
		if errors.Is(err, command.ErrNoProject) {
			return project, &command.Unavailable{Detail: "forge is older than the app: once it is updated, a folder opens as a project"}
		}
		return project, err
	}
	if project.ID == "" || !filepath.IsAbs(project.Root) || p.holdsHome(project.Root) {
		return project, &command.Invalid{Detail: "forge does not say which project " + folder + " is in"}
	}
	if err := p.kept.Add(project.Root); err != nil {
		return project, err
	}
	p.changed()
	return project, nil
}

func (p projectFolders) Close(root string) error {
	if err := p.kept.Remove(root); err != nil {
		return err
	}
	p.changed()
	return nil
}

// holdsHome says whether a folder is the user's home folder, or one above it.
func (p projectFolders) holdsHome(folder string) bool {
	below, err := filepath.Rel(folder, p.home)
	return err == nil && below != ".." && !strings.HasPrefix(below, ".."+string(filepath.Separator))
}
