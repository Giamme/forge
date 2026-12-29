package paths

import "golang.org/x/sys/windows"

// downloadsKnownFolder is Windows' Downloads folder, wherever the user moved it.
func downloadsKnownFolder() (string, error) {
	return windows.KnownFolderPath(windows.FOLDERID_Downloads, 0)
}
