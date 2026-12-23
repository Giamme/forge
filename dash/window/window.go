package main

import (
	_ "embed"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

//go:embed icon.png
var icon []byte

// title names the window in the system's window lists (the window shows no title of its own).
const title = "Forge"

// desktop is the window and what it remembers of itself.
type desktop struct {
	o      options
	goos   string
	link   *url.URL
	app    *application.App
	win    *application.WebviewWindow
	stderr io.Writer
	start  time.Time

	mu     sync.Mutex
	size   windowSize   // the size to open with next time, and the page's ground
	ground string       // the ground as this page said it; empty until it has
	told   *windowState // what the page was last told; nil when it knows nothing yet

	unlisten func()         // removes liveFile; nil until the page is up
	forward  func(*url.URL) // what a second open asks for: bringForward (tests stand in)

	ready     sync.Once
	loaded    sync.Once
	pageCheck chan bool // the smoke run's question to the page, answered
}

// show opens the window on the app and returns when it closes.
func show(o options, link *url.URL, stderr io.Writer) int {
	if err := canShow(); err != nil {
		fmt.Fprintf(stderr, "forge-dash-window: %v\n", err)
		return exitWindow
	}
	d := &desktop{o: o, goos: runtime.GOOS, link: link, stderr: stderr, start: time.Now(),
		size: loadSize(o.stateDir), pageCheck: make(chan bool, 1)}
	d.size.Ground = d.size.Ground.opening(systemDark())
	d.forward = d.bringForward
	d.app = application.New(application.Options{
		Name:        title,
		Description: "forge's dashboard app",
		Icon:        icon, // the Dock's icon on macOS, the window's on Linux
		// Wails serves a page of its own at wails://; this window shows the app's server instead.
		Assets:   application.AssetOptions{Handler: http.NotFoundHandler()},
		Logger:   slog.New(slog.NewTextHandler(stderr, &slog.HandlerOptions{Level: slog.LevelWarn})),
		LogLevel: slog.LevelWarn,
		// One line each, as `forge dash open` shows the last: Wails' own words for a failure that ends
		// the window come in a banner that asks for a bug report.
		ErrorHandler: func(err error) {
			var fatal *application.FatalError
			if errors.As(err, &fatal) && fatal.Unwrap() != nil {
				err = fatal.Unwrap()
			}
			fmt.Fprintf(stderr, "forge-dash-window: %v\n", err)
		},
		Mac: application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
		// The name the window goes by on Linux (WM_CLASS, Wayland's app_id); WebKitGTK keeps the page's
		// storage under it too: ~/.local/share/forge-dash.
		Linux:             application.LinuxOptions{ProgramName: "forge-dash"},
		RawMessageHandler: func(_ application.Window, message string, _ *application.OriginInfo) { d.hear(message) },
		// WebView2 would keep its data in %APPDATA%\forge-dash-window.exe; the app's state folder holds it.
		Windows: application.WindowsOptions{WebviewUserDataPath: filepath.Join(o.stateDir, "webview")},
		OnShutdown: func() {
			d.saveSize()
			d.mu.Lock()
			stop := d.unlisten
			d.mu.Unlock()
			if stop != nil {
				stop()
			}
		},
	})
	start := application.WindowStateNormal
	if d.size.Maximised {
		start = application.WindowStateMaximised
	}
	d.win = d.app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:            "forge",
		Title:           title,
		URL:             link.String(),
		Width:           d.size.Width,
		Height:          d.size.Height,
		MinWidth:        minWidth,
		MinHeight:       minHeight,
		StartState:      start,
		InitialPosition: application.WindowCentered,
		// No title bar: on Linux and Windows no frame at all, the page's header draws the buttons and
		// its edges resize the window. macOS keeps its frame with a clear title bar over the page, so the
		// system's buttons and edges stay: Wails hides the buttons of a frameless macOS window.
		Frameless: frameless(runtime.GOOS),
		// Wails could drag the window by its top 28 points itself (InvisibleTitleBarHeight). It does not ask what is there,
		// so a press on a key of the header with a hand that is not quite still took the window along: the page drags it.
		Mac: application.MacWindow{
			TitleBar: macTitleBar(),
			// What an extension says aloud by itself (a run has ended) comes with no click before it.
			WebviewPreferences: application.MacWebviewPreferences{EnableAutoplayWithoutUserAction: application.Enabled},
		},
		// What shows until the page has painted, and beside it while the window is made larger.
		BackgroundColour: d.size.Ground.rgba(),
		// The page sends the window its button presses as bare events (eventMinimise and the rest).
		AllowSimpleEventEmit: true,
		// The webview's own right-click menu (Back, Reload) has no place in an app: Windows drops it here;
		// on Linux and macOS the page keeps it to text it can cut, copy or paste.
		DefaultContextMenuDisabled: true,
		// The app asks for system notifications (when its setting is on), and for nothing else.
		Permissions: map[application.PermissionType]application.Permission{
			application.PermissionNotifications: application.PermissionAllow,
			application.PermissionMicrophone:    application.PermissionDeny,
			application.PermissionCamera:        application.PermissionDeny,
			application.PermissionGeolocation:   application.PermissionDeny,
		},
	})
	d.wire()
	paintGround(d.size.Ground)
	if err := d.app.Run(); err != nil {
		fmt.Fprintf(stderr, "forge-dash-window: %v\n", err)
		return exitWindow
	}
	return exitOK
}

