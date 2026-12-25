// Package server is the app's local HTTP server: the page, the app's own endpoints (/app/...), the
// data server's JSON API (/api/...) and one websocket for everything live.
//
// It answers only on loopback and only to requests that carry the launch's token (from the link
// `forge dash open` prints, kept in a cookie after the first request), from a local host name, and
// from the page's own origin. See checks for the order.
package server

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"path"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/Giamme/forge/dash/internal/browser"
	"github.com/Giamme/forge/dash/internal/chats"
	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/dataserver"
	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/harness"
	"github.com/Giamme/forge/dash/internal/layouts"
	"github.com/Giamme/forge/dash/internal/notify"
	"github.com/Giamme/forge/dash/internal/plans"
	"github.com/Giamme/forge/dash/internal/prefs"
	"github.com/Giamme/forge/dash/internal/term"
)

// Host is the only address the app listens on.
const Host = "127.0.0.1"

// TokenHeader carries the token for clients that are not the page (the launcher, tests).
const TokenHeader = "X-Forge-Dash-Token"

// Options configure a Server.
type Options struct {
	Token    string // required on every request
	Port     int    // the port it listens on: names the cookie, so two apps never share one
	ReadOnly bool   // the launch flag
	// Locked, when set, is the read-only setting, which the user can change while the app runs.
	Locked      func() bool
	Static      fs.FS    // the built page; may be empty (a binary built without the front end)
	Dev         *url.URL // when set, the page comes from this Vite dev server instead of Static
	LogRequests bool
	Logger      *log.Logger

	Health func() any         // GET /app/health
	Status func() any         // GET /app/status
	Data   func() (int, bool) // the data server's port, and whether it is up, for /api/
	// DataToken goes with every request passed to the data server (dataserver.TokenHeader).
	DataToken string
	Shutdown  func() // POST /app/shutdown
	Hub       *Hub
	Prefs     *prefs.Store     // GET /app/prefs, PUT and DELETE /app/prefs/{key}; changes go out on the "prefs" topic
	OnPref    func(key string) // told each setting the page changed, once it is saved
	// Terminals serves /app/terminals (terminals.go); the app publishes its list on the "terminals" topic.
	Terminals *term.Manager
	// Commands serves /app/commands (commands.go): every change the app makes. CommandLog is its log.
	Commands   *command.Runner
	CommandLog *command.Log
	// Harnesses serves /app/harnesses (harnesses.go): the agent harnesses on this machine.
	Harnesses *harness.Manager
	// Setup serves GET /app/setup: forge's setup and model profiles, for the first launch.
	Setup func(context.Context) (any, error)
	// Icon serves GET /app/icon: where the app's icon is among the computer's programs. An error says why none can be.
	Icon func(context.Context) (any, error)
	// Models serves GET /app/models and POST /app/models/scan (models.go): `forge models --json`, with
	// how "" (read), "scan" (--scan) or "refresh" (--refresh).
	Models func(ctx context.Context, how string) (json.RawMessage, error)
	// Config serves GET /app/config[?project=ID]: what `forge config show --json` prints, for the user
	// or for a project's repository. An error is answered as the command runner's are (commandError).
	Config func(ctx context.Context, project string) (any, error)
	// Plans serves /app/plans (plans.go): New run's plans. The app publishes their changes on the "plans"
	// topic.
	Plans *plans.Manager
	// Chats serves /app/chats (chats.go): the planning chat of Start a run, and the extensions' chats;
	// changes go out on the "chats" topic.
	Chats *chats.Manager
	// Program is this program's path and ProgramEnv the environment it needs to find the app again: the
	// tools server an extension's chat hands its harness is Program's `mcp`.
	Program    string
	ProgramEnv map[string]string
	// Layouts serves /app/layouts (layouts.go): the user's own layouts of the workbench; changes go out
	// on the "layouts" topic.
	Layouts *layouts.Store
	// Projects serves /app/projects/ (projects.go): folders that are projects before any run was in them. The pages are
	// told on the "projects" topic when there are others.
	Projects Projects
	// Notes serves /app/notifications (notifications.go): the bell's list; changes go out on the
	// "notifications" topic.
	Notes *notify.Center
	// OpenURL serves POST /app/open-url: a link to another site, clicked in the app's own window, opens
	// in the user's default browser (browser.Machine.OpenURL), since the window's browser profile is
	// the app's own, with none of the user's sign-ins. It changes nothing, so read-only mode allows it.
	OpenURL func(address string) error
	// Downloads is the user's Downloads folder: POST /app/save-file (save.go) saves there a file the app
	// hands the user in its desktop window, whose webview has no downloads of its own to speak of.
	Downloads func() (string, error)
	// Clipboard puts text on the system clipboard (clipboard.go): POST /app/clipboard, for a page whose
	// webview refuses the browser's clipboard. It changes nothing forge keeps, so read-only mode allows it.
	Clipboard func(text string) error
	// ThemesDir is the themes folder beside the settings: GET /app/themes/files lists the theme files in
	// it (themes.Schema.List), which Settings, Themes offers to add. Reading changes nothing.
	ThemesDir string
	// Extensions serves /app/extensions (extensions.go): the extensions found, their state and consent.
	// The list goes out on the "extensions" topic.
	Extensions *extensions.Manager
	// Names is the word of ListenNames, which the list of extensions carries too: "" when their pages have no names of
	// their own (names.go).
	Names string
}

