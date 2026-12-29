// Package buildinfo says which forge the binary was built from and which build it is.
package buildinfo

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"os"
	"runtime/debug"
	"sync"
)

// ForgeVersion is the first line of forge's VERSION file at build time, set by the Makefile with
// -ldflags "-X github.com/Giamme/forge/dash/internal/buildinfo.ForgeVersion=...". A plain
// `go build` leaves it empty and Version reports "dev".
var ForgeVersion = ""

// Version is the forge version this binary was built from, or "dev".
func Version() string {
	if ForgeVersion == "" {
		return "dev"
	}
	return ForgeVersion
}

// Revision is the git commit the binary was built from and whether the tree had changes, as the Go
// toolchain recorded them. Empty when the build had no VCS information (a build outside a checkout).
func Revision() (revision string, modified bool) {
	info, ok := debug.ReadBuildInfo()
	if !ok {
		return "", false
	}
	for _, setting := range info.Settings {
		switch setting.Key {
		case "vcs.revision":
			revision = setting.Value
		case "vcs.modified":
			modified = setting.Value == "true"
		}
	}
	return revision, modified
}

// Describe is the one line --version prints.
func Describe() string {
	line := "forge-dash " + Version()
	if revision, modified := Revision(); revision != "" {
		if len(revision) > 12 {
			revision = revision[:12]
		}
		if modified {
			revision += "+changes"
		}
		line += " (commit " + revision + ")"
	}
	return line
}

var (
	buildOnce sync.Once
	buildID   string
)

// BuildID is the sha256 of this executable's bytes. The launcher records it with the server it starts
// and replaces a running server whose build differs, as `forge ui open` does for forge-ui's code.
// It is "unknown" when the executable cannot be read.
func BuildID() string {
	buildOnce.Do(func() {
		buildID = "unknown"
		path, err := os.Executable()
		if err != nil {
			return
		}
		file, err := os.Open(path)
		if err != nil {
			return
		}
		defer file.Close()
		digest := sha256.New()
		if _, err := io.Copy(digest, file); err != nil {
			return
		}
		buildID = hex.EncodeToString(digest.Sum(nil))
	})
	return buildID
}
