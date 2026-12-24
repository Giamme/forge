package extensions

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// Drafts are the extensions started in the app (New extension): each a folder under Options.Drafts,
// loaded as a dev folder from the start, so the agent building it sees its panels reload on each save.
// A draft runs, like any extension, only once the user accepts its card.

// SkillFolder is where a draft keeps the forge-extension skill: a dot folder, which the check, the
// served files and `ext add` all leave out.
const SkillFolder = ".forge-skill"

// DraftsDir is the drafts' folder beside the settings file at prefsPath.
func DraftsDir(prefsPath string) string {
	return filepath.Join(filepath.Dir(prefsPath), "extension-drafts")
}

// loadDrafts loads every draft folder that has a manifest as a dev folder. Called by Open.
func (m *Manager) loadDrafts() {
	if m.opts.Drafts == "" {
		return
	}
	entries, err := os.ReadDir(m.opts.Drafts)
	if err != nil {
		return
	}
	for _, entry := range entries {
		dir := filepath.Join(m.opts.Drafts, entry.Name())
		if entry.IsDir() && !strings.HasPrefix(entry.Name(), ".") {
			if _, err := os.Stat(filepath.Join(dir, ManifestName)); err == nil {
				m.dev = append(m.dev, dir)
			}
		}
	}
}

// ErrNoDrafts says the manager has no drafts folder.
var ErrNoDrafts = errors.New("the app has no folder for new extensions")

// NewDraft starts an extension named name in a new folder under the drafts folder (a starter, as
// `forge dash ext new` writes it, and the skill in SkillFolder), and loads it. A second draft with the
// same name gets the next free folder.
func (m *Manager) NewDraft(name, template string) (Extension, error) {
	if m.opts.Drafts == "" {
		return Extension{}, ErrNoDrafts
	}
	id := IDFor(strings.TrimSpace(name))
	if id == "" {
		return Extension{}, fmt.Errorf("%q gives no id, which is 2 to 32 letters from a to z, digits and dashes, the first a letter: name it so, and write the name you want into its manifest afterwards", name)
	}
	if err := os.MkdirAll(m.opts.Drafts, 0o755); err != nil {
		return Extension{}, err
	}
	// New writes into <parent>/<id>; a parent per try keeps the folder's name the id when it is free.
	var dir string
	for n := 1; n <= 99; n++ {
		folder := id
		if n > 1 {
			folder = fmt.Sprintf("%s-%d", id, n)
		}
		if _, err := os.Lstat(filepath.Join(m.opts.Drafts, folder)); errors.Is(err, fs.ErrNotExist) {
			dir = filepath.Join(m.opts.Drafts, folder)
			break
		}
	}
	if dir == "" {
		return Extension{}, fmt.Errorf("%s: %w", filepath.Join(m.opts.Drafts, id), ErrExists)
	}
	staging, err := os.MkdirTemp(m.opts.Drafts, ".new-")
	if err != nil {
		return Extension{}, err
	}
	defer os.RemoveAll(staging)
	written, _, err := New(staging, name, template)
	if err != nil {
		return Extension{}, err
	}
	if m.opts.Skill != nil {
		if err := copyFS(m.opts.Skill, filepath.Join(written, SkillFolder)); err != nil {
			return Extension{}, err
		}
	}
	if err := os.Rename(written, dir); err != nil {
		return Extension{}, err
	}
	return m.AddDev(dir)
}

// IsDraft says whether dir is a draft's folder.
func (m *Manager) IsDraft(dir string) bool {
	return m.opts.Drafts != "" && dir != "" && filepath.Dir(filepath.Clean(dir)) == filepath.Clean(m.opts.Drafts)
}

// copyFS writes every file of fsys under to.
func copyFS(fsys fs.FS, to string) error {
	return fs.WalkDir(fsys, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		target := filepath.Join(to, filepath.FromSlash(name))
		if d.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		data, err := fs.ReadFile(fsys, name)
		if err != nil {
			return err
		}
		return os.WriteFile(target, data, 0o644)
	})
}
