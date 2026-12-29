package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestTheProjectsOfLateComeFirst(t *testing.T) {
	all := []project{
		{Name: "old", Root: "/code/old", Exists: true, Last: 10},
		{Name: "gone", Root: "/code/gone", Last: 99},
		{Name: "opened", Root: "/code/opened", Exists: true, Last: 5, Opened: 40},
		{Name: "at work", Root: "/code/at work", Exists: true, Last: 50, Opened: 20},
		{Name: "nowhere", Exists: true, Last: 98},
	}
	if got, want := strings.Join(rootsOf(recentOf(all)), " | "), "/code/at work | /code/opened | /code/old"; got != want {
		t.Errorf("listed %s, want %s", got, want)
	}
	if all[0].Name != "old" {
		t.Error("what the app said was put in another order")
	}
	var many []project
	for i := range 30 {
		many = append(many, project{Name: "p", Root: fmt.Sprint("/code/", i), Exists: true, Last: float64(i)})
	}
	if got := rootsOf(recentOf(many)); len(got) != mostRecent || got[0] != "/code/29" {
		t.Errorf("of thirty: %v", got)
	}
}

func TestTwoProjectsOfOneNameAreToldApart(t *testing.T) {
	got := titlesOf([]project{{Name: "shop", Root: "/code/work/shop"}, {Name: "blog", Root: "/code/blog"}, {Name: "shop", Root: "/code/old/shop"}})
	if want := []string{"shop (work)", "blog", "shop (old)"}; !slices.Equal(got, want) {
		t.Errorf("named %q, want %q", got, want)
	}
}

func TestTheAppIsAskedForItsProjects(t *testing.T) {
	status, body := http.StatusServiceUnavailable, `{"error":"forge's data is not there yet"}`
	app := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/projects" || r.Header.Get("X-Forge-Dash-Token") != "secret" || r.URL.RawQuery != "" {
			t.Errorf("asked for %s", r.URL)
		}
		w.WriteHeader(status)
		fmt.Fprint(w, body)
	}))
	defer app.Close()
	link, err := url.Parse(app.URL + "/?token=secret#/home")
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := projectsOf(link); ok {
		t.Error("an app that cannot say them yet has said them")
	}
	status, body = http.StatusOK, `{"projects":[{"id":"1","name":"shop","root":"/code/shop","exists":true,"last":null,"opened":7.5}]}`
	all, ok := projectsOf(link)
	if want := (project{Name: "shop", Root: "/code/shop", Exists: true, Opened: 7.5}); !ok || len(all) != 1 || all[0] != want {
		t.Errorf("read %+v, %v", all, ok)
	}
	app.Close()
	if _, ok := projectsOf(link); ok {
		t.Error("an app that is gone has said them")
	}
}

func TestThePageSaysThatTheProjectsAreOthers(t *testing.T) {
	w := tryDesktop("darwin")
	w.recent.wanted = make(chan struct{}, 1)
	for range 3 {
		w.hear(wordProjects, pageItself)
	}
	if len(w.recent.wanted) != 1 {
		t.Errorf("they are looked up %d times", len(w.recent.wanted))
	}
	w = tryDesktop("linux") // which lists none
	w.hear(wordProjects, nil)
}

func TestTheMenuListsTheProjectsOfLate(t *testing.T) {
	w := tryDesktop("darwin")
	w.menuBar()
	stands := func() string {
		var there []string
		for _, item := range w.recent.items {
			if !item.Hidden() {
				there = append(there, item.Label())
			}
		}
		return fmt.Sprint(there, w.recent.menu.Enabled())
	}
	shop, blog := project{Name: "shop", Root: "/code/shop"}, project{Name: "blog", Root: "/code/blog"}
	for _, step := range []struct {
		projects []project
		want     string
	}{
		{nil, "[] false"},
		{[]project{shop, blog}, "[shop blog] true"},
		{[]project{blog, shop}, "[blog shop] true"},
		{[]project{shop}, "[shop] true"},
		{[]project{}, "[] false"},
		{[]project{blog, shop}, "[blog shop] true"},
	} {
		w.setRecent(step.projects)
		if got := stands(); got != step.want {
			t.Errorf("with %v the menu has %s, want %s", step.projects, got, step.want)
		}
	}
}

func TestTheSystemsListOfThemIsLeftAsItIsWhereItCanBe(t *testing.T) {
	list := strings.Fields
	for _, c := range []struct {
		had, want string
		empty     bool
		note      string
	}{
		{"", "", false, ""},
		{"", "a b c", false, "c b a"},
		{"a b c", "a b c", false, ""},
		{"a b c", "c a b", false, "c"},
		{"a b c", "d a b c", false, "d"},
		{"a b c d e f g h i j", "k a b c d e f g h i", false, "k"}, // the oldest goes by itself
		{"a b c", "a c", true, "c a"},
		{"a b c", "c b a", true, "a b c"},
		{"a", "", true, ""},
	} {
		if empty, note := recentSteps(list(c.had), list(c.want)); empty != c.empty || strings.Join(note, " ") != c.note {
			t.Errorf("from %q to %q: empties it %v, notes %q; want %v, %q", c.had, c.want, empty, note, c.empty, c.note)
		}
	}
}

func TestAProjectOfLateOpensItsFolder(t *testing.T) {
	w := tryDesktop("darwin") // no program starts the app for it, so the folder goes on waiting
	w.menuBar()
	w.setRecent([]project{{Name: "shop", Root: "/code/shop"}, {Name: "blog", Root: "/code/blog"}})
	w.openRecent(1)
	if did := w.done(); did != "forward" {
		t.Errorf("a press on the second one: %s", did)
	}
	for range 200 {
		w.desktop.mu.Lock()
		waiting := slices.Clone(w.folders)
		w.desktop.mu.Unlock()
		if len(waiting) > 0 {
			if waiting[0] != "/code/blog" {
				t.Errorf("opens %v", waiting)
			}
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Error("opens nothing")
}
