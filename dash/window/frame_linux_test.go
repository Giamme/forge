package main

import (
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/ebitengine/purego"
)

// GTK leaves out what it does not understand of a style sheet, and says so to nobody but the sheet itself.
func TestGTKUnderstandsTheStyleOfTheWindow(t *testing.T) {
	var (
		newSheet func() uintptr
		load     func(sheet uintptr, css string, length int64)
		read     func(sheet uintptr) string
		connect  func(object uintptr, signal string, call, data, free uintptr, flags int32) uint64
	)
	if !fromGTK(map[any]string{&newSheet: "gtk_css_provider_new", &load: "gtk_css_provider_load_from_data",
		&read: "gtk_css_provider_to_string", &connect: "g_signal_connect_data"}) {
		t.Skip("no GTK 4 on this computer")
	}
	mistakes := 0
	sheet := newSheet()
	connect(sheet, "parsing-error", purego.NewCallback(func(_, _, _, _ uintptr) uintptr { mistakes++; return 0 }), 0, 0, 0)
	if load(sheet, "window { corners: 12px; }", -1); mistakes != 1 {
		t.Fatalf("a sheet with one mistake has %d", mistakes)
	}
	mistakes = 0
	load(sheet, windowStyle(ground{Colour: groundLight}), -1)
	if got := read(sheet); mistakes != 0 || !strings.Contains(got, "rgb(235,238,235)") || !strings.Contains(got, "radius: 12px") {
		t.Errorf("%d mistakes, and what is left is\n%s", mistakes, got)
	}
}

// The page names the edge that is pulled, and the window knows it by that.
func TestTheWindowKnowsTheEdgesOfThePage(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "web", "src", "lib", "desktop.ts"))
	if err != nil {
		t.Fatal(err)
	}
	line := regexp.MustCompile(`(?m)^export type Edge = (.*)$`).FindStringSubmatch(string(data))
	if line == nil {
		t.Fatal("the page has no edges")
	}
	page := regexp.MustCompile(`[a-z]+`).FindAllString(line[1], -1)
	slices.Sort(page)
	if own := slices.Sorted(maps.Keys(edges)); !slices.Equal(own, page) {
		t.Errorf("the page has %v and the window %v", page, own)
	}
}