// readOnly says whether the app changes nothing now: the launch flag, or the setting.
func (s *Server) readOnly() bool {
	return s.opts.ReadOnly || (s.opts.Locked != nil && s.opts.Locked())
}

// Server routes and guards every request.
type Server struct {
	opts     Options
	mux      *http.ServeMux
	static   http.Handler
	probes   atomic.Int64 // probes of extensions' panels sent (ProbeTopic)
	tools    toolAsks     // tools' changes waiting for the user (tools.go)
	prefsOut sync.Mutex   // held while the settings are read and sent, so the last event is how they are
}

// New builds the server's handler tree.
func New(opts Options) *Server {
	if opts.Logger == nil {
		opts.Logger = log.Default()
	}
	s := &Server{opts: opts, mux: http.NewServeMux()}
	s.tools.tell = func(asks []ToolAsk) {
		if opts.Hub != nil {
			opts.Hub.Publish(ToolAskTopic, map[string]any{"asks": asks})
		}
	}
	s.tools.tell([]ToolAsk{}) // a page that was here before the app started anew hears that no AI waits any more
	if opts.Dev != nil {
		s.static = devProxy(opts.Dev, opts.Logger)
	} else {
		s.static = staticHandler(opts.Static)
	}
	s.mux.HandleFunc("GET /app/health", s.json(opts.Health))
	s.mux.HandleFunc("GET /app/status", s.json(opts.Status))
	s.mux.HandleFunc("POST /app/shutdown", s.shutdown)
	s.mux.HandleFunc("GET /app/folders", s.listFolders)
	if opts.OpenURL != nil {
		s.mux.HandleFunc("POST /app/open-url", s.openURL)
	}
	if opts.Downloads != nil {
		s.mux.HandleFunc("POST /app/save-file", s.saveFile)
		s.mux.HandleFunc("POST /app/save-bytes", s.saveBytes)
	}
	if opts.Clipboard != nil {
		s.mux.HandleFunc("POST /app/clipboard", s.copyText)
	}
	if opts.ThemesDir != "" {
		s.mux.HandleFunc("GET /app/themes/files", s.themeFiles)
	}
	if opts.Extensions != nil {
		s.mux.HandleFunc("GET /app/extensions", s.listExtensions)
		s.mux.HandleFunc("POST /app/extensions/allow", s.changeExtension("allow"))
		s.mux.HandleFunc("POST /app/extensions/enable", s.changeExtension("enable"))
		s.mux.HandleFunc("POST /app/extensions/disable", s.changeExtension("disable"))
		s.mux.HandleFunc("POST /app/extensions/remove", s.removeExtension)
		s.mux.HandleFunc("POST /app/extensions/update", s.updateExtension)
		s.mux.HandleFunc("GET /app/extensions/index", s.extensionIndex)
		s.mux.HandleFunc("POST /app/extensions/install", s.installExtension)
		s.mux.HandleFunc("POST /app/extensions/settings", s.extensionSettings)
		s.mux.HandleFunc("POST /app/extensions/trigger", s.extensionTrigger)
		s.mux.HandleFunc("POST /app/extensions/secret", s.extensionSecret)
		s.mux.HandleFunc("POST /app/extensions/dev", s.devExtension)
		s.mux.HandleFunc("POST /app/extensions/probe", s.probeExtension)
		s.mux.HandleFunc("POST /app/extensions/new", s.newExtension)
		s.mux.HandleFunc("POST /app/extensions/call", s.callExtension)
		s.mux.HandleFunc("GET /app/extensions/call", s.callExtensionLong)
		s.mux.HandleFunc("GET /app/extensions/tools", s.listTools)
		s.mux.HandleFunc("POST /app/extensions/tool", s.callTool)
		s.mux.HandleFunc("POST /app/extensions/tool/answer", s.answerTool)
		s.mux.HandleFunc("POST /app/extensions/tool/result", s.resultTool)
		s.mux.HandleFunc("GET /app/extensions/activity", s.toolActivity)
		s.mux.HandleFunc("POST /app/extensions/file", s.putExtensionFile)
		s.mux.HandleFunc("GET /app/extensions/models", s.listModels)
		s.mux.HandleFunc("POST /app/extensions/models", s.changeModel)
		s.mux.HandleFunc("GET /app/extensions/own-files", s.listOwnFiles)
		s.mux.HandleFunc("POST /app/extensions/own-files", s.removeOwnFiles)
		s.mux.HandleFunc("GET /app/extensions/local", s.listLocal)
		s.mux.HandleFunc("POST /app/extensions/local", s.changeLocal)
		s.mux.HandleFunc("GET /app/extensions/local/call", s.callLocal)
		s.mux.HandleFunc("POST /app/extensions/report", s.reportExtension)
		if opts.Hub != nil {
			// The probes' snapshot from the start: a page takes the first event it gets as where it
			// stands, so the first probe must not be that event.
			opts.Hub.Publish(ProbeTopic, map[string]int64{"last": 0})
		}
	}
	if opts.Hub != nil {
		s.mux.Handle("GET /app/ws", opts.Hub)
	}
	if opts.Prefs != nil {
		s.mux.HandleFunc("GET /app/prefs", func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusOK, opts.Prefs.All())
		})
		s.mux.HandleFunc("PUT /app/prefs/{key}", s.setPref)
		s.mux.HandleFunc("DELETE /app/prefs/{key}", s.setPref)
	}
	if opts.Terminals != nil {
		s.mux.HandleFunc("GET /app/terminals", s.listTerminals)
		s.mux.HandleFunc("GET /app/terminals/shells", s.listShells)
		s.mux.HandleFunc("POST /app/terminals", s.openTerminal)
		s.mux.HandleFunc("DELETE /app/terminals/{id}", s.closeTerminal)
		s.mux.HandleFunc("POST /app/terminals/{id}/type", s.typeTerminal)
		s.mux.HandleFunc("POST /app/terminals/{id}/name", s.nameTerminal)
		s.mux.HandleFunc("GET /app/terminals/{id}/stream", s.streamTerminal)
	}
	if opts.Commands != nil {
		s.mux.HandleFunc("POST /app/commands", s.prepareCommand)
		s.mux.HandleFunc("POST /app/commands/{id}/run", s.runCommand)
		s.mux.HandleFunc("POST /app/commands/{id}/cancel", s.cancelCommand)
		s.mux.HandleFunc("GET /app/commands/{id}", s.getCommand)
		s.mux.HandleFunc("GET /app/commands", s.listCommands)
	}
	for path, ask := range map[string]func(context.Context) (any, error){"/app/setup": opts.Setup, "/app/icon": opts.Icon} {
		if ask == nil {
			continue
		}
		s.mux.HandleFunc("GET "+path, func(w http.ResponseWriter, r *http.Request) {
			answer, err := ask(r.Context())
			if err != nil {
				writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "unavailable", "detail": err.Error()})
				return
			}
			writeJSON(w, http.StatusOK, answer)
		})
	}
	if opts.Models != nil {
		s.mux.HandleFunc("GET /app/models", s.models)
		s.mux.HandleFunc("POST /app/models/scan", s.scanModels)
	}
	if opts.Config != nil {
		s.mux.HandleFunc("GET /app/config", func(w http.ResponseWriter, r *http.Request) {
			config, err := opts.Config(r.Context(), r.URL.Query().Get("project"))
			if err != nil {
				commandError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, config)
		})
	}
	if opts.Harnesses != nil {
		s.mux.HandleFunc("GET /app/harnesses", s.harnessReport)
		s.mux.HandleFunc("POST /app/harnesses/scan", s.scanHarnesses)
		s.mux.HandleFunc("POST /app/harnesses/check", s.checkHarnesses)
		s.mux.HandleFunc("GET /app/harnesses/catalogue", s.harnessCatalogue)
		s.mux.HandleFunc("GET /app/harnesses/usage", s.harnessUsage)
		s.mux.HandleFunc("GET /app/harnesses/history", s.harnessHistory)
		if opts.Terminals != nil {
			s.mux.HandleFunc("POST /app/harnesses/{id}/sessions", s.openHarness)
		}
	}
	if opts.Plans != nil {
		s.mux.HandleFunc("GET /app/plans", s.listPlans)
		s.mux.HandleFunc("GET /app/plans/{key}", s.showPlan)
	}
	if opts.Chats != nil {
		s.mux.HandleFunc("GET /app/chats", s.listChats)
		s.mux.HandleFunc("GET /app/chats/{key}", s.showChat)
		s.mux.HandleFunc("GET /app/chats/{key}/picture", s.chatPicture)
		s.mux.HandleFunc("POST /app/chats", s.chatAction("new"))
		s.mux.HandleFunc("POST /app/chats/{key}/say", s.chatAction("say"))
		s.mux.HandleFunc("POST /app/chats/{key}/goal", s.chatAction("goal"))
		s.mux.HandleFunc("POST /app/chats/{key}/retry", s.chatAction("retry"))
		s.mux.HandleFunc("POST /app/chats/{key}/stop", s.chatAction("stop"))
		s.mux.HandleFunc("DELETE /app/chats/{key}", s.chatAction("rm"))
	}
	if opts.Layouts != nil {
		s.mux.HandleFunc("GET /app/layouts", s.listLayouts)
		s.mux.HandleFunc("PUT /app/layouts/{id}", s.putLayout)
		s.mux.HandleFunc("DELETE /app/layouts/{id}", s.deleteLayout)
	}
	if opts.Projects != nil {
		s.mux.HandleFunc("POST /app/projects/open", s.openProject)
		s.mux.HandleFunc("POST /app/projects/close", s.closeProject)
	}
	if opts.Notes != nil {
		s.mux.HandleFunc("GET /app/notifications", s.listNotifications)
		s.mux.HandleFunc("POST /app/notifications/read", s.readNotifications)
		s.mux.HandleFunc("POST /app/notifications/clear", s.clearNotifications)
	}
	s.mux.HandleFunc("/app/", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
	})
	s.mux.HandleFunc("/api/", s.api)
	s.mux.Handle("/", s.static)
	return s
}

