package launcher

import (
	"os"
	"runtime"
	"strconv"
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

// DesktopWanted says whether `open` tries the app's own window, forge-dash-window, before a browser's:
// not with --tab, nor with FORGE_DASH_BROWSER=tab or =chrome.
func DesktopWanted(tab bool) bool {
	if TabWanted(tab) {
		return false
	}
	return browserSetting() != "chrome"
}

// windowEnv tells the app's window how this launch starts the app, so that it can bring the app back when it has stopped, and
// open it by its icon (dash/window/programs.go). No token is in it: a link is made anew each time.
func (o *Options) windowEnv() []string {
	env := []string{"FORGE_DASH_PROGRAM=" + o.Self, "FORGE_DASH_VERSION=" + o.Version}
	if o.Forge != "" {
		env = append(env, "FORGE_DASH_FORGE="+o.Forge)
	}
	if o.Port != 0 {
		env = append(env, "FORGE_DASH_PORT="+strconv.Itoa(o.Port))
	}
	if o.ReadOnly {
		env = append(env, "FORGE_DASH_READONLY=1")
	}
	return env
}

// show opens link: in the app's own window (forge-dash-window, beside this program) when there is one,
// else in a window of a Chromium-family browser with no tabs and no address bar
// (browser.FindChromium), else, or with --tab, in a tab of the default browser. False when nothing opened it.
// showOpen is browser.ShowOpen; tests stand in for it.
var showOpen = browser.ShowOpen

func (o *Options) show(link string) bool {
	machine := browser.This(runtime.GOOS)
	if o.Machine != nil {
		machine = *o.Machine
	}
	if DesktopWanted(o.Tab) {
		program, err := machine.FindWindow(o.Self)
		switch {
		case err != nil:
			o.say("%v: opening a Chrome window instead", err)
		case program != "":
			if showOpen(o.StateDir, link) {
				return true // the window that is open came forward, with this link
			}
			err := machine.Desktop(program, o.StateDir, link, o.windowEnv()...)
			if err == nil {
				return true
			}
			o.say("the app's window did not open (%v): opening a Chrome window instead", err)
		}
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
				return true
			}
			o.say("could not open a window of %s (%v): opening a browser tab instead", found.Name, err)
		}
	}
	if err := machine.Tab(o.StateDir, link); err != nil {
		o.say("could not open a browser (%v): use the link", err)
		return false
	}
	return true
}