// wire connects the page's events and the window's own.
func (d *desktop) wire() {
	d.app.Event.On(eventMinimise, func(*application.CustomEvent) { d.win.Minimise() })
	d.app.Event.On(eventMaximise, func(*application.CustomEvent) { d.win.ToggleMaximise() })
	d.app.Event.On(eventClose, func(*application.CustomEvent) { d.win.Close() })
	d.app.Event.On(eventHome, func(*application.CustomEvent) {
		fmt.Fprintf(d.stderr, "forge-dash-window: a page of another site was opened in the window: back to the app\n")
		d.win.SetURL(origin(d.current()) + "/")
	})
	d.app.Event.On(eventReady, func(*application.CustomEvent) { d.pageReady() })
	d.app.Event.On(eventPageOK, func(*application.CustomEvent) { d.answer(true) })
	d.app.Event.On(eventPageBad, func(*application.CustomEvent) { d.answer(false) })

	// Each page the window finishes loading: loadScript. Wails only runs a script the window is given
	// once its full runtime, which only its own pages carry, says it is ready; the window says so for
	// it on the first load (the page's bridge, window._wails.invoke, is there by then).
	d.win.OnWindowEvent(loadFinished(d.goos), func(*application.WindowEvent) {
		d.loaded.Do(func() {
			d.win.HandleMessage("wails:runtime:ready")
			nameWindow(d.win, title)
		})
		d.win.ExecJS(loadScript(origin(d.current()), d.goos))
	})

	for _, event := range []events.WindowEventType{events.Common.WindowDidResize, events.Common.WindowMaximise,
		events.Common.WindowUnMaximise, events.Common.WindowRestore, events.Common.WindowFullscreen,
		events.Common.WindowUnFullscreen, events.Common.WindowMinimise, events.Common.WindowUnMinimise} {
		d.win.OnWindowEvent(event, func(*application.WindowEvent) { d.track() })
	}
	d.win.RegisterHook(events.Common.WindowClosing, func(*application.WindowEvent) { d.saveSize() })
}

// loadFinished is the event of a page done loading on goos.
func loadFinished(goos string) events.WindowEventType {
	switch goos {
	case "darwin":
		return events.Mac.WebViewDidFinishNavigation
	case "windows":
		return events.Windows.WebViewNavigationCompleted
	}
	return events.Linux.WindowLoadFinished
}

