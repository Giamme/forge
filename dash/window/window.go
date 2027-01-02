package main

import (
	"crypto/rand"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// title names the window in the system's window lists (the window shows no title of its own).
const title = "Forge"

// desktop is the window and what it remembers of itself.
type desktop struct {
	o       options
	goos    string
	link    *url.URL
	app     *application.App
	win     *application.WebviewWindow
	stderr  io.Writer
	start   time.Time
	starter starter // starts the app again

	mu         sync.Mutex
	size       windowSize   // the size and the place to open with next time, and the page's ground
	still      *time.Timer  // the window has stood still for a moment (trackSoon)
	ground     string       // the ground as this page said it; empty until it has
	told       *windowState // what the page was last told; nil when it knows nothing yet
	menu       menuState    // what the page last said for the menu bar; nothing until it has
	closed     bool         // the window is closed and the program goes on without it: on a Mac (mayClose)
	behind     bool         // another window is in front
	notStarted string       // why the app did not start again
	notesMay   string       // what the person lets the window notify (notes.go)
	pressed    []byte       // the command for a note that was pressed before the page was there (notes.go)
	dragged    []string     // the files that were dragged over the window last (watchDrags)
	folders    []string     // the folders that were let go of on the icon and are not open yet (openFolders)
	folderFor  string       // the question of the page that the open dialog answers (askFolder); empty while there is none
	side       ground       // the page that the system's own parts of the window were last drawn beside (takeSide)

	opens    area          // where the window opens; nothing where the desktop decides it
	grows    atomic.Bool   // it is made as large as its screen once it is there (placed)
	fills    atomic.Bool   // it is put in full screen then, on a Mac, as the one was whose place it takes (leavePlace)
	trims    atomic.Bool   // the webview has its menu looked over before it opens (trimMenu)
	framed   atomic.Bool   // the system draws an edge beside the window that resizes it (drawFrame)
	leaving  atomic.Bool   // the program ends: nothing is asked any more
	asking   atomic.Bool   // the page is asked whether it may (mayQuit)
	starting sync.Mutex    // the app is started, or started again, or has a folder to open
	since    atomic.Int64  // when the window's own page came or began anew, in milliseconds; nothing while it has not had it
	was      atomic.Bool   // the app's page has been in the window
	byCard   bool          // the card draws the page because this window asked for it (useCard)
	fell     atomic.Int32  // how often the page's process ended before that page was there (cardFails)
	took     chan struct{} // the page's word that it takes care of Quit
	items    []menuItem    // the items of the menu bar that change
	recent   recent        // the projects of late (recent.go)

	notes notifier // the system's notifications; nil where the window shows none
	key   string   // what the page alone knows, to say in whose name it speaks

	own      installed  // the file of this program (successor.go)
	moving   sync.Mutex // the new program is on its way to take the place of this one
	unlisten func()     // removes liveFile; nil where the window takes no other open
	// What the parts above do to the window, and ask of it; tests stand in for them.
	load    func(*url.URL)  // brings the app's page into the window (loadApp)
	forward func()          // bringForward
	allow   func(string)    // hands on the desktop's word that lets the window come forward (letForward)
	tell    func(string)    // runs a script in the page
	hide    func()          // closes the window alone
	end     func()          // ends the program
	look    func() view     // how the window stands on the screen
	files   func() []string // the files that were dropped on the page (dropped)
	onMain  func(func())    // runs something on the main thread
	inDock  func(bool)      // has the program in the Dock of a Mac, or takes it out of there
	warn    func(what, why string)
	pick    func(folderWanted) (string, error) // asks the person for a folder (pickFolder)
	point   func(string) error                 // has the system show a file where it lies (pointAt)
	paint   func(ground)                       // gives the window itself the colour of the page (paintWindow)
	turn    func(ground)                       // has the system draw its own parts of the window light or dark (turnSide)

	ready     sync.Once
	saidUp    sync.Once
	loaded    sync.Once
	up        chan struct{} // closed once the window has its first page
	pageCheck chan string   // the smoke run's questions to the page, each answered by one of its events
}

// standsStill is how long a dragged window has to stand before its place is noted.
const standsStill = 200 * time.Millisecond

// windowClass is the window's name under X11 (WM_CLASS).
const windowClass = "forge-dash"

// view is how the window stands on the screen. Its size and its place are nothing while they are not its own, and its place is
// nothing where the system does not say it.
type view struct {
	maximised, fullscreen, minimised bool
	width, height                    int
	place                            place
}

// show opens the window on the app at link, or with none on a page of its own while s starts the app, and returns when it closes.
// A window that the app has already comes forward instead.
func show(o options, link *url.URL, s starter, stderr io.Writer) int {
	letIn := alone(o.stateDir)
	if openInOther(o.stateDir, link, o.folders) {
		letIn()
		o.sayUp(stderr)
		return exitOK
	}
	byCard := useCard(o.stateDir, stderr)
	if err := canShow(); err != nil {
		letIn()
		fmt.Fprintf(stderr, "forge-dash-window: %v\n", err)
		if link == nil {
			return openElsewhere(s, stderr)
		}
		return exitWindow
	}
	d := &desktop{o: o, goos: runtime.GOOS, link: link, stderr: stderr, start: time.Now(), starter: s,
		folders: o.folders, took: make(chan struct{}, 1), up: make(chan struct{}), pageCheck: make(chan string, 1), byCard: byCard}
	d.recent.wanted = make(chan struct{}, 1)
	d.takeSize()
	d.load, d.forward, d.hide, d.end = d.loadApp, d.bringForward, d.closeAlone, d.finish
	d.allow = func(token string) { letForward(d.win, token) }
	d.tell = func(script string) { d.win.ExecJS(script) }
	d.look, d.onMain, d.files, d.pick, d.point = d.lookAtWindow, application.InvokeSync, d.dropped, d.pickFolder, d.pointAt
	d.paint, d.turn = d.paintWindow, d.turnSide
	d.warn = func(what, why string) { go alert(what, why) } // its box waits for the person
	d.inDock = func(stands bool) { standInDock(d.win, stands) }
	d.own = installedAt(ownFile(o.stateDir))
	d.startListening()
	letIn()
	keepPlain()
	d.goByName()
	d.notes, d.key = systemNotes(d), rand.Text()
	if link == nil {
		go d.startAgain()
	}
	over := sync.OnceFunc(d.over)
	d.app = application.New(application.Options{
		Name:        title,
		Description: "forge's dashboard app",
		Icon:        icon,
		// The page that the window has while the app starts. The app's own come from its server.
		Assets:   application.AssetOptions{Handler: http.HandlerFunc(d.serveOpening)},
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
			if fatal != nil {
				over() // Wails ends the program after this
				d.gaveUp(link)
			}
		},
		// A Mac's program goes on when its window closes (mayClose), and says itself when it is over (finish).
		Mac:                         application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: false},
		ShouldQuit:                  d.mayQuit,
		DisableDefaultSignalHandler: true, // heedSignals does
		Services:                    []application.Service{application.NewService(&atStart{d})},
		// What a Linux desktop knows the window by (entry_linux.go): Wayland's app_id, and X11's WM_CLASS. WebKitGTK keeps
		// the page's storage under the second: ~/.local/share/forge-dash.
		Linux:             application.LinuxOptions{ApplicationID: bundleID, ProgramName: windowClass},
		RawMessageHandler: func(_ application.Window, message string, from *application.OriginInfo) { d.hear(message, from) },
		// WebView2 would keep its data in %APPDATA%\forge-dash-window.exe; the app's state folder holds it.
		Windows:    application.WindowsOptions{WebviewUserDataPath: filepath.Join(o.stateDir, "webview")},
		OnShutdown: over,
	})
	if d.goos == "darwin" {
		d.app.Menu.Set(d.menuBar())
		go d.followRecent()
	}
	paintGround(d.size.Ground)
	err := d.app.Run()
	over() // Windows ends the program with its last window, and then Wails has no word for it (OnShutdown)
	if err != nil {
		fmt.Fprintf(stderr, "forge-dash-window: %v\n", err)
		return exitWindow
	}
	return exitOK
}