// CookieName is the cookie that holds the token after the first request. The port is part of the name:
// cookies are not kept apart by port, and a second app (or a test) on another port must not replace it.
func CookieName(port int) string {
	return "forge-dash-" + strconv.Itoa(port)
}

// ServeHTTP checks the request, then routes it.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	recorder := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
	s.headers(recorder, r)
	switch {
	case s.isExtensionRoute(r):
		// An extension's frame: the key in the address, not the token (ext.go), and maybe a name of its own (names.go).
		if host, ok := s.frameHost(r.Host); ok {
			s.serveExtension(recorder, r, host)
		} else {
			refuse(recorder, r, http.StatusForbidden, "This address is not the dashboard app's.")
		}
	case s.checks(recorder, r):
		s.mux.ServeHTTP(recorder, r)
		takeRest(w, r)
	}
	if s.opts.LogRequests {
		// The path only: the query can hold the token, and the cookie is never logged.
		s.opts.Logger.Printf("%s %s %d %s", r.Method, r.URL.Path, recorder.status, time.Since(start).Round(time.Millisecond))
	}
}

// takeRest reads what a handler left of a request that was too large for it, before the answer goes out. A sender that is
// cut off while it still writes hears of a broken connection, on Windows above all, and not what was wrong.
func takeRest(w http.ResponseWriter, r *http.Request) {
	if r.Body == nil || r.Body == http.NoBody || isWebsocket(r) {
		return
	}
	// The next request on the connection gets a time of its own from the server.
	_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(restWait))
	_, _ = io.CopyN(io.Discard, r.Body, restMost)
}

