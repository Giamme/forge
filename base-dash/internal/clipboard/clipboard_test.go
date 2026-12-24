package clipboard

import (
	"errors"
	"strings"
	"testing"
)

func TestTheToolOfEachSystem(t *testing.T) {
	none := func(string) string { return "" }
	has := func(names ...string) func(string) (string, error) {
		return func(name string) (string, error) {
			for _, n := range names {
				if n == name {
					return "/usr/bin/" + name, nil
				}
			}
			return "", errors.New("not found")
		}
	}
	cases := []struct {
		goos    string
		env     func(string) string
		look    func(string) (string, error)
		want    string
		wantErr error
	}{
		{"darwin", none, has(), "pbcopy", nil},
		{"windows", none, has(), "powershell", nil},
		{"linux", func(k string) string { return map[string]string{"WAYLAND_DISPLAY": "wayland-0"}[k] }, has("wl-copy", "xclip"), "wl-copy", nil},
		{"linux", none, has("wl-copy", "xclip"), "xclip", nil},
		{"linux", none, has("xsel"), "xsel", nil},
		{"linux", none, has(), "", ErrNoTool},
	}
	for _, c := range cases {
		argv, err := Command(c.goos, c.env, c.look)
		if !errors.Is(err, c.wantErr) || (c.want != "" && (len(argv) == 0 || argv[0] != c.want)) {
			t.Errorf("%s: %v %v", c.goos, argv, err)
		}
	}
	if argv, _ := Command("windows", none, has()); !strings.Contains(strings.Join(argv, " "), "UTF8") {
		t.Errorf("windows reads UTF-8: %v", argv)
	}
}