// over is the last that the window does: it keeps its size, and takes back its word that it is open.
func (d *desktop) over() {
	d.saveSize()
	d.stopListening()
}

// make has Wails make the window, and connects it.
func (d *desktop) make() {
	at := d.address()
	win := d.app.Window.NewWithOptions(d.placed(application.WebviewWindowOptions{
		Name:      "forge",
		Title:     title,
		URL:       at,
		MinWidth:  minWidth,
		MinHeight: minHeight,
		// No title bar: on Windows no frame at all, and on Linux one of the window's own (drawFrame); the page's header draws the
		// buttons. macOS keeps its frame with a clear title bar over the page, so the system's buttons and edges stay:
		// Wails hides the buttons of a frameless macOS window.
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
		Windows:          application.WindowsWindow{Theme: d.size.Ground.edge()},
		Hidden:           showSelf,
		// The page sends the window its button presses as bare events (eventMinimise and the rest).
		AllowSimpleEventEmit: true,
		// The app asks for system notifications (when its setting is on), and for nothing else.
		Permissions: map[application.PermissionType]application.Permission{
			application.PermissionNotifications: application.PermissionAllow,
			application.PermissionMicrophone:    application.PermissionDeny,
			application.PermissionCamera:        application.PermissionDeny,
			application.PermissionGeolocation:   application.PermissionDeny,
		},
	}))
	d.mu.Lock()
	d.win = win
	d.mu.Unlock()
	if now := d.address(); now != at {
		win.SetURL(now) // the app was there before the window was (loadApp)
	}
	d.wire()
	go d.showFirst()
	signals := make(chan os.Signal, 2)
	signal.Notify(signals, os.Interrupt, syscall.SIGTERM)
	go d.heedSignals(signals, func() { os.Exit(exitWindow) })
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
	for _, answer := range []string{eventPageOK, eventPageBare, eventPageBad, eventFound} {
		d.app.Event.On(answer, func(*application.CustomEvent) { d.answer(answer) })
	}

	// Each page the window finishes loading: loadScript. Wails only runs a script the window is given
	// once its full runtime, which only its own pages carry, says it is ready; the window says so for
	// it on the first load (the page's bridge, window._wails.invoke, is there by then).
	d.win.OnWindowEvent(loadFinished(d.goos), func(*application.WindowEvent) {
		opening := d.current() == nil // it is the window's own page
		d.loaded.Do(func() {
			d.win.HandleMessage("wails:runtime:ready")
			close(d.up)
			d.introduce()
			watchFront(d.win, d.setBehind)
			d.takeMouse()
			d.watchDrags()
		})
		if opening {
			d.opened()
			return
		}
		d.win.ExecJS(loadScript(origin(d.current()), d.was.Load(), d.goos))
	})

	for _, event := range []events.WindowEventType{events.Common.WindowDidResize, events.Common.WindowMaximise,
		events.Common.WindowUnMaximise, events.Common.WindowRestore, events.Common.WindowFullscreen,
		events.Common.WindowUnFullscreen, events.Common.WindowMinimise, events.Common.WindowUnMinimise} {
		d.win.OnWindowEvent(event, func(*application.WindowEvent) { d.track() })
	}
	d.win.OnWindowEvent(events.Common.WindowDidMove, func(*application.WindowEvent) { d.trackSoon() })
	d.win.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		d.track()
		d.saveSize()
		if !d.mayClose() {
			event.Cancel()
			return
		}
		d.takeLeave()
	})
	// Another page comes: nothing the last one said of itself holds for it.
	d.win.OnWindowEvent(events.Mac.WebViewDidCommitNavigation, func(*application.WindowEvent) {
		d.setMenu(menuState{})
	})
	d.win.OnWindowEvent(events.Mac.WindowDidExitFullScreen, func(*application.WindowEvent) {
		d.win.EnableSizeConstraints() // Wails lifts them on the way in, and brings them back only by the menu bar
		if d.isClosed() {             // what closeAlone waited for
			d.win.Hide()
			d.showMenu()
		}
	})
	d.app.Event.OnApplicationEvent(events.Mac.ApplicationShouldHandleReopen, func(*application.ApplicationEvent) { go d.reopened() })
	// A folder is let go of on the icon, in the Dock or among the programs, or opened with Forge from the Finder: each of
	// several by itself.
	d.app.Event.OnApplicationEvent(events.Common.ApplicationOpenedWithFile, func(event *application.ApplicationEvent) {
		d.takeOpen(nil, "", []string{event.Context().Filename()})
	})
}