// pageReady is the page's word that it found the window: the first time, the launcher hears that the
// window is up; each time (a page loads anew), the page hears the window's state.
func (d *desktop) pageReady() {
	d.mu.Lock()
	d.told = nil
	d.mu.Unlock()
	d.track()
	d.ready.Do(func() {
		fmt.Fprintf(d.stderr, "forge-dash-window: the app is up at %s\n", origin(d.current()))
		// From now on a second open comes here instead of opening a second window.
		if stop, err := d.listen(); err != nil {
			fmt.Fprintf(d.stderr, "forge-dash-window: a second open will open a second window: %v\n", err)
		} else {
			d.mu.Lock()
			d.unlisten = stop
			d.mu.Unlock()
		}
		if d.o.readyFile != "" {
			if err := writeJSON(d.o.readyFile, map[string]any{"pid": os.Getpid()}); err != nil {
				fmt.Fprintf(d.stderr, "forge-dash-window: %v\n", err)
			}
		}
		if d.o.smokeFile != "" {
			go d.smoke()
		}
	})
}

// track notes the window's size and state after a change: the size to open with next time (the one it
// had before it was maximised), and what the page is told.
func (d *desktop) track() {
	maximised, fullscreen, minimised := d.win.IsMaximised(), d.win.IsFullscreen(), d.win.IsMinimised()
	width, height := 0, 0
	if !maximised && !fullscreen && !minimised {
		width, height = d.win.Size()
	}
	state := windowState{Maximised: maximised, Fullscreen: fullscreen}
	d.mu.Lock()
	if !minimised && !fullscreen {
		d.size.Maximised = maximised
	}
	if width >= minWidth && height >= minHeight {
		d.size.Width, d.size.Height = width, height
	}
	tell := !minimised && (d.told == nil || *d.told != state)
	if tell {
		d.told = &state
	}
	d.mu.Unlock()
	if tell {
		d.win.ExecJS(stateScript(state))
	}
}

// hear takes the one word of the page that has something in it, the colour of its ground: as it loads, and
// each time its theme changes.
func (d *desktop) hear(message string) {
	g, ok := readGround(message)
	if !ok {
		return
	}
	d.mu.Lock()
	changed := d.size.Ground.Colour != g.Colour
	d.size.Ground, d.ground = g, g.Colour
	d.mu.Unlock()
	if changed {
		d.win.SetBackgroundColour(g.rgba())
		application.InvokeSync(func() { paintGround(g) })
	}
}

// heard is the colour the page said its ground has, or empty when it has said none.
func (d *desktop) heard() string {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.ground
}

// current is the app's link the window shows now: another open may have given it a new one.
func (d *desktop) current() *url.URL {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.link
}

func (d *desktop) saveSize() {
	d.mu.Lock()
	size := d.size
	d.mu.Unlock()
	if err := size.save(d.o.stateDir); err != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: the window's size was not kept: %v\n", err)
	}
}

// answer passes the page's answer to the smoke run's question on.
func (d *desktop) answer(found bool) {
	select {
	case d.pageCheck <- found:
	default:
	}
}

// frameless says whether the window drops the system's frame. Not on macOS: there Wails hides the
// close, minimise and zoom buttons of a frameless window, so the window keeps its frame and clears its
// title bar instead (macTitleBar), which leaves the buttons over the page.
func frameless(goos string) bool {
	return goos != "darwin"
}

// macTitleBar is a title bar with nothing in it but the three buttons. An empty compact toolbar puts them 19 points down, in
// one line with the words of the page's top row; without one they stand 14 down. The page knows how far they reach
// (--lights in dash/web/src/index.css), and the smoke run measures it (corner_darwin.go).
func macTitleBar() application.MacTitleBar {
	bar := application.MacTitleBarHiddenInset
	bar.ToolbarStyle = application.MacToolbarStyleUnifiedCompact
	return bar
}
