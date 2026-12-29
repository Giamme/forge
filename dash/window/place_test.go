package main

import (
	"os"
	"path/filepath"
	"testing"
)

// The screens of the tests: a laptop's own with the bar of its system, one that hangs to its right, and one to its left.
var (
	laptop = screen{area{0, 0, 1512, 982}, area{0, 38, 1512, 944}}
	right  = screen{area{1512, -200, 2560, 1440}, area{1512, -162, 2560, 1402}}
	left   = screen{area{-1920, 0, 1920, 1080}, area{-1920, 0, 1920, 1040}}
	small  = screen{area{0, 0, 1280, 720}, area{0, 0, 1280, 672}} // full HD at 150%, as most laptops with Windows have it
)

func TestTheWindowFitsTheScreenTheFirstTime(t *testing.T) {
	first := windowSize{Width: defaultWidth, Height: defaultHeight}
	for name, c := range map[string]struct {
		on   screen
		want area
	}{
		"a large screen":              {right, area{1512 + 560, -162 + 251, 1440, 900}},
		"a laptop's":                  {laptop, area{36, 38 + 24, 1440, 896}},
		"a small one":                 {small, area{24, 24, 1232, 624}},
		"one that is smaller than it": {screen{area{0, 0, 600, 400}, area{0, 0, 600, 400}}, area{-20, -40, minWidth, minHeight}},
	} {
		if got := first.opening([]screen{c.on, left}); got != c.want {
			t.Errorf("%s: opens at %+v, want %+v", name, got, c.want)
		}
	}
}

func TestTheWindowOpensWhereItStood(t *testing.T) {
	all := []screen{laptop, right, left}
	for name, c := range map[string]struct {
		x, y, width, height int
		on                  []screen
		want                area
	}{
		"on the first screen":             {40, 60, 1000, 700, all, area{40, 60, 1000, 700}},
		"on the one to the right":         {2000, -100, 1600, 1000, all, area{2000, -100, 1600, 1000}},
		"on the one to the left":          {-1800, 20, 1200, 800, all, area{-1800, 20, 1200, 800}},
		"over all of its screen":          {1512, -162, 2560, 1402, all, area{1512, -162, 2560, 1402}},
		"half out of the screen":          {900, 60, 1000, 700, []screen{laptop}, area{900, 60, 1000, 700}},
		"with an edge that nobody sees":   {-1928, -8, 960, 700, all, area{-1928, -8, 960, 700}},
		"its screen is gone":              {2000, -100, 1300, 800, []screen{laptop}, area{106, 38 + 72, 1300, 800}},
		"gone, and it was larger":         {2000, -100, 2000, 1300, []screen{laptop}, area{24, 62, 1464, 896}},
		"its screen is a smaller one now": {1600, 0, 1300, 800, []screen{laptop, {area{1512, 0, 1920, 1080}, area{1512, 0, 1920, 1080}}}, area{106, 110, 1300, 800}},
	} {
		s := windowSize{Width: c.width, Height: c.height, Place: placeOf(all, c.x, c.y, c.width)}
		if got := s.opening(c.on); got != c.want {
			t.Errorf("%s: opens at %+v, want %+v (from %+v)", name, got, c.want, s.Place)
		}
	}
}

// Nobody can take hold of a window whose title bar is under the system's bar, or off the screen.
func TestTheWindowOpensWithinReach(t *testing.T) {
	for name, at := range map[string]place{
		"under the bar at the foot": {100, 1030, left.whole},
		"above the screen":          {100, -30, laptop.whole},
		"off to the right":          {1500, 100, laptop.whole},
		"off to the left":           {-960, 100, laptop.whole},
	} {
		s := windowSize{Width: 1000, Height: 700, Place: at}
		if got := s.opening([]screen{laptop, left}); got.X == at.X || got.Y == at.Y {
			t.Errorf("%s: opens at %+v", name, got)
		}
	}
}

func TestThePlaceIsOnTheScreenOfTheTitleBar(t *testing.T) {
	above, below := area{0, 0, 1000, 800}, area{0, 800, 1000, 800}
	screens := []screen{{above, above}, {below, below}}
	if got := placeOf(screens, 100, 700, 600); got != (place{100, 700, above}) {
		t.Errorf("a window with its page on the lower screen: %+v", got)
	}
	// Windows puts a window that is minimised there.
	if got := placeOf(screens, -32000, -32000, 600); got != (place{}) {
		t.Errorf("on no screen: %+v", got)
	}
}

func TestThePlaceIsKept(t *testing.T) {
	dir := t.TempDir()
	want := windowSize{Width: 1280, Height: 800, Place: place{-300, 40, left.whole}}
	if err := want.save(dir); err != nil {
		t.Fatal(err)
	}
	if got := loadSize(dir); got != want {
		t.Fatalf("got %+v, want %+v", got, want)
	}
	// What an older Forge wrote has none, and a hand can write anything.
	for _, data := range []string{`{"width":1200,"height":800}`, `{"width":1200,"height":800,"place":{}}`,
		`{"width":1200,"height":800,"place":{"x":999999,"y":-999999,"screen":{"x":0,"y":0,"width":1512,"height":982}}}`} {
		if err := os.WriteFile(filepath.Join(dir, sizeFile), []byte(data), 0o600); err != nil {
			t.Fatal(err)
		}
		if got := loadSize(dir).opening([]screen{laptop}); got != (area{156, 110, 1200, 800}) {
			t.Errorf("%s: opens at %+v", data, got)
		}
	}
}

// The window goes back to its own size and place after it was as large as the screen, also when Forge was closed meanwhile.
func TestAWindowAsLargeAsItsScreenKeepsItsOwnPlace(t *testing.T) {
	w := tryDesktop("darwin")
	own := place{200, 100, laptop.whole}
	w.look = func() view { return view{width: 1000, height: 700, place: own} }
	w.track()
	w.look = func() view { return view{maximised: true} }
	w.track()
	if got := w.size; !got.Maximised || got.Width != 1000 || got.Height != 700 || got.Place != own {
		t.Errorf("kept %+v", got)
	}
	// With Wayland no place is said.
	w.look = func() view { return view{width: 1100, height: 700} }
	w.track()
	if got := w.size; got.Maximised || got.Width != 1100 || got.Place != own {
		t.Errorf("kept %+v", got)
	}
}
