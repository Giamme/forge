package server

import (
	"io/fs"
	"net/http"
	"os"
	"path"
	"regexp"
	"strings"

	"github.com/Giamme/forge/dash/internal/extensions"
)

// The extensions' files (Contract 2 of the extensions plan):
//
//	GET /ext/<id>/<key>/<path>        a file of the extension, while it is on
//	GET /ext/<id>/<key>/~kit/<file>   the app's kit for extension pages
//	GET /ext/<id>/<key>/~project/<folder>/<path>
//	                                  a file of a folder the extension lists in permissions.folders, in
//	                                  the project the app's page last gave its calls (X20)
//
// The key is the extension's frame key (extensions.Manager.Frame): 32 random bytes, new at each start,
// one per extension. It opens that extension's files and the kit, by GET, and nothing else; it is not
// the token and opens no /app/ or /api/ route. These routes skip the token, since a sandboxed frame
// sends no cookie, and keep the Host check. Anything wrong (another extension's key, a path out of the
// folder, a link out of it, a file type not served, an extension turned off) answers 404 alike.
//
// Their answers carry their own headers in place of the app's: the page runs sandboxed even when its
// address is opened in a tab, loads scripts, styles and images only from its own folder, connects
// nowhere else, and may be framed only by the app's own page.
func (s *Server) serveExtension(w http.ResponseWriter, r *http.Request) {
	extensionHeaders(w, r, "")
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	id, rest, _ := strings.Cut(strings.TrimPrefix(r.URL.Path, "/ext/"), "/")
	key, name, _ := strings.Cut(rest, "/")
	e, ok := s.opts.Extensions.Frame(id, key)
	if !ok || !servable(name) {
		http.NotFound(w, r)
		return
	}
	extensionHeaders(w, r, "/ext/"+id+"/"+key+"/")
	var file fs.File
	var err error
	switch {
	case strings.HasPrefix(name, "~kit/fonts/"):
		file, err = s.kitFont(strings.TrimPrefix(name, "~kit/fonts/"))
	case strings.HasPrefix(name, "~kit/"):
		file, err = extensions.Kit.Open(strings.TrimPrefix(name, "~kit/"))
	case strings.HasPrefix(name, "~project/"):
		// A file of a folder the extension lists, in the project the page last gave its calls.
		file, err = s.opts.Extensions.ProjectFile(e, strings.TrimPrefix(name, "~project/"))
	case strings.HasPrefix(name, "~"):
		err = fs.ErrNotExist
	case e.Dir != "":
		var real string
		if real, err = extensions.Inside(e.Dir, name); err == nil {
			file, err = os.Open(real)
		}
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
	w.Header().Set("Content-Type", extensions.FileTypes[strings.ToLower(path.Ext(name))])
	http.ServeContent(w, r, "", info.ModTime(), reader)
}

// servable says whether name is a path the /ext/ routes may serve: clean, inside the folder, no dot
// files, and a file type of extensions.FileTypes.
func servable(name string) bool {
	if name == "" || !fs.ValidPath(name) || strings.Contains(name, `\`) {
		return false
	}
	for _, segment := range strings.Split(name, "/") {
		if strings.HasPrefix(segment, ".") {
			return false
		}
	}
	_, ok := extensions.FileTypes[strings.ToLower(path.Ext(name))]
	return ok
}

// extensionHeaders set the /ext/ routes' headers. base is the extension's folder address, the only
// place its page may load from and connect to; "" while the request is not yet known to be one.
func extensionHeaders(w http.ResponseWriter, r *http.Request, base string) {
	h := w.Header()
	for _, name := range []string{"X-Frame-Options", "Cross-Origin-Opener-Policy", "Content-Security-Policy"} {
		h.Del(name)
	}
	host := r.Host
	if host == "" {
		host = Host
	}
	origin := "http://" + host
	self := "'none'"
	if base != "" {
		self = origin + base
	}
	h.Set("Content-Security-Policy", "sandbox allow-scripts allow-forms; default-src 'none'; script-src "+self+
		"; style-src "+self+" 'unsafe-inline'; img-src "+self+" data: blob:; font-src "+self+"; media-src "+self+" blob:"+
		"; connect-src "+self+"; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"+
		"; frame-ancestors "+origin)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	// The frame's origin is opaque, so its own files are another origin's to it: a module script needs
	// CORS, and the app's same-origin resource policy would block them.
	h.Set("Access-Control-Allow-Origin", "*")
	h.Set("Cross-Origin-Resource-Policy", "cross-origin")
	h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), "+
		"bluetooth=(), display-capture=(), fullscreen=(), clipboard-read=(), clipboard-write=()")
	h.Set("Cache-Control", "no-store")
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
