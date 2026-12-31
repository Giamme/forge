// Package skills holds the skills for an AI agent that makes something for the app: a theme, or an extension. The app writes
// the extension skill into each extension it starts (New extension), so the agent it opens there has it at hand. How to work
// with an extension is for the extension's own skill to say, in its folder (its manifest's `skills`).
package skills

import (
	"embed"
	"io/fs"
)

//go:embed forge-extension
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
