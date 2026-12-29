package app

import (
	"context"
	"errors"
	"net/url"
	"os"
	"path/filepath"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/opened"
	"github.com/Giamme/forge/dash/internal/server"
)

// projectFolders makes a folder one of the projects before any run was in it. forge-ui says which project a folder is in,
// and lists those that are kept.
type projectFolders struct {
	started func(context.Context) // waits for forge's data as the app starts
	why     func() string         // why there is none, where there is none: no Python, say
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
	p.started(ctx)
	var project server.OpenedProject
	if err := p.library.read(ctx, "/api/projects/of?folder="+url.QueryEscape(folder), &project); err != nil {
		switch {
		case errors.Is(err, command.ErrNoProject):
			return project, &command.Unavailable{Detail: "forge is older than the app: once it is updated, a folder opens as a project"}
		case errors.Is(err, command.ErrNoData):
			// Said in a terminal and in the note of a window that was opened with the folder: there, nothing else tells why.
			detail := "forge's data cannot be read now, so " + folder + " cannot be opened"
			if why := p.why(); why != "" {
				detail += ": " + why
			}
			return project, &command.Unavailable{Detail: detail}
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

// holdsHome says whether a folder is the user's home folder, or one above it, by whatever path either is reached: through
// a link, or in other letters where the disk takes them for the same.
func (p projectFolders) holdsHome(folder string) bool {
	it, err := os.Stat(folder)
	if err != nil || p.home == "" {
		return false
	}
	real, err := filepath.EvalSymlinks(p.home)
	return holds(it, p.home) || err == nil && holds(it, real)
}

// holds says whether a folder is the one at path, or one above it.
func holds(folder os.FileInfo, path string) bool {
	if at, err := os.Stat(path); err == nil && os.SameFile(at, folder) {
		return true
	}
	above := filepath.Dir(path)
	return above != path && holds(folder, above)
}
