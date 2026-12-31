package paths

import "strings"

// Repo is one of the repositories of a run that works in several, as forge tells of it.
type Repo struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

// Where says where a run works: the folder of its repository, or the names of several, as the lists have them: web + api.
func Where(repo string, repos []Repo) string {
	if len(repos) == 0 {
		return repo
	}
	names := make([]string, len(repos))
	for i, one := range repos {
		names[i] = one.Name
	}
	return strings.Join(names, " + ")
}
