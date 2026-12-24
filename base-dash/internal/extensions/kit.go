package extensions

import (
	"embed"
	"io/fs"
)

//go:embed kit
var kitFiles embed.FS

// Kit is the kit every extension's frame gets at /ext/<id>/<key>/~kit/: forge-kit.js and forge-kit.css.
var Kit, _ = fs.Sub(kitFiles, "kit")

// FileTypes are the files the /ext/ routes serve, by extension, with their content type. Anything else
// is not served, so a folder's stray files stay where they are.
var FileTypes = map[string]string{
	".html":  "text/html; charset=utf-8",
	".js":    "text/javascript; charset=utf-8",
	".mjs":   "text/javascript; charset=utf-8",
	".css":   "text/css; charset=utf-8",
	".json":  "application/json",
	".map":   "application/json",
	".txt":   "text/plain; charset=utf-8",
	".md":    "text/markdown; charset=utf-8",
	".svg":   "image/svg+xml",
	".png":   "image/png",
	".jpg":   "image/jpeg",
	".jpeg":  "image/jpeg",
	".gif":   "image/gif",
	".webp":  "image/webp",
	".avif":  "image/avif",
	".ico":   "image/x-icon",
	".woff2": "font/woff2",
	".woff":  "font/woff",
	".ttf":   "font/ttf",
	".otf":   "font/otf",
	// What a page with a scene, a sound or a program of its own loads (Contract 6). A .wasm runs only in
	// an extension with the capability wasm.
	".wasm": "application/wasm",
	".glb":  "model/gltf-binary",
	".gltf": "model/gltf+json",
	".bin":  "application/octet-stream",
	".obj":  "text/plain; charset=utf-8",
	".mtl":  "text/plain; charset=utf-8",
	".ktx2": "image/ktx2",
	".hdr":  "image/vnd.radiance",
	".exr":  "image/x-exr",
	".mp3":  "audio/mpeg",
	".ogg":  "audio/ogg",
	".wav":  "audio/wav",
	".m4a":  "audio/mp4",
	".vtt":  "text/vtt; charset=utf-8",
	".srt":  "application/x-subrip; charset=utf-8",
	".mp4":  "video/mp4",
	".webm": "video/webm",
	".csv":  "text/csv; charset=utf-8",
	".pdf":  "application/pdf",
}
