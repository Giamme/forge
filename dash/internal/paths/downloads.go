package paths

import (
	"bufio"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// DownloadsDir is the user's Downloads folder, where the app saves a file it hands the user in its
// desktop window: Windows' own (downloadsKnownFolder), XDG_DOWNLOAD_DIR on Linux (the environment,
// else user-dirs.dirs, as xdg-user-dir reads it), else ~/Downloads.
func DownloadsDir() (string, error) {
	if runtime.GOOS == "windows" {
		if dir, err := downloadsKnownFolder(); err == nil && dir != "" {
			return dir, nil
		}
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	if runtime.GOOS != "darwin" && runtime.GOOS != "windows" {
		if dir := xdgDownloadDir(home); dir != "" {
			return dir, nil
		}
	}
	return filepath.Join(home, "Downloads"), nil
}

// xdgDownloadDir is XDG_DOWNLOAD_DIR from the environment or from user-dirs.dirs, whose lines read
// XDG_DOWNLOAD_DIR="$HOME/Downloads"; empty when neither names an absolute folder.
func xdgDownloadDir(home string) string {
	expand := func(value string) string {
		value = strings.Trim(strings.TrimSpace(value), `"`)
		if rest, ok := strings.CutPrefix(value, "$HOME"); ok {
			value = home + rest
		}
		if !filepath.IsAbs(value) {
			return ""
		}
		return filepath.Clean(value)
	}
	if dir := expand(os.Getenv("XDG_DOWNLOAD_DIR")); dir != "" {
		return dir
	}
	config, err := xdg("XDG_CONFIG_HOME", ".config")
	if err != nil {
		return ""
	}
	file, err := os.Open(filepath.Join(config, "user-dirs.dirs"))
	if err != nil {
		return ""
	}
	defer file.Close()
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		if value, ok := strings.CutPrefix(strings.TrimSpace(scanner.Text()), "XDG_DOWNLOAD_DIR="); ok {
			return expand(value)
		}
	}
	return ""
}
