// Package skills holds the skills that walk an AI agent through making something for the app: the
// forge-theme skill and the forge-extension skill. The app writes the extension skill into each
// extension it starts (New extension), so the agent it opens there has it at hand.
package skills

import (
	"embed"
	"io/fs"
)

//go:embed forge-extension
var files embed.FS

// Extension is the forge-extension skill: SKILL.md and its worked examples.
func Extension() fs.FS {
	sub, err := fs.Sub(files, "forge-extension")
	if err != nil {
		panic(err)
	}
	return sub
}