const (
	restMost = 64 << 20
	restWait = 5 * time.Second
)

// checks runs every guard in order and answers the request itself when one refuses it:
//
//  1. Host: 127.0.0.1 or localhost (any port), so a page whose own name was rebound to 127.0.0.1
//     (DNS rebinding) is refused.
//  2. A link with ?token= is checked, kept in a cookie and redirected to the same address without it.
//  3. The token: the cookie, or the X-Forge-Dash-Token header.
//  4. Origin, when sent, must be this server's own; Sec-Fetch-Site, when sent, must be same-origin
//     (or none), except for a plain navigation to a page.
//  5. Anything but GET and HEAD must be application/json, which no form and no simple request can send;
//     the routes that take a file's bytes take application/octet-stream, which none can send either.
func (s *Server) checks(w http.ResponseWriter, r *http.Request) bool {
	if !hostAllowed(r.Host) {
		refuse(w, r, http.StatusForbidden, "This address is not the dashboard app's.")
		return false
	}
	// (A websocket's ?token= is the Vite dev server's own, in the development mode: not this one.)
	if r.URL.Query().Has("token") && (r.Method == http.MethodGet || r.Method == http.MethodHead) && !isWebsocket(r) {
		s.exchange(w, r)
		return false
	}
	if !s.tokenValid(r) {
		refuse(w, r, http.StatusUnauthorized, "Open the dashboard with the link `forge dash open` prints.")
		return false
	}
	if !sameOrigin(r) {
		refuse(w, r, http.StatusForbidden, "Requests from other pages are refused.")
		return false
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		kind, _, _ := strings.Cut(r.Header.Get("Content-Type"), ";")
		want := "application/json"
		if r.URL.Path == "/app/extensions/file" || r.URL.Path == "/app/save-bytes" {
			want = "application/octet-stream"
		}
		if !strings.EqualFold(strings.TrimSpace(kind), want) {
			refuse(w, r, http.StatusUnsupportedMediaType, "The content type must be "+want+".")
			return false
		}
	}
	return true
}

