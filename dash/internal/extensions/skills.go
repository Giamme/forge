package extensions

// The skills an extension brings for the person's agents outside the app (manifest skills): its tools say what an agent in a
// terminal can do, and its skill how to do it well. The app offers them on the consent card, and forge puts them where the
// harnesses load them (scripts/forge_extension_skills.py): forge knows those folders, and each copy there says whose it is.

import "fmt"

// Brought are the skills that an extension brings, as folders on disk.
type Brought struct {
	Extension Extension
	Folders   []string
	// Repo is the repository that keeps the extension, whose own skills folders its skills go into: its tools are there and
	// nowhere else. "" for an extension of the person's, whose skills go into theirs.
	Repo string
}

// Skills are those that the extension with key brings; project is the root whose extensions are looked at too.
func (m *Manager) Skills(key, project string) (Brought, error) {
	e, ok := m.Find(key, project)
	if !ok || e.ID == "" {
		return Brought{}, ErrNotFound
	}
	out := Brought{Extension: e, Repo: e.Project}
	if e.Manifest == nil {
		return out, nil
	}
	for _, folder := range e.Manifest.Skills {
		at, err := m.skillFolder(e, folder)
		if err != nil {
			return out, fmt.Errorf("the skill %s of %s cannot be read: %w", folder, e.Name, err)
		}
		out.Folders = append(out.Folders, at)
	}
	return out, nil
}
