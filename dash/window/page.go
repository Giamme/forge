package main

import (
	"encoding/json"
	"strconv"
	"strings"
)

// The page and the window talk through the bridge Wails puts in every page it loads,
// window._wails.invoke(message): the page sends Wails' own messages (on Windows and macOS wails:drag, wails:resize:<edge>,
// wails:drag:doubleclick), the events below, bare names with nothing attached (AllowSimpleEventEmit), and words of its own
// (hear): the colour of its ground (ground.go), what the menu bar of a Mac shows of it (menu.go), and the four below. The
// window answers through window.__forgeWindowState and window.__forgeCommand. The page's side is dash/web/src/lib/desktop.ts.
const (
	eventReady    = "forge:window:ready" // the page found the window: its header drags it
	eventMinimise = "forge:window:minimise"
	eventMaximise = "forge:window:maximise" // maximise, or restore a maximised window
	eventClose    = "forge:window:close"    // what a press on the window's own close button does (mayClose)
	eventMenu     = "forge:window:menu"     // the right button on the title bar asks for the window's own menu (takeMouse)
	eventMove     = "forge:window:move"     // on Linux: the header is dragged
	eventResize   = "forge:window:resize:"  // on Linux: an edge is pulled, whose name follows (edges)
	eventHome     = "forge:window:home"     // a page that is not the app's asks for the app back
	eventPageOK   = "forge:window:smoke:page-ok"
	eventPageBare = "forge:window:smoke:page-bare" // the system keeps from the page what an extension's needs
	eventPageBad  = "forge:window:smoke:page-bad"
	eventFound    = "forge:window:smoke:found" // the search within the page found a word
)

// These say what becomes of the program, and that the list of projects is another one. The bridge is in the frame of an extension
// too, and an event does not say where it comes from, so they are words: hear takes them from the page alone where the system can
// tell.
const (
	wordTook  = "forge:took"  // the page takes care of Quit (askQuit)
	wordFront = "forge:front" // it asks the person something: a closed window comes back for that
	wordQuit  = "forge:quit"  // the app has ended, and its window goes with it
	wordStart = "forge:start" // the app has stopped, and the person wants it back in this window (startAgain)

	wordProjects = "forge:projects" // the person opened a folder in it, or took a project off the list (wantRecent)
)

// loadScript runs in every page the window finishes loading. A page of another site (a link that got
// past the page's own handling, which opens those in the user's browser) asks for the app back: the
// window has no address bar and no back button to leave it by. So does the window's own page (opening.html), when somebody comes
// back to it after the app's was there. A page of the app's server that is not
// the app (a refusal, which a link from an old launch can bring) gets a strip to drag the window by
// and, where the system draws no buttons of its own, a close button.
func loadScript(appOrigin string, was bool, goos string) string {
	return strings.NewReplacer("__APP__", jsString(appOrigin), "__WAS__", strconv.FormatBool(was), "__OWN__", jsString(ownAddress(goos)),
		"__OS__", jsString(goos)).Replace(`(function () {
  var invoke = function (message) { if (window._wails && window._wails.invoke) window._wails.invoke(message); };
  if (location.origin !== __APP__) {
    if (location.protocol !== "about:" && (__WAS__ || !location.href.startsWith(__OWN__))) invoke("wails:event:emit:` + eventHome + `");
    return;
  }
  // The app's page draws its own title bar; a page of the server that is not the app (no #root) gets
  // the strip.
  if (window.__forgeWindowStrip || !document.body || document.getElementById("root")) return;
  window.__forgeWindowStrip = true;
  var strip = document.createElement("div");
  strip.style.cssText = "position:fixed;top:0;left:0;right:0;height:32px;z-index:2147483647;display:flex;justify-content:flex-end";
  strip.addEventListener("mousedown", function (event) {
    if (event.button === 0 && event.target === strip) invoke(__OS__ === "linux" ? "wails:event:emit:` + eventMove + `" : "wails:drag");
  });
  if (__OS__ !== "darwin") {
    var close = document.createElement("button");
    close.type = "button";
    close.textContent = "\u00d7";
    close.title = "Close";
    close.setAttribute("aria-label", "Close");
    close.style.cssText = "width:46px;border:0;background:transparent;color:inherit;font:20px/1 system-ui,sans-serif";
    close.addEventListener("click", function () { invoke("wails:event:emit:` + eventClose + `"); });
    strip.appendChild(close);
  }
  document.body.appendChild(strip);
})();`)
}