// setBehind notes whether another window is in front, and tells the page, whose top row is the title bar.
func (d *desktop) setBehind(behind bool) {
	d.mu.Lock()
	d.behind = behind
	d.mu.Unlock()
	d.track()
	if !behind {
		d.lookAtNotes()
		d.wantRecent()
	}
}

// reopened is a press on the icon, in a Mac's Dock or among its programs, while this one runs. The system has brought the window
// forward, where there is one. The app may have stopped meanwhile.
func (d *desktop) reopened() {
	if d.isClosed() {
		d.forward()
	}
	d.startAgain()
}

func (d *desktop) isClosed() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.closed
}

// closeAlone takes the window off the screen and lets the program go on. A window that has a screen to itself leaves it
// first: the screen would stay behind, with nothing on it.
func (d *desktop) closeAlone() {
	d.mu.Lock()
	d.closed = true
	d.mu.Unlock()
	if d.win.IsFullscreen() {
		d.win.UnFullscreen() // it is hidden once that is done (wire)
		return
	}
	d.win.Hide()
	d.showMenu()
}

// finish ends the program without another word.
func (d *desktop) finish() {
	d.leaving.Store(true)
	if d.goos == "darwin" {
		d.app.Quit()
		return
	}
	d.win.Close()
}

// heedSignals ends the window when the program is told to end: by kill, by Ctrl C, by a system that ends itself. Whoever does that
// means this program and waits for no answer, so the page is not asked, as it is for Quit on a Mac, and the app goes on. A second
// signal ends a window that hangs, at once. Wails would take the first for Quit, and never hear another.
func (d *desktop) heedSignals(signals <-chan os.Signal, now func()) {
	<-signals
	go d.end()
	<-signals
	now()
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
	d.lookAtNotes()
	d.was.Store(true)
	d.wantRecent()
	d.ready.Do(func() {
		fmt.Fprintf(d.stderr, "forge-dash-window: the app is up at %s\n", origin(d.current()))
		d.sayUp()
		if d.o.smokeFile != "" {
			go d.smoke()
		}
	})
}

