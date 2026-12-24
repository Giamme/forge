// Package web holds the built front end, embedded in the binary. `npm run build` writes it to dist/;
// a binary built before that serves a page that says how to build it (see the server's static handler).
package web

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var dist embed.FS

// Files is the built page, rooted at dist/.
func Files() fs.FS {
	files, err := fs.Sub(dist, "dist")
	if err != nil {
		return nil
	}
	return files
}
