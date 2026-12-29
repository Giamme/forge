package main

import (
	"regexp"
	"strconv"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// ground is the colour of the page under everything (--fd-desk), as its theme has it. The window has that
// colour itself, for as long as its page loads and beside the page while it is made larger: a window of
// another colour would flash each time it opens.
type ground struct {
	Colour string `json:"colour,omitempty"` // #rrggbb; empty as long as no page has said it
	System bool   `json:"system,omitempty"` // the theme is light or dark as the system is
}

// The ground of the app's own theme, dark and light (--fd-desk in dash/web/src/theme/tokens.json).
const (
	groundDark  = "#090c0b"
	groundLight = "#ebeeeb"
)

// messageGround begins the page's word on its ground: the colour comes after it, and ":system" where the
// theme goes with the system's. An extension's frame could say it too, for the bridge is in every frame:
// a colour is all it can change by it, and whether the system's menus are light or dark, until the page says its own again.
const messageGround = "forge:ground:"

var hexColour = regexp.MustCompile(`^#[0-9a-f]{6}$`)

// readGround reads the page's word on its ground; ok is false for any other message.
func readGround(message string) (g ground, ok bool) {
	rest, ok := strings.CutPrefix(message, messageGround)
	if !ok {
		return ground{}, false
	}
	rest, system := strings.CutSuffix(rest, ":system")
	g = ground{Colour: rest, System: system}
	return g, g.valid()
}

func (g ground) valid() bool { return hexColour.MatchString(g.Colour) }

// opening is the ground to open the window with: the last one, unless the theme goes with the system's and
// the system has changed between light and dark since. known is false where the system does not say.
func (g ground) opening(systemDark, known bool) ground {
	if g.valid() && (!g.System || !known || g.dark() == systemDark) {
		return g
	}
	if known && !systemDark {
		return ground{Colour: groundLight, System: true}
	}
	return ground{Colour: groundDark, System: true}
}

// sameSide says whether the system draws its own parts of the window alike beside both. Beside no page it draws them as it has
// them itself, and nobody has said yet what they are to be.
func (g ground) sameSide(as ground) bool {
	return g.valid() == as.valid() && g.System == as.System && g.dark() == as.dark()
}

// dark says whether light words stand on it.
func (g ground) dark() bool {
	c := g.rgba()
	return 299*int(c.Red)+587*int(c.Green)+114*int(c.Blue) < 128*1000
}

// edge is the side to draw the window's edge in on Windows. Wails would have it go with the system otherwise, also each time that
// turns, and over the word of the page (turnSide).
func (g ground) edge() application.Theme {
	if g.dark() {
		return application.Dark
	}
	return application.Light
}

func (g ground) rgba() application.RGBA {
	n, _ := strconv.ParseUint(strings.TrimPrefix(g.Colour, "#"), 16, 32)
	return application.NewRGB(uint8(n>>16), uint8(n>>8), uint8(n))
}
