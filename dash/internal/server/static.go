package server

import (
	"bytes"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"net/http/httputil"
	"net/url"
	"path"
	"strings"
	"time"
)

// staticHandler serves the built page from files: a file when it exists, index.html for any other app
// path (the page routes itself), and a 404 for a missing file that has an extension. Files under
// assets/ carry a content hash in their names, so the browser may keep them.
func staticHandler(files fs.FS) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
			return
		}
		name := cleanPath(r.URL.Path)
		data, err := readFile(files, name)
		if err != nil {
			if name != "" && path.Ext(name) != "" {
				writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
				return
			}
			name = "index.html"
			data, err = readFile(files, name)
		}
		if err != nil {
			// A binary built without the front end: say how to build it.
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(notBuiltPage))
			return
		}
		if strings.HasPrefix(name, "assets/") {
			w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
		}
		kind := mime.TypeByExtension(path.Ext(name))
		if kind == "" {
			kind = http.DetectContentType(data)
		}
		w.Header().Set("Content-Type", kind)
		http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(data))
	})
}

func readFile(files fs.FS, name string) ([]byte, error) {
	if files == nil || name == "" {
		return nil, fs.ErrNotExist
	}
	info, err := fs.Stat(files, name)
	if err != nil {
		return nil, err
	}
	if info.IsDir() {
		return nil, fs.ErrNotExist
	}
	return fs.ReadFile(files, name)
}

const notBuiltPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>forge dashboard</title>
<style>body{margin:0;background:#0d110f;color:#bac3bd;font:15px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh}
main{max-width:34rem;padding:2rem}h1{color:#f1f3ef;font-size:18px;margin:0 0 .5rem}code{font-family:ui-monospace,monospace;color:#ece8d9}</style>
</head><body><main><h1>The page is not built into this binary</h1>
<p>This forge-dash was built without its front end. Build both with <code>make -C dash</code> in a forge
checkout (it needs Go and Node), then run <code>forge dash open</code> again.</p></main></body></html>`

// devProxy sends the page's requests, the dev server's own websocket included, to Vite, which serves
// the source with hot reload. Only for development: `forge-dash serve --dev http://127.0.0.1:5173`.
func devProxy(target *url.URL, logger *log.Logger) http.Handler {
	return &httputil.ReverseProxy{
		Rewrite: func(out *httputil.ProxyRequest) {
			out.SetURL(target)
			out.Out.Header.Del("Cookie")
			out.Out.Header.Del(TokenHeader)
		},
		ModifyResponse: func(response *http.Response) error {
			response.Header.Del("Content-Security-Policy")
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			logger.Printf("dev server: %v", err)
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": "the Vite dev server did not answer: is `npm run dev` running?"})
		},
	}
}