func isWebsocket(r *http.Request) bool {
	return strings.EqualFold(r.Header.Get("Upgrade"), "websocket")
}

func hostAllowed(host string) bool {
	if host == "" {
		return true // HTTP/1.0 may omit it; a rebinding page always sends its own name
	}
	name := host
	if h, _, err := net.SplitHostPort(host); err == nil {
		name = h
	}
	name = strings.ToLower(name)
	return name == "127.0.0.1" || name == "localhost"
}

func (s *Server) tokenValid(r *http.Request) bool {
	if sent := r.Header.Get(TokenHeader); sent != "" {
		return s.equal(sent)
	}
	if cookie, err := r.Cookie(CookieName(s.opts.Port)); err == nil {
		return s.equal(cookie.Value)
	}
	return false
}

func (s *Server) equal(sent string) bool {
	return s.opts.Token != "" && subtle.ConstantTimeCompare([]byte(sent), []byte(s.opts.Token)) == 1
}

// exchange turns ?token= into the cookie and sends the browser on to the same address without it, so
// the token leaves the address bar and the history.
//
// The cookie is SameSite=Lax, not Strict: `forge dash open` gives the browser a file that sends it on to
// the link, and a browser withholds a Strict cookie on the redirect of a navigation a file started, so
// the page would be refused. Lax adds only top-level GET navigations from other sites, which checks
// refuses for /app/ and /api/ and which read nothing back for a page.
func (s *Server) exchange(w http.ResponseWriter, r *http.Request) {
	if !s.equal(r.URL.Query().Get("token")) {
		refuse(w, r, http.StatusUnauthorized, "This link is not valid any more: run `forge dash open` for a new one.")
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     CookieName(s.opts.Port),
		Value:    s.opts.Token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
	})
	query := r.URL.Query()
	query.Del("token")
	target := url.URL{Path: r.URL.Path, RawQuery: query.Encode()}
	if target.Path == "" {
		target.Path = "/"
	}
	// The fragment (#/runs/<key>) is kept by the browser across the redirect.
	http.Redirect(w, r, target.String(), http.StatusSeeOther)
}

