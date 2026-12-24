package main

import (
	"context"
	"slices"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// area is a part of the desktop, on which all screens stand side by side, in the points that the system counts them in: from
// the upper left corner of the first, so that a screen beside it can begin below nothing.
type area struct {
	X      int `json:"x"`
	Y      int `json:"y"`
	Width  int `json:"width"`
	Height int `json:"height"`
}

// screen is one of them: all of it, and what the system's own bars leave free.
type screen struct{ whole, free area }

// place is where the upper left corner of the window stood, and the screen that its title bar was on.
type place struct {
	X      int  `json:"x"`
	Y      int  `json:"y"`
	Screen area `json:"screen"`
}

const (
	beside  = 24  // what stays free on each side of a window that its screen has no room for
	barHigh = 40  // the title bar, by which a person takes hold of the window
	barWide = 120 // how much of it is enough for that
	above   = 12  // Windows counts an edge that nobody sees as part of a window at the top of the screen
)

// shared is how much of a and b is the same, and nothing where they do not touch.
func (a area) shared(b area) area {
	x, y := max(a.X, b.X), max(a.Y, b.Y)
	width, height := min(a.X+a.Width, b.X+b.Width)-x, min(a.Y+a.Height, b.Y+b.Height)-y
	if width <= 0 || height <= 0 {
		return area{}
	}
	return area{x, y, width, height}
}

// placeOf is the place of a window this wide with its upper left corner there. It is nothing on no screen at all, as a system
// says that puts a window away by moving it far off.
func placeOf(screens []screen, x, y, width int) place {
	var on area
	most := 0
	for _, one := range screens {
		if seen := one.whole.shared(area{x, y, width, barHigh}); seen.Width*seen.Height > most {
			most, on = seen.Width*seen.Height, one.whole
		}
	}
	if most == 0 {
		return place{}
	}
	return place{x, y, on}
}

// opening is the part of the desktop that the window opens on: where it last stood, when that screen is there as it was and
// has the title bar within reach, and otherwise the middle of the first screen. It is never larger than the screen, and the
// first time a little smaller, so that a person sees a window and not a page over everything.
func (s windowSize) opening(screens []screen) area {
	on, kept := screens[0], false
	if i := slices.IndexFunc(screens, func(one screen) bool { return one.whole == s.Place.Screen }); i >= 0 {
		on, kept = screens[i], true
	}
	free := on.free
	fits := func(side, room, least int) int {
		if side <= room && kept || side <= room-2*beside {
			return side
		}
		return max(least, room-2*beside)
	}
	at := area{s.Place.X, s.Place.Y, fits(s.Width, free.Width, minWidth), fits(s.Height, free.Height, minHeight)}
	bar := area{free.X, free.Y - above, free.Width, free.Height + above}.shared(area{at.X, at.Y, at.Width, barHigh})
	if !kept || at.Width != s.Width || at.Height != s.Height || bar.Height < barHigh || bar.Width < barWide {
		at.X, at.Y = free.X+(free.Width-at.Width)/2, free.Y+(free.Height-at.Height)/2
	}
	return at
}

// standsAt is the place of the window now, for one that has a size of its own.
func (d *desktop) standsAt(width int) place {
	x, y, ok := d.corner()
	if !ok {
		return place{}
	}
	return placeOf(d.screens(), x, y, width)
}

// placed says in o how large the window opens and where.
func (d *desktop) placed(o application.WebviewWindowOptions) application.WebviewWindowOptions {
	o.Width, o.Height, o.InitialPosition = d.size.Width, d.size.Height, application.WindowCentered
	if d.size.Maximised {
		o.StartState = application.WindowStateMaximised
	}
	screens := d.screens()
	if len(screens) == 0 {
		return o
	}
	d.opens = d.size.opening(screens)
	o.X, o.Y, o.Width, o.Height = d.opens.X, d.opens.Y, d.opens.Width, d.opens.Height
	if d.goos == "darwin" {
		// Wails makes it a point smaller there than it is told, so that it lost one each time it was opened.
		o.Width, o.Height = o.Width+1, o.Height+1
	}
	if d.goos == "windows" && d.size.Maximised {
		// Made at its own place, and then as large as the screen it is on there. Wails moves it after that, so it is told the
		// middle of that very screen, which moves nothing.
		o.Screen = d.app.Screen.ScreenNearestDipRect(application.Rect(d.opens))
		return o
	}
	// Elsewhere Wails would make it large before it is at its place, and it would not know where to go back to.
	o.InitialPosition, o.StartState = application.WindowXY, application.WindowStateNormal
	d.grows.Store(d.size.Maximised)
	return o
}

// atStart is what is done once Wails has an application, which knows the screens, and before it makes a window.
type atStart struct{ d *desktop }

func (s *atStart) ServiceStartup(context.Context, application.ServiceOptions) error {
	s.d.takeOn()
	s.d.make()
	return nil
}
