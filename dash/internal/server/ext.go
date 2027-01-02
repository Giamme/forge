package server

import (
	"bytes"
	"io"
	"io/fs"
	"net/http"
	"path"
	"regexp"
	"strings"

	"github.com/Giamme/forge/dash/internal/extensions"
	asked "github.com/Giamme/forge/dash/internal/scheme"
)

// The extensions' files (Contract 2 of the extensions plan):
//
//	GET /ext/<id>/<key>/<path>        a file of the extension, while it is on
//	GET /ext/<id>/<key>/~kit/<file>   the app's kit for extension pages
//	GET /ext/<id>/<key>/~project/<folder>/<path>
//	                                  a file of a folder the extension lists in permissions.folders, in
//	                                  the project the app's page last gave its calls (X20)
//	GET /ext/<id>/<key>/~project-dark/<folder>/<path>, and ~project-light/
//	                                  the same, for a browser that prefers that colour scheme (scheme.go);
//	                                  a page tells the one around it where it is (live.go)
//	GET /ext/<id>/<key>/~projects/<project>/<folder>/<path>
//	                                  the same in the project a live tool's call was for, by its id
//	GET /ext/<id>/<key>/~own/<path>   a file the extension keeps for itself (own-files)
//	GET /ext/<id>/<key>/~models/<model>/<path>
//	                                  a file of one of its models, once it is here, with ranges (Y26)
//
// The key is the extension's frame key (extensions.Manager.Frame): 32 random bytes, new each time the
// extension comes on, one per extension. It opens that extension's files and the kit, by GET, and nothing else; it is not
// the token and opens no /app/ or /api/ route. These routes skip the token, which a sandboxed frame
// never has, and keep the Host check. Anything wrong (another extension's key, a path out of the
// folder, a link out of it, a file type not served, an extension turned off) answers 404 alike.
//
// A page of the extension's own gets the kit's watch.js at its head (live.go).
//
// Their answers carry their own headers in place of the app's: the page runs sandboxed even when its
// address is opened in a tab, loads scripts, styles and images only from its own folder, connects
// nowhere else (onlyTo too), and may be framed only by the app's own page. A capability the manifest declares
// (extensions.CapWasm…) opens one limit of that sandbox, and none reaches the app or the network. No browser keeps
// them, but the kit and the files of a built-in extension: Design is 250 of them, each time its page is opened.
//
// host is the extension's own name when the request came under one, "" for the app's address (names.go).
func (s *Server) serveExtension(w http.ResponseWriter, r *http.Request, host string) {
	extensionHeaders(w, r, "", nil)
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if host == namesHost && r.URL.Path == namesPath {
		s.sayNames(w, r)
		return
	}
	id, rest, _ := strings.Cut(strings.TrimPrefix(r.URL.Path, "/ext/"), "/")
	key, name, _ := strings.Cut(rest, "/")
	e, ok := s.opts.Extensions.Frame(id, key)
	if !ok || !servable(name) || host != "" && host != e.Host {
		http.NotFound(w, r)
		return
	}
	extensionHeaders(w, r, "/ext/"+id+"/"+key+"/", e.Manifest)
	if rest, ok := strings.CutPrefix(name, "~models/"); ok {
		s.serveModel(w, r, e, rest)
		return
	}
	var file fs.File
	var err error
	scheme := ""
	for _, one := range []string{"dark", "light"} {
		if rest, ok := strings.CutPrefix(name, "~project-"+one+"/"); ok {
			projectHeaders(w, r, "/ext/"+id+"/"+key+"/~project-"+one+"/")
			name, scheme = rest, one
		}
	}
	switch {
	case scheme != "":
		file, err = s.opts.Extensions.ProjectFile(e, "", name)
	case strings.HasPrefix(name, "~kit/fonts/"):
		file, err = s.kitFont(strings.TrimPrefix(name, "~kit/fonts/"))
	case strings.HasPrefix(name, "~kit/"):
		file, err = extensions.Kit.Open(strings.TrimPrefix(name, "~kit/"))
	case strings.HasPrefix(name, "~project/"):
		// A file of a folder the extension lists, in the project the page last gave its calls.
		projectHeaders(w, r, "/ext/"+id+"/"+key+"/~project/")
		file, err = s.opts.Extensions.ProjectFile(e, "", strings.TrimPrefix(name, "~project/"))
	case strings.HasPrefix(name, "~projects/"):
		project, rest, _ := strings.Cut(strings.TrimPrefix(name, "~projects/"), "/")
		projectHeaders(w, r, "/ext/"+id+"/"+key+"/~projects/"+project+"/")
		if err = fs.ErrNotExist; project != "" {
			file, err = s.opts.Extensions.ProjectFile(e, project, rest)
		}
	case strings.HasPrefix(name, "~own/"):
		// One of the files the extension keeps for itself.
		projectHeaders(w, r, "/ext/"+id+"/"+key+"/~own/")
		file, err = s.opts.Extensions.OwnFile(e, strings.TrimPrefix(name, "~own/"))
	case strings.HasPrefix(name, "~"):
		err = fs.ErrNotExist
	case e.Dir != "":
		file, err = extensions.OpenInside(e.Dir, name)
	default:
		file, err = e.FS().Open(name)
	}
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	reader, ok := file.(interface {
		Read([]byte) (int, error)
		Seek(int64, int) (int64, error)
	})
	if !ok {
		http.NotFound(w, r)
		return
	}
	kind := strings.ToLower(path.Ext(name))
	w.Header().Set("Content-Type", extensions.FileTypes[kind])
	if kind != ".html" && (strings.HasPrefix(name, "~kit/") || e.Dir == "" && !strings.HasPrefix(name, "~")) {
		// It is in the app itself, so it stays the same for as long as this key does: a browser asks for it once.
		w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	}
	own := scheme == "" && kind == ".html" && !strings.HasPrefix(name, "~") // a page of the extension
	if own || scheme != "" && schemed[kind] && info.Size() <= mostSchemed {
		data, err := io.ReadAll(file)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		if own {
			data = withWatch(data, "/ext/"+id+"/"+key+"/", s.headWord(r))
		} else if data = asked.In(data, scheme); kind == ".html" {
			data = withLive(data)
		}
		http.ServeContent(w, r, "", info.ModTime(), bytes.NewReader(data))
		return
	}
	http.ServeContent(w, r, "", info.ModTime(), reader)
}