// sayUp does so once: the window's own page comes before the app's.
func (d *desktop) sayUp() { d.saidUp.Do(func() { d.o.sayUp(d.stderr) }) }

// sayUp tells whoever started this program that the person has a window before them: the launcher, which hands over a link and
// waits for the app's page, or the window that makes room for this one (successor.go).
func (o options) sayUp(stderr io.Writer) {
	if o.readyFile == "" {
		return
	}
	if err := writeJSON(o.readyFile, map[string]any{"pid": os.Getpid()}); err != nil {
		fmt.Fprintf(stderr, "forge-dash-window: %v\n", err)
	}
}

// track notes the window's size and state after a change: the size to open with next time (the one it
// had before it was maximised), and what the page is told.
func (d *desktop) track() {
	now := d.look()
	state := windowState{Maximised: now.maximised, Fullscreen: now.fullscreen, Framed: d.framed.Load(), CanStart: d.starter.Program != "",
		Folders: d.key != "", Key: d.key}
	d.mu.Lock()
	state.NotStarted, state.Behind, state.Notes = d.notStarted, d.behind, d.notesMay
	if !now.minimised && !now.fullscreen {
		d.size.Maximised = now.maximised
	}
	if now.width >= minWidth && now.height >= minHeight {
		d.size.Width, d.size.Height = now.width, now.height
	}
	if now.place != (place{}) {
		d.size.Place = now.place
	}
	tell := !now.minimised && (d.told == nil || *d.told != state)
	var pressed []byte
	if tell {
		d.told, pressed, d.pressed = &state, d.pressed, nil
	}
	d.mu.Unlock()
	if tell {
		d.tell(stateScript(state, d.ours()))
		d.showMenu()
	}
	if pressed != nil {
		d.command(pressed)
	}
}

// trackSoon does so once the window has stood still for a moment: one that is dragged tells every step.
func (d *desktop) trackSoon() {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.still == nil {
		d.still = time.AfterFunc(standsStill, d.track)
		return
	}
	d.still.Reset(standsStill)
}

func (d *desktop) lookAtWindow() view {
	v := view{maximised: d.win.IsMaximised(), fullscreen: d.win.IsFullscreen(), minimised: d.win.IsMinimised()}
	if !v.maximised && !v.fullscreen && !v.minimised {
		v.width, v.height = d.win.Size()
		v.place = d.standsAt(v.width)
	}
	return v
}

