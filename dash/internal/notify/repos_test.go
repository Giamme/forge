package notify

import (
	"reflect"
	"testing"
)

// inTwo is a run that works in web and in api, which started from these branches.
func inTwo(web, api string, tasks ...task) run {
	r := working("a1", tasks...)
	r.goal, r.repo, r.branch = "Sell gift cards", "/src/web", web
	r.repos = []map[string]any{
		{"name": "web", "path": "/src/web", "root": "/src/web", "branch": web, "changed": true},
		{"name": "api", "path": "/src/api/service", "root": "/src/api", "branch": api, "changed": true},
	}
	r.in = map[string]string{"cart": "web", "codes": "api"}
	return r
}

func lands(r *run, web, api string) {
	r.landed = web
	for i, branch := range []string{web, api} {
		r.repos[i]["landed"] = map[string]any{"branch": branch, "at": 1}
	}
}

func TestATaskIsToldWithTheRepositoryItWorksIn(t *testing.T) {
	f := newFixture(t)
	f.settings[SettingPrefix+TaskFailed] = true
	r := inTwo("main", "main", task{"cart", "RUNNING", "The cart"}, task{"codes", "RUNNING", "The codes"})
	f.look(r)
	f.events = nil
	r.tasks = []task{{"cart", "FAIL", "The cart"}, {"codes", "NEEDS_DECISION", "The codes"}}
	notes := f.look(r)
	var got []string
	for _, n := range notes {
		got = append(got, n.Task+": "+n.Meta)
	}
	if want := []string{"codes: api · The codes", "cart: web · The cart"}; !reflect.DeepEqual(got, want) {
		t.Errorf("%q, not %q", got, want)
	}
	projects := map[any]any{}
	for _, e := range f.sentEvents() {
		if e.Name == EventTaskStatus {
			projects[e.Data["task"]] = e.Data["project"]
		}
	}
	if want := map[any]any{"cart": "/src/web", "codes": "/src/api"}; !reflect.DeepEqual(projects, want) {
		t.Errorf("the events are of %v, not %v", projects, want)
	}
}

func TestAPartWorksWhereItsTaskDoes(t *testing.T) {
	run := summary{RepoRoot: "/src/web", Repos: []repository{{Name: "web", Path: "/src/web"}, {Name: "api", Path: "/src/api"}},
		Tasks: []taskState{{ID: "cart", Repo: "web"}, {ID: "codes", Repo: "api"}}}
	for task, want := range map[string][2]string{"codes/model": {"api", "/src/api"}, "cart": {"web", "/src/web"}, "": {"web + api", "/src/web"}} {
		if repo, project := repoOf(run, task), run.projectOf(task); repo != want[0] || project != want[1] {
			t.Errorf("%q: %s in %s, not %v", task, repo, project, want)
		}
	}
}

func TestTheEndOfARunInSeveralRepositoriesNamesThemAll(t *testing.T) {
	try := func(state, branch, repo, web, api string) map[string]any {
		return map[string]any{"integration": map[string]any{"integrations": []map[string]any{{"at": t0.Unix(), "state": state, "branch": branch, "repo": repo,
			"repos": []map[string]any{{"name": "web", "branch": web}, {"name": "api", "branch": api}}}}}}
	}
	for name, c := range map[string]struct {
		web, api string // the branch of each
		exit     int
		end      func(*run)
		more     map[string]any
		want     string
	}{
		"in both":                  {"main", "main", 0, func(r *run) { lands(r, "main", "main") }, nil, "green | Taken into main: Sell gift cards · web + api · 2 tasks"},
		"in two branches":          {"main", "develop", 0, func(r *run) { lands(r, "main", "develop") }, nil, "green | Taken into your branches: Sell gift cards · web + api · 2 tasks"},
		"the same lines in one":    {"main", "main", 6, nil, try("conflict", "main", "api", "main", "main"), "red | Not taken into main: Sell gift cards · web + api · main of api and this run changed the same lines"},
		"the same lines, two ways": {"main", "develop", 6, nil, try("conflict", "develop", "api", "main", "develop"), "red | Not taken into your branches: Sell gift cards · web + api · develop of api and this run changed the same lines"},
		"checks of one":            {"main", "main", 5, nil, try("checks", "main", "web", "main", "main"), "red | Not taken into main: Sell gift cards · web + api · the checks of web fail on both together"},
		"git says no in one":       {"main", "main", 6, nil, try("refused", "main", "api", "main", "main"), "red | Not taken into main: Sell gift cards · web + api · git could not merge it in api"},
		"not even tried":           {"main", "develop", 3, nil, nil, "red | Not taken into your branches: Sell gift cards · web + api · Commit or stash your changes first"},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFixture(t)
			r := inTwo(c.web, c.api, task{"cart", "RUNNING", ""}, task{"codes", "RUNNING", ""})
			f.look(r)
			r.tasks = []task{{"cart", "MERGED", ""}, {"codes", "MERGED", ""}}
			if notes := f.look(r); len(notes) != 1 || notes[0].Meta != "web + api · 2 tasks" {
				t.Fatalf("%+v", notes)
			}
			f.forge.more = c.more
			notes := f.after(r, "integrate", c.exit, "forge: commit or stash your changes first", c.end)
			if len(notes) != 1 || notes[0].Lamp+" | "+notes[0].Title+" · "+notes[0].Meta != c.want {
				t.Fatalf("%+v, not %q", notes, c.want)
			}
		})
	}
}