// serveModel serves <model>/<path>, a file of one of the extension's models. It is data to the browser
// (application/octet-stream), but its settings (.json, .txt) and a runtime (.wasm), never a page or a
// script.
func (s *Server) serveModel(w http.ResponseWriter, r *http.Request, e extensions.Extension, name string) {
	id, file, _ := strings.Cut(name, "/")
	reader, modified, err := s.opts.Extensions.OpenModelFile(e, id, file)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer reader.Close()
	kind := map[string]string{".json": "application/json", ".txt": "text/plain; charset=utf-8", ".wasm": "application/wasm"}[strings.ToLower(path.Ext(file))]
	if kind == "" {
		kind = "application/octet-stream"
	}
	w.Header().Set("Content-Type", kind)
	http.ServeContent(w, r, "", modified, reader)
}

// servable says whether name is a path the /ext/ routes may serve: clean, inside the folder, no dot
// files, and a file type of extensions.FileTypes.
func servable(name string) bool {
	if name == "" || !fs.ValidPath(name) || strings.Contains(name, `\`) || extensions.DotPart(name) {
		return false
	}
	if strings.HasPrefix(name, "~models/") {
		return true // the manifest lists a model's files one by one
	}
	_, ok := extensions.FileTypes[strings.ToLower(path.Ext(name))]
	return ok
}

// extensionHeaders set the /ext/ routes' headers. base is the extension's folder address, the only
// place its page may load from and connect to, and m its manifest, whose capabilities open a limit
// each; "" and nil while the request is not yet known to be one.
func extensionHeaders(w http.ResponseWriter, r *http.Request, base string, m *extensions.Manifest) {
	h := w.Header()
	for _, name := range []string{"X-Frame-Options", "Cross-Origin-Opener-Policy", "Content-Security-Policy"} {
		h.Del(name)
	}
	host := r.Host
	if host == "" {
		host = Host
	}
	origin := "http://" + host
	app := origin
	if !hostAllowed(host) {
		app = strings.Join(appOrigins(host), " ") // the page has a name of its own, and the app's page is around it
	}
	self, only := "'none'", ""
	if base != "" {
		self = origin + base
		only = self
	}
	// A page may frame only the files of its project folders (~project/), and every navigation of such a
	// frame, its own included, must stay there: the embedder's frame-src holds it.
	frames := "'none'"
	if base != "" {
		frames = self + "~project/ " + self + "~project-dark/ " + self + "~project-light/ " + self + "~projects/"
	}
	// WebAssembly compiles only where the policy says so. A worker starts from a blob the page makes
	// (forge.worker in the kit): an opaque origin's page may start none from an address, its own neither. What that
	// worker imports comes from the page's own files, which Firefox asks of worker-src and every other browser of
	// script-src.
	scripts, workers := self, "'none'"
	if base != "" {
		scripts += " " + watchSource
	}
	if m.Can(extensions.CapWasm) {
		scripts += " 'wasm-unsafe-eval'"
	}
	if m.Can(extensions.CapWorkers) {
		workers = "blob: " + self
	}
	// A library puts the script of its threads together in the page.
	if m.Can(extensions.CapThreads) {
		scripts += " blob:"
	}
	h.Set("Content-Security-Policy", "sandbox "+extensions.Sandbox(m)+"; default-src 'none'; script-src "+scripts+
		"; style-src "+self+" 'unsafe-inline'; img-src "+self+" data: blob:; font-src "+self+" data:; media-src "+self+" data: blob:"+
		"; connect-src "+self+" data: blob:; frame-src "+frames+"; worker-src "+workers+"; object-src 'none'; base-uri 'none'; form-action 'none'"+
		"; frame-ancestors "+app)
	h.Set("Connection-Allowlist", onlyTo(only))
	// Memory that threads share comes with a clock fine enough to read what lies beside it in the same process. So
	// Chrome gives it to a page that has a process of its own, which this asks for. Safari and Firefox do not know it.
	if m.Can(extensions.CapThreads) {
		h.Set("Document-Isolation-Policy", "isolate-and-credentialless")
	}
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	// The frame's origin is opaque, so its own files are another origin's to it: a module script needs
	// CORS, and the app's same-origin resource policy would block them. What reads a large file in parts
	// (a model's engine) asks for the two headers that say that it can, which CORS would keep from it.
	h.Set("Access-Control-Allow-Origin", "*")
	h.Set("Access-Control-Expose-Headers", "Accept-Ranges, Content-Range")
	h.Set("Cross-Origin-Resource-Policy", "cross-origin")
	// Never asked for: what reaches the user's surroundings or devices. Fullscreen and the clipboard
	// only with their capability.
	never := "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), display-capture=()"
	if !m.Can(extensions.CapFullscreen) {
		never += ", fullscreen=()"
	}
	if !m.Can(extensions.CapClipboard) {
		never += ", clipboard-read=(), clipboard-write=()"
	}
	h.Set("Permissions-Policy", never)
	h.Set("Cache-Control", "no-store")
}

// projectHeaders are a project file's: a page of the project (a prototype that Design plays) runs in a sandbox
// of its own, loads only files of the extension's project folders (its inline scripts and styles too,
// as a mock-up's are), connects nowhere, and cannot reach the extension's page, its kit or the app. Its forms
// tell its scripts that they were sent, and send nothing.
// It has no frame-ancestors: its parent is the extension's page, whose origin is opaque and matches no
// source, so the 32-byte key alone guards who frames it, as it guards who loads it.
func projectHeaders(w http.ResponseWriter, r *http.Request, base string) {
	host := r.Host
	if host == "" {
		host = Host
	}
	folders := "http://" + host + base
	w.Header().Set("Content-Security-Policy", "sandbox allow-scripts allow-forms; default-src 'none'; script-src "+folders+" 'unsafe-inline'"+
		"; style-src "+folders+" 'unsafe-inline'; img-src "+folders+" data: blob:; font-src "+folders+" data:; media-src "+folders+" blob:"+
		"; connect-src 'none'; frame-src "+folders+"; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
	w.Header().Set("Connection-Allowlist", onlyTo(folders))
}

// onlyTo is a Connection-Allowlist: it holds a page, and any page made in it, to the addresses under base in all it
// does; "" is for none at all. The policy above names what a page loads and asks, and says nothing of other ways to get
// a word out: a call to another browser (WebRTC), which goes to any address, a connection made ahead, a name looked up.
// Chrome has this header from 152 on, the others do not: there a page goes without calls (watch.js, live.js), and
// dash/SECURITY-REVIEW.md says what stays open.
func onlyTo(base string) string {
	if base == "" {
		return "()"
	}
	return `("` + base + `*")`
}

// isExtensionRoute says whether the request is for the /ext/ routes.
func (s *Server) isExtensionRoute(r *http.Request) bool {
	return s.opts.Extensions != nil && strings.HasPrefix(r.URL.Path, "/ext/")
}

// fontName is a font the kit's stylesheet names: a bare .woff2 file name.
var fontName = regexp.MustCompile(`^[A-Za-z0-9-]{1,64}\.woff2$`)

// kitFont is one of the app's own fonts for the kit (./fonts/D-DINCondensed-Bold.woff2): the page's
// build keeps it in assets/ under a hashed name (D-DINCondensed-Bold-<hash>.woff2).
func (s *Server) kitFont(name string) (fs.File, error) {
	if s.opts.Static == nil || !fontName.MatchString(name) {
		return nil, fs.ErrNotExist
	}
	stem := strings.TrimSuffix(name, ".woff2")
	matches, err := fs.Glob(s.opts.Static, "assets/"+stem+"-*.woff2")
	if err != nil || len(matches) == 0 {
		return nil, fs.ErrNotExist
	}
	return s.opts.Static.Open(matches[0])
}