// hear takes the words of the page, each in a goroutine of its own: the colour of its ground, as it loads and each time its
// theme changes, what the menu bar of a Mac and the icon show of it, what the system is to notify, where the files are that
// were dropped on it, which folder the person picks, which file they want to see where it lies, and what becomes of the program.
// An extension's frame has the bridge too. Of the colour it may speak; on the rest only the page is heard, where the system says
// who speaks: on a Mac, the one that has the menu bar and asks before it ends. Elsewhere the most a frame can do with them is close
// the window, as with eventClose, or put a wrong number on its button in the taskbar: for a notification or a path it lacks the key
// (keyed).
func (d *desktop) hear(message string, from *application.OriginInfo) {
	if g, ok := readGround(message); ok {
		d.setGround(g)
		return
	}
	if d.goos == "darwin" && (from == nil || !from.IsMainFrame) {
		return
	}
	if w, ok := readNotes(message, d.key); ok {
		d.heardNotes(w)
		return
	}
	if number, ok := keyed(message, filesMessage, d.key); ok {
		d.tellFiles(number)
		return
	}
	if words, ok := keyed(message, folderMessage, d.key); ok {
		d.askFolder(words)
		return
	}
	if words, ok := keyed(message, showMessage, d.key); ok {
		d.showFile(words)
		return
	}
	switch message {
	case wordTook:
		select {
		case d.took <- struct{}{}:
		default:
		}
	case wordFront:
		d.forward()
	case wordQuit:
		d.end()
	case wordStart:
		d.startAgain()
	case wordProjects:
		d.wantRecent()
	default:
		if s, ok := readMenu(message); ok && d.goos != "linux" {
			d.setMenu(s)
		}
	}
}

func (d *desktop) setGround(g ground) {
	d.mu.Lock()
	changed := d.size.Ground.Colour != g.Colour
	d.size.Ground, d.ground = g, g.Colour
	d.mu.Unlock()
	d.onMain(d.takeSide)
	if changed {
		d.paint(g)
	}
}

func (d *desktop) paintWindow(g ground) {
	d.win.SetBackgroundColour(g.rgba())
	application.InvokeSync(func() { paintGround(g) })
}

// takeSide has the system's own parts of the window go with the page: a dark theme on a light system would have light menus, and
// on a Mac a black button to close it by. Only from the page's own word on, not as the window opens: a page finds the system as
// the window has it (prefers-color-scheme), and the theme may go with the system since the window was closed. It is called on the
// main thread.
func (d *desktop) takeSide() {
	d.mu.Lock()
	now, was := d.size.Ground, d.side
	d.side = now
	d.mu.Unlock()
	if !now.sameSide(was) {
		d.turn(now)
	}
}

// goesWithSystem says whether the page's theme is light or dark as the system is.
func (d *desktop) goesWithSystem() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.size.Ground.System
}

// heard is the colour the page said its ground has, or empty when it has said none.
func (d *desktop) heard() string {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.ground
}

// current is the app's link the window shows now: another open may have given it a new one. There is none as long as the app has
// not started.
func (d *desktop) current() *url.URL {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.link
}

// takeSize has the window open as the last one left it.
func (d *desktop) takeSize() {
	d.size = loadSize(d.o.stateDir)
	d.size.Ground = d.size.Ground.opening(systemDark())
	d.fills.Store(d.size.Fullscreen)
	d.size.Fullscreen = false
}

func (d *desktop) saveSize() { d.keepSize(false) }

// leavePlace keeps for the window that takes the place of this one how large this one is and where it stands, and that it is in
// full screen.
func (d *desktop) leavePlace() {
	d.mu.Lock()
	full := d.told != nil && d.told.Fullscreen
	d.mu.Unlock()
	d.keepSize(full)
}

func (d *desktop) keepSize(full bool) {
	d.mu.Lock()
	size := d.size
	d.mu.Unlock()
	size.Fullscreen = full
	if err := size.save(d.o.stateDir); err != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: the window's size was not kept: %v\n", err)
	}
}

// answer passes the page's answer to the smoke run's question on.
func (d *desktop) answer(event string) {
	select {
	case d.pageCheck <- event:
	default:
	}
}

// answered is what the page answers to the smoke run's question, or nothing when it does not in time.
func (d *desktop) answered() string {
	select {
	case event := <-d.pageCheck:
		return event
	case <-time.After(smokeWait):
		return ""
	}
}

// frameless says whether Wails drops the system's frame. Not on macOS: there it hides the close, minimise and zoom buttons of
// a frameless window, so the window keeps its frame and clears its title bar instead (macTitleBar), which leaves the buttons
// over the page. And not on Linux, where the frame has nothing but an edge (drawFrame).
func frameless(goos string) bool {
	return goos == "windows"
}

// macTitleBar is a title bar with nothing in it but the three buttons. An empty compact toolbar puts them 19 points down, in
// one line with the words of the page's top row; without one they stand 14 down. The page knows how far they reach
// (--lights in dash/web/src/index.css), and the smoke run measures it (corner_darwin.go).
func macTitleBar() application.MacTitleBar {
	bar := application.MacTitleBarHiddenInset
	bar.ToolbarStyle = application.MacToolbarStyleUnifiedCompact
	return bar
}
