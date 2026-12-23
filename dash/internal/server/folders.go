package server

import (
	"errors"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
)

// maxFolders is the most folders one listing names: a folder with more says so (more: true).
const maxFolders = 1000

// folderEntry is one folder of a listing: repo says it holds a .git, so it is a repository's top.
type folderEntry struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Repo bool   `json:"repo"`
}

// folderListing answers GET /app/folders.
type folderListing struct {
	Path    string        `json:"path"`
	Parent  string        `json:"parent"`
	Home    string        `json:"home"`
	Repo    bool          `json:"repo"`
	Top     string        `json:"top"` // the repository the folder is in, itself or one above it; '' for none
	Folders []folderEntry `json:"folders"`
	More    bool          `json:"more"`
	Roots   []string      `json:"roots"`
}

// listFolders serves GET /app/folders?path=<absolute folder>[&hidden=1]: the folders in one folder, so
// the page can browse to a repository instead of typing its path. It names folders only, never files,
// and changes nothing, so a read-only app answers it too. No path is the user's home folder, and ~ in front
// of one stands for it, as in a shell.
func (s *Server) listFolders(w http.ResponseWriter, r *http.Request) {
	home, _ := os.UserHomeDir()
	dir := strings.TrimSpace(r.URL.Query().Get("path"))
	if dir == "" || dir == "~" {
		dir = home
	} else if rest, ok := strings.CutPrefix(filepath.ToSlash(dir), "~/"); ok && home != "" {
		dir = filepath.Join(home, rest)
	}
	if dir == "" || !filepath.IsAbs(dir) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "the folder is an absolute path"})
		return
	}
	dir = filepath.Clean(dir)
	info, err := os.Stat(dir)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found", "detail": dir + " is not there"})
		return
	case err != nil:
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "unreadable", "detail": err.Error()})
		return
	case !info.IsDir():
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "not a folder", "detail": dir + " is a file"})
		return
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "unreadable", "detail": err.Error()})
		return
	}
	hidden := r.URL.Query().Get("hidden") == "1"
	listing := folderListing{Path: dir, Home: home, Repo: isRepo(dir), Top: topOf(dir, home), Folders: []folderEntry{}, Roots: roots()}
	if parent := filepath.Dir(dir); parent != dir {
		listing.Parent = parent
	}
	for _, entry := range entries {
		name := entry.Name()
		if !hidden && strings.HasPrefix(name, ".") {
			continue
		}
		full := filepath.Join(dir, name)
		if !entry.IsDir() {
			// A link to a folder counts as one; a link to a file or to nothing does not.
			if entry.Type()&fs.ModeSymlink == 0 {
				continue
			}
			if target, err := os.Stat(full); err != nil || !target.IsDir() {
				continue
			}
		}
		if len(listing.Folders) == maxFolders {
			listing.More = true
			break
		}
		listing.Folders = append(listing.Folders, folderEntry{Name: name, Path: full, Repo: isRepo(full)})
	}
	sort.SliceStable(listing.Folders, func(i, j int) bool {
		return strings.ToLower(listing.Folders[i].Name) < strings.ToLower(listing.Folders[j].Name)
	})
	writeJSON(w, http.StatusOK, listing)
}

// isRepo says whether a folder is a git repository's top: it holds .git (a folder, or a worktree's file).
func isRepo(dir string) bool {
	_, err := os.Lstat(filepath.Join(dir, ".git"))
	return err == nil
}

// topOf is the repository a folder is in: itself, or the first one above it. A home folder that is a repository keeps
// somebody's settings: it is not what a folder below it belongs to.
func topOf(dir, home string) string {
	for at := dir; ; at = filepath.Dir(at) {
		if isRepo(at) && (at == dir || at != home) {
			return at
		}
		if filepath.Dir(at) == at {
			return ""
		}
	}
}

// roots are the tops a listing can climb to: / on Linux and macOS, the drives there are on Windows.
func roots() []string {
	if runtime.GOOS != "windows" {
		return []string{"/"}
	}
	var drives []string
	for letter := 'A'; letter <= 'Z'; letter++ {
		root := string(letter) + `:\`
		if _, err := os.Stat(root); err == nil {
			drives = append(drives, root)
		}
	}
	return drives
}
