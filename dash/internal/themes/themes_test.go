package themes

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func schema(t *testing.T) *Schema {
	t.Helper()
	s, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestCheckTakesAGoodTheme(t *testing.T) {
	r := schema(t).Check([]byte(`{"forge_dash_theme": 2, "name": "Nord", "about": "Cold.",
		"dark": {"desk": "#2e3440", "route": "rgb(136, 192, 208)"}, "light": {},
		"shared": {"radius-key": "8px", "label-small-case": "uppercase", "emphasis-panels": "flat",
			"mono-meta-face": "sans", "text-body-line": "1.5", "label-small-tracking": "0.05em", "text-screen-weight": "700"}}`))
	if !r.OK() {
		t.Fatalf("problems: %v", r.Problems)
	}
	if r.Name != "Nord" {
		t.Fatalf("name %q", r.Name)
	}
}

func TestCheckSaysWhatIsWrong(t *testing.T) {
	r := schema(t).Check([]byte(`{"forge_dash_theme": 9, "name": "",
		"dark": {"desk": "red; } body {", "nope": "#000"},
		"shared": {"radius-key": "400px", "emphasis-panels": "neon", "text-body-weight": "450", "made-up": "1"}}`))
	want := []string{
		`"forge_dash_theme" must be`,
		`"name" must be`,
		"dark.desk:",
		"dark.nope: there is no colour token",
		"shared.radius-key:",
		"shared.emphasis-panels:",
		"shared.text-body-weight:",
		"shared.made-up: there is no shared token",
	}
	all := strings.Join(r.Problems, "\n")
	for _, w := range want {
		if !strings.Contains(all, w) {
			t.Errorf("no problem says %q in:\n%s", w, all)
		}
	}
}

// What is open at the end of a value takes the rules after it along, and a colour of five digits is none.
func TestCheckRefusesWhatIsLeftOpen(t *testing.T) {
	s := schema(t)
	for value, good := range map[string]bool{
		`"Inter, serif`: false, `"Bob's Font", serif`: true, `O'Neill`: false, "system-ui": true,
	} {
		if got := s.sharedProblem("font-sans", value) == ""; got != good {
			t.Errorf("face %q: taken %v", value, got)
		}
	}
	for value, good := range map[string]bool{
		"0 6px 18px rgba(0, 0, 0, 0.3": false, "0 6px 18px rgba(0, 0, 0, 0.3)": true, "0 1px 0 )(": false, "none": true,
	} {
		if got := s.sharedProblem("shadow-pop", value) == ""; got != good {
			t.Errorf("shadow %q: taken %v", value, got)
		}
	}
	for value, good := range map[string]bool{"#123": true, "#1234": true, "#12345": false, "#123456": true, "#1234567": false, "rgb(1, 2)": false, "rgb(1 2 3 / 0.5)": true} {
		if got := s.matches("colour", value); got != good {
			t.Errorf("colour %q: taken %v", value, got)
		}
	}
}

func TestCheckWarnsOnLowContrast(t *testing.T) {
	r := schema(t).Check([]byte(`{"forge_dash_theme": 2, "name": "Dim", "dark": {"ink": "#222222"}, "light": {}}`))
	if !r.OK() {
		t.Fatalf("problems: %v", r.Problems)
	}
	if len(r.Warnings) == 0 || !strings.Contains(r.Warnings[0], "dark: ink on") {
		t.Fatalf("warnings: %v", r.Warnings)
	}
}

func TestListReadsTheFolder(t *testing.T) {
	dir := t.TempDir()
	write := func(name, text string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("good.forge-theme.json", `{"forge_dash_theme": 2, "name": "Good"}`)
	write("bad.json", `{"forge_dash_theme": 2}`)
	write("notes.txt", `not a theme`)
	files, err := schema(t).List(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(files) != 2 || files[0].Name != "bad.json" || len(files[0].Problems) == 0 || files[1].Text == "" {
		t.Fatalf("files: %+v", files)
	}
	missing, err := schema(t).List(filepath.Join(dir, "none"))
	if err != nil || len(missing) != 0 {
		t.Fatalf("a missing folder: %v %v", missing, err)
	}
}

func TestContrast(t *testing.T) {
	if r, ok := Contrast("#000", "#ffffff"); !ok || r < 20.9 || r > 21.1 {
		t.Fatalf("black on white: %v %v", r, ok)
	}
	if _, ok := Contrast("rgb(0,0,0)", "#fff"); ok {
		t.Fatal("only hex is measured")
	}
}