func sameOrigin(r *http.Request) bool {
	if origin := r.Header.Get("Origin"); origin != "" && origin != "http://"+r.Host {
		return false
	}
	switch r.Header.Get("Sec-Fetch-Site") {
	case "", "same-origin", "none":
		return true
	}
	// Another site, or another port of this host: only a plain navigation to a page, which changes
	// nothing and reads nothing back to the page that started it.
	return r.Method == http.MethodGet && r.Header.Get("Sec-Fetch-Mode") == "navigate" &&
		r.Header.Get("Sec-Fetch-Dest") == "document" && !strings.HasPrefix(r.URL.Path, "/app/") &&
		!strings.HasPrefix(r.URL.Path, "/api/")
}

// headers are sent with every answer.
func (s *Server) headers(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Cross-Origin-Opener-Policy", "same-origin")
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	h.Set("Content-Security-Policy", s.csp(r))
	h.Set("Cache-Control", "no-store")
}

// csp allows only this origin. Styles may be inline (the docking layer and floating menus set them);
// scripts may not, except in the development mode, whose dev server injects its own.
func (s *Server) csp(r *http.Request) string {
	host := r.Host
	if host == "" {
		host = Host + ":" + strconv.Itoa(s.opts.Port)
	}
	scripts := "'self'"
	if s.opts.Dev != nil {
		scripts = "'self' 'unsafe-inline'"
	}
	connect, frames := "'self' ws://"+host, "'self'"
	if s.opts.Names != "" {
		connect += " http://" + namesHost + ".localhost" + portOf(host)
		frames += " http://*.localhost" + portOf(host)
	}
	return "default-src 'self'; script-src " + scripts + "; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
		"font-src 'self'; connect-src " + connect + "; frame-src " + frames + "; frame-ancestors 'none'; base-uri 'none'; " +
		"object-src 'none'; form-action 'self'"
}

// setPref stores (PUT) or removes (DELETE) one setting, then sends every setting on the "prefs" topic,
// so the app's other windows follow.
func (s *Server) setPref(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	var err error
	if r.Method == http.MethodDelete {
		err = s.opts.Prefs.Delete(key)
	} else {
		body, readErr := io.ReadAll(http.MaxBytesReader(w, r.Body, prefs.MaxBytes))
		if readErr != nil {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "too large", "detail": prefs.ErrTooLarge.Error()})
			return
		}
		err = s.opts.Prefs.Set(key, body)
	}
	if err != nil {
		status := http.StatusBadRequest
		if !errors.Is(err, prefs.ErrKey) && !errors.Is(err, prefs.ErrTooLarge) && !errors.Is(err, prefs.ErrNotJSON) {
			status = http.StatusInternalServerError // the file cannot be read or written: the page shows why
		}
		writeJSON(w, status, map[string]string{"error": "the setting was not saved", "detail": sentence(err)})
		return
	}
	s.prefsOut.Lock()
	all := s.opts.Prefs.All()
	if s.opts.Hub != nil {
		s.opts.Hub.Publish("prefs", all)
	}
	s.prefsOut.Unlock()
	if s.opts.OnPref != nil {
		s.opts.OnPref(key)
	}
	writeJSON(w, http.StatusOK, all)
}

func (s *Server) json(source func() any) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if source == nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
			return
		}
		writeJSON(w, http.StatusOK, source())
	}
}

func (s *Server) shutdown(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]bool{"stopping": true})
	if s.opts.Shutdown != nil {
		go s.opts.Shutdown() // after the answer is on its way
	}
}

