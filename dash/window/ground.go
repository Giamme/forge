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
// a colour is all it can change by it, until the page says its own again.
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

// dark says whether light words stand on it.
func (g ground) dark() bool {
	c := g.rgba()
	return 299*int(c.Red)+587*int(c.Green)+114*int(c.Blue) < 128*1000
}

func (g ground) rgba() application.RGBA {
	n, _ := strconv.ParseUint(strings.TrimPrefix(g.Colour, "#"), 16, 32)
	return application.NewRGB(uint8(n>>16), uint8(n>>8), uint8(n))
}
