package launcher

import (
	"os"
	"runtime"
	"strings"

	"github.com/Giamme/forge/dash/internal/browser"
)

// BrowserWanted says whether `open` should open a browser: not with --no-browser, not with
// FORGE_DASH_BROWSER=off (as FORGE_UI_BROWSER=off works for forge-ui), and not where no browser can
// show (a Linux session with no display, such as SSH).
func BrowserWanted(noBrowser bool) bool {
	if noBrowser {
		return false
	}
	switch browserSetting() {
	case "off", "0", "false", "no":
		return false
	}
	switch runtime.GOOS {
	case "darwin", "windows":
		return true
	}
	return os.Getenv("DISPLAY") != "" || os.Getenv("WAYLAND_DISPLAY") != "" || os.Getenv("BROWSER") != ""
}

// TabWanted says whether `open` opens the app in a tab of the default browser rather than in a window
// of its own: --tab, or FORGE_DASH_BROWSER=tab.
func TabWanted(tab bool) bool {
	return tab || browserSetting() == "tab"
}

func browserSetting() string {
	return strings.ToLower(strings.TrimSpace(os.Getenv("FORGE_DASH_BROWSER")))
}

// show opens link: in a window of its own, with no tabs and no address bar, when a Chromium-family
// browser is found (browser.FindChromium), else, or with --tab, in a tab of the default browser.
func (o *Options) show(link string) {
	machine := browser.This(runtime.GOOS)
	if o.Machine != nil {
		machine = *o.Machine
	}
	if !o.Tab {
		found, err := machine.FindChromium()
		switch {
		case err != nil:
			o.say("%v: opening a browser tab instead", err)
		case found == nil:
			o.say("opening a browser tab: with Chrome, Edge, Brave or Chromium installed, the app opens in a window of its own (--tab keeps the tab)")
		default:
			err := machine.Window(found, o.StateDir, link)
			if err == nil {
				return
			}
			o.say("could not open a window of %s (%v): opening a browser tab instead", found.Name, err)
		}
	}
	if err := machine.Tab(o.StateDir, link); err != nil {
		o.say("could not open a browser (%v): use the link above", err)
	}
}
