// Package skills holds the skills for an AI agent that works with the app from a session of its own: how a theme
// and an extension are made, and how to work with Design, Architecture and SVG Studio. The app writes the
// extension skill into each extension it starts (New extension), so the agent it opens there has it at hand.
package skills

import (
	"embed"
	"io/fs"
)

//go:embed forge-extension forge-design-board
var files embed.FS

// Extension is the forge-extension skill: SKILL.md, its worked examples, and references/ with what an app,
// its tools and chats, its pieces and its models need, a page each, read when the work comes to them.
func Extension() fs.FS {
	sub, err := fs.Sub(files, "forge-extension")
	if err != nil {
		panic(err)
	}
	return sub
}

// DesignBoard is the forge-design-board skill: how an agent draws, checks, sees and fixes the frames of
// a design board, and works through the notes pinned on them.
func DesignBoard() fs.FS {
	sub, err := fs.Sub(files, "forge-design-board")
	if err != nil {
		panic(err)
	}
	return sub
}
