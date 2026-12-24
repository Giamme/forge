package extensions

import (
	"embed"
	"io/fs"
)

// The extensions built into the app, one folder each under builtin/. Like any other they are off until
// the user accepts their card.
//
//go:embed all:builtin
var builtinFiles embed.FS

// BuiltInFS is the built-in extensions, for Options.BuiltIn.
func BuiltInFS() fs.FS {
	sub, err := fs.Sub(builtinFiles, "builtin")
	if err != nil {
		panic(err)
	}
	return sub
}
