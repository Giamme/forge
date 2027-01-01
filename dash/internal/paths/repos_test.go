package paths

import "testing"

func TestWhereARunWorks(t *testing.T) {
	two := []Repo{{Name: "web", Path: "/src/web"}, {Name: "api", Path: "/src/api"}}
	if one, several := Where("/src/web", nil), Where("/src/web", two); one != "/src/web" || several != "web + api" {
		t.Errorf("%q and %q", one, several)
	}
}