// windowState is what the page is told of the window: a maximised window has no edges to resize it by,
// and its maximise button restores it.
type windowState struct {
	Maximised  bool   `json:"maximised"`
	Fullscreen bool   `json:"fullscreen"`
	Framed     bool   `json:"framed,omitempty"`     // the system draws an edge that resizes the window, beside it: the page needs none
	Behind     bool   `json:"behind,omitempty"`     // another window is in front
	CanStart   bool   `json:"canStart,omitempty"`   // the window can start the app again (startAgain)
	NotStarted string `json:"notStarted,omitempty"` // why it did not, the last time
	Notes      string `json:"notes,omitempty"`      // whether it may show notifications of the system (notes.go); empty where it cannot
	Folders    bool   `json:"folders,omitempty"`    // it can have the person pick a folder (folder.go), as one of before cannot
	Key        string `json:"key,omitempty"`        // what the page says with a word that no extension may say (keyed)
}

// stateScript tells the page the window's state, where its address begins as ours do. A page of another site, which the window
// leaves again (loadScript), does not get it: the key would let it speak for the app.
func stateScript(state windowState, ours string) string {
	data, _ := json.Marshal(state)
	return "location.href.startsWith(" + jsString(ours) + ") && window.__forgeWindowState && window.__forgeWindowState(" + string(data) + ");"
}

// goScript has the page, where its address begins as ours do, go to another one within it: what stands after the #.
func goScript(ours, to string) string {
	return "location.href.startsWith(" + jsString(ours) + ") && (location.hash = " + jsString(to) + ");"
}

// commandScript has the page run a command as one of its keys does. command is JSON of the window's own (menu.json).
func commandScript(command []byte) string {
	return "window.__forgeCommand && window.__forgeCommand(" + string(command) + ");"
}

// pageCheckScript asks the page, for the smoke run, whether it found the window: its header is the
// window's title bar and, where the system draws none, carries the window's buttons. And whether a popover can open, as an
// extension's pickers and tips are: a Mac keeps them from a program that says it was made for an old system (MAC_SDK in
// dash/Makefile).
func pageCheckScript(goos string) string {
	controls := ` && document.querySelector('[data-window-control="close"]')`
	if goos == "darwin" {
		controls = ""
	}
	return `(function () {
  var found = !!(window.__forgeWindowState && document.querySelector("[data-window-drag]")` + controls + `);
  var whole = typeof HTMLElement.prototype.showPopover === "function";
  window._wails.invoke("wails:event:emit:" + (!found ? "` + eventPageBad + `" : whole ? "` + eventPageOK + `" : "` + eventPageBare + `"));
})();`
}

// searchScript looks for a word in the page the way a person would, for the smoke run: by the key of the search, which only
// the app's own window has, and in its bar. The page says so once the bar names the match that it is at.
func searchScript(goos string) string {
	held := "ctrlKey"
	if goos == "darwin" {
		held = "metaKey"
	}
	return `(function () {
  var press = function (on, key, more) { on.dispatchEvent(new KeyboardEvent("keydown", Object.assign({ key: key, bubbles: true, cancelable: true }, more))); };
  press(document.body, "f", { code: "KeyF", ` + held + `: true });
  var tries = 0;
  var timer = setInterval(function () {
    var bar = document.querySelector('[data-slot="find-bar"]');
    var field = bar && bar.querySelector("input");
    if (field && !field.value) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "run");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    var found = bar && /^1 of /.test(bar.querySelector("[aria-live]").textContent);
    if (!found && ++tries < 80) return;
    clearInterval(timer);
    if (found) window._wails.invoke("wails:event:emit:` + eventFound + `");
    if (field) press(field, "Escape");
  }, 100);
})();`
}

// maximiseScript maximises the window the way a person would, for the smoke run: the page's maximise
// button, or on macOS, where the system draws the buttons, a double click on the header.
func maximiseScript(goos string) string {
	if goos == "darwin" {
		return `document.querySelector("[data-window-drag]").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, button: 0, detail: 2 }));`
	}
	return `document.querySelector('[data-window-control="maximise"]').click();`
}

// minimiseScript minimises the window with the page's button (not on macOS: the system's own).
const minimiseScript = `document.querySelector('[data-window-control="minimise"]').click();`

// jsString is s as a JavaScript string literal.
func jsString(s string) string {
	data, _ := json.Marshal(s)
	return string(data)
}