// openURL opens {"url": address} in the user's default browser: only an http or https address of
// another site (browser.Outside).
func (s *Server) openURL(w http.ResponseWriter, r *http.Request) {
	var body struct {
		URL string `json:"url"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, browser.MaxAddress+256)).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {\"url\": address}"})
		return
	}
	if err := s.opts.OpenURL(body.URL); err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, browser.ErrAddress) {
			status = http.StatusBadRequest
		}
		writeJSON(w, status, map[string]string{"error": "not opened", "detail": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"opened": true})
}

// api passes /api/ reads to the data server. The app reads forge's data only through it; changes go
// through forge commands, never through the data server's own write routes.
func (s *Server) api(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
		return
	}
	port, up := 0, false
	if s.opts.Data != nil {
		port, up = s.opts.Data()
	}
	if !up {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "the data server is not running"})
		return
	}
	target := &url.URL{Scheme: "http", Host: net.JoinHostPort(Host, strconv.Itoa(port))}
	proxy := &httputil.ReverseProxy{
		Rewrite: func(out *httputil.ProxyRequest) {
			out.SetURL(target)
			out.Out.Host = target.Host // forge-ui accepts only its local names
			out.Out.Header.Del("Cookie")
			out.Out.Header.Del(TokenHeader)
			out.Out.Header.Del("Origin")
			out.Out.Header.Del("Referer")
			out.Out.Header.Del(dataserver.TokenHeader) // the page never has it: only the app sends it
			if s.opts.DataToken != "" {
				out.Out.Header.Set(dataserver.TokenHeader, s.opts.DataToken)
			}
		},
		Transport: dataTransport,
		ModifyResponse: func(response *http.Response) error {
			// forge-ui's own policy headers are for its page; this app sends its own. A download (a run's
			// export, one HTML file) keeps forge-ui's sandbox too: with the app's, both apply.
			response.Header.Del("Cache-Control")
			if !strings.HasPrefix(strings.ToLower(response.Header.Get("Content-Disposition")), "attachment") {
				response.Header.Del("Content-Security-Policy")
			}
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": "the data server did not answer"})
		},
	}
	proxy.ServeHTTP(w, r)
}

var dataTransport = &http.Transport{Proxy: nil, MaxIdleConns: 16, IdleConnTimeout: 30 * time.Second}

// Listen binds the preferred port on 127.0.0.1, or a free one when it is taken.
func Listen(preferred int) (net.Listener, error) {
	if preferred > 0 && !portTaken(Host, preferred) {
		listener, err := net.Listen("tcp", net.JoinHostPort(Host, strconv.Itoa(preferred)))
		if err == nil {
			return listener, nil
		}
		if !errors.Is(err, syscall.EADDRINUSE) {
			return nil, err
		}
	}
	return net.Listen("tcp", net.JoinHostPort(Host, "0"))
}

// portTaken: a bind can succeed on macOS while another process listens on 0.0.0.0 or [::] at the same
// port, and requests then reach whichever wins. A probe connection finds those listeners.
func portTaken(host string, port int) bool {
	conn, err := net.DialTimeout("tcp", net.JoinHostPort(host, strconv.Itoa(port)), time.Second)
	if err != nil {
		var netErr net.Error
		return errors.As(err, &netErr) && netErr.Timeout()
	}
	conn.Close()
	return true
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

// Unwrap lets http.ResponseController and the websocket reach the connection.
func (r *statusRecorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

// refuse answers a refused request: a short page for a browser opening a page, JSON for the rest.
func refuse(w http.ResponseWriter, r *http.Request, status int, message string) {
	if r.Header.Get("Sec-Fetch-Mode") == "navigate" || (r.Header.Get("Sec-Fetch-Mode") == "" &&
		strings.Contains(r.Header.Get("Accept"), "text/html") && !strings.HasPrefix(r.URL.Path, "/app/") &&
		!strings.HasPrefix(r.URL.Path, "/api/")) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(status)
		_, _ = io.WriteString(w, plainPage("Forge", htmlEscape(message)))
		return
	}
	writeJSON(w, status, map[string]string{"error": strings.ToLower(http.StatusText(status)), "detail": message})
}

func htmlEscape(text string) string {
	replacer := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;")
	escaped := replacer.Replace(text)
	// `code` spans: the messages put commands in backquotes.
	parts := strings.Split(escaped, "`")
	var out strings.Builder
	for i, part := range parts {
		if i%2 == 1 && i < len(parts)-1 {
			out.WriteString("<code>" + part + "</code>")
		} else {
			if i%2 == 1 {
				out.WriteString("`")
			}
			out.WriteString(part)
		}
	}
	return out.String()
}

// cleanPath is the request path without dot segments, for looking up a file.
func cleanPath(p string) string {
	return strings.TrimPrefix(path.Clean("/"+p), "/")
}
