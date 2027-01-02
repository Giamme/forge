package server

import (
	"context"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/extensions"
)

const (
	maxPlaces  = 40               // places that one answer names
	placesKept = 15 * time.Second // how long a project's files are not listed again, while somebody writes what they look for
)

// place is a file or a folder of a project, by its path in it.
type place struct {
	Path   string `json:"path"`
	Folder bool   `json:"folder"`
}

// placesFound answers GET /app/places. Top is the folder that was asked about.
type placesFound struct {
	Top    string  `json:"top"`
	Places []place `json:"places"`
	More   bool    `json:"more"`
}

// placeLists keeps the files of the projects that were looked in last.
type placeLists struct {
	mu   sync.Mutex
	kept map[string]placeList
}

type placeList struct {
	at     time.Time
	places []place
}

func (l *placeLists) of(ctx context.Context, top string) []place {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	for folder, list := range l.kept {
		if now.Sub(list.at) > placesKept {
			delete(l.kept, folder)
		}
	}
	if list, ok := l.kept[top]; ok {
		return list.places
	}
	places := withFolders(extensions.FilesOf(ctx, top))
	if ctx.Err() == nil {
		if l.kept == nil {
			l.kept = map[string]placeList{}
		}
		l.kept[top] = placeList{at: now, places: places}
	}
	return places
}

// withFolders are the files with the folders that they are in, without what is hidden.
func withFolders(files []string) []place {
	places, seen := []place{}, map[string]bool{}
	for _, file := range files {
		if extensions.DotPart(file) {
			continue
		}
		for dir := path.Dir(file); dir != "." && dir != "/" && !seen[dir]; dir = path.Dir(dir) {
			seen[dir] = true
			places = append(places, place{Path: dir, Folder: true})
		}
		places = append(places, place{Path: file})
	}
	return places
}

// findPlaces serves GET /app/places?folder=<absolute folder>&find=<words>[&folders=1]: the files and folders of a project
// that have those words in their path, the best first, for what a message points at. Without words it is what stands at
// its top. With folders=1 it names folders alone. The app that only shows things has nothing to write a message with, and
// does not tell the names of files.
func (s *Server) findPlaces(w http.ResponseWriter, r *http.Request) {
	if s.opts.ReadOnly {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "read-only", "detail": "the app is read-only"})
		return
	}
	query := r.URL.Query()
	top := filepath.Clean(query.Get("folder"))
	if !filepath.IsAbs(top) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "the folder is an absolute path"})
		return
	}
	if info, err := os.Stat(top); err != nil || !info.IsDir() {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found", "detail": top + " is not there"})
		return
	}
	found := placesLike(s.places.of(r.Context(), top), query.Get("find"), query.Get("folders") == "1")
	more := len(found) > maxPlaces
	if more {
		found = found[:maxPlaces]
	}
	writeJSON(w, http.StatusOK, placesFound{Top: top, Places: found, More: more})
}

// placesLike are the places with all the words in their path: first what stands in the folder that is written out
// ("src/pages/c"), then what is called like the words, then what begins like them, then the rest, short paths first.
func placesLike(places []place, find string, folders bool) []place {
	find = strings.ToLower(strings.TrimSpace(find))
	words := strings.Fields(find)
	in, start := "", find
	if at := strings.LastIndex(find, "/"); at >= 0 {
		in, start = find[:at], find[at+1:]
	}
	type ranked struct {
		place
		rank int
	}
	var out []ranked
	for _, one := range places {
		if folders && !one.Folder {
			continue
		}
		where := strings.ToLower(one.Path)
		dir, name := path.Split(where)
		dir = strings.TrimSuffix(dir, "/")
		rank := 4
		switch {
		case dir == in && strings.HasPrefix(name, start) && (in != "" || find == ""):
			rank = 0
		case find == "" || !hasAll(where, words):
			continue
		case name == start || strings.TrimSuffix(name, path.Ext(name)) == start:
			rank = 1
		case strings.HasPrefix(name, start):
			rank = 2
		case strings.Contains(name, start):
			rank = 3
		}
		out = append(out, ranked{one, rank})
	}
	slices.SortStableFunc(out, func(a, b ranked) int {
		if a.rank != b.rank {
			return a.rank - b.rank
		}
		if a.Folder != b.Folder && (a.rank == 0 || len(a.Path) == len(b.Path)) {
			if a.Folder {
				return -1
			}
			return 1
		}
		if a.rank != 0 && len(a.Path) != len(b.Path) {
			return len(a.Path) - len(b.Path)
		}
		return strings.Compare(a.Path, b.Path)
	})
	found := make([]place, len(out))
	for i, one := range out {
		found[i] = one.place
	}
	return found
}

func hasAll(text string, words []string) bool {
	for _, word := range words {
		if !strings.Contains(text, word) {
			return false
		}
	}
	return true
}
