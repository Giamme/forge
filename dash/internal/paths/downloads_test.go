package paths

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestDownloadsDirFollowsUserDirs(t *testing.T) {
	if runtime.GOOS == "darwin" || runtime.GOOS == "windows" {
		t.Skip("user-dirs.dirs is the XDG desktops'")
	}
	home := t.TempDir()
	config := filepath.Join(home, "config")
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", config)
	t.Setenv("XDG_DOWNLOAD_DIR", "")
	if got, _ := DownloadsDir(); got != filepath.Join(home, "Downloads") {
		t.Errorf("no user-dirs.dirs: %s", got)
	}
	if err := os.MkdirAll(config, 0o700); err != nil {
		t.Fatal(err)
	}
	dirs := "# written by xdg-user-dirs-update\nXDG_DESKTOP_DIR=\"$HOME/Desktop\"\nXDG_DOWNLOAD_DIR=\"$HOME/Téléchargements\"\n"
	if err := os.WriteFile(filepath.Join(config, "user-dirs.dirs"), []byte(dirs), 0o600); err != nil {
		t.Fatal(err)
	}
	if got, _ := DownloadsDir(); got != filepath.Join(home, "Téléchargements") {
		t.Errorf("user-dirs.dirs: %s", got)
	}
	t.Setenv("XDG_DOWNLOAD_DIR", "/srv/drop")
	if got, _ := DownloadsDir(); got != "/srv/drop" {
		t.Errorf("the environment: %s", got)
	}
	t.Setenv("XDG_DOWNLOAD_DIR", "relative/dir")
	if got, _ := DownloadsDir(); got != filepath.Join(home, "Téléchargements") {
		t.Errorf("a relative value is ignored: %s", got)
	}
}
