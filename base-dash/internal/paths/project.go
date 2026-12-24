package paths

import "path/filepath"

// Project is a project's root as the app knows it, for a call that names it by its absolute path: the way git writes it,
// and so forge, with / on Windows too, where a shell says C:\code\shop. ok is false for any other path.
func Project(named string) (root string, ok bool) {
	if !filepath.IsAbs(named) || filepath.Clean(named) != filepath.FromSlash(named) {
		return "", false
	}
	return filepath.ToSlash(named), true
}
