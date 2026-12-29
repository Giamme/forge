package launcher

import (
	"bufio"
	"context"
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// errNoRun says that nothing about a folder is a run's.
var errNoRun = errors.New("not a forge run (no tasks.tsv, and no prompt.md with repo)")

// RunInfo checks that dir is a forge run dir, as `forge ui open DIR` checks it, and returns its
// repository (the first line of dir/repo) and its run key. A plan run has tasks.tsv; a solo run has
// prompt.md and repo.
func RunInfo(dir string) (repo, key string, err error) {
	real, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return "", "", err
	}
	if real, err = filepath.Abs(real); err != nil {
		return "", "", err
	}
	plan := isFile(filepath.Join(real, "tasks.tsv"))
	marker := filepath.Join(real, "repo")
	solo := isFile(filepath.Join(real, "prompt.md")) && exists(marker)
	if !plan && !solo {
		return "", "", errNoRun
	}
	file, err := openRegular(marker, os.O_RDONLY)
	if err != nil {
		return "", "", fmt.Errorf("%s is not a regular file", marker)
	}
	defer file.Close()
	line, _ := bufio.NewReader(file).ReadString('\n')
	repo = strings.TrimSpace(line)
	if repo == "" {
		return "", "", fmt.Errorf("%s is empty", marker)
	}
	if strings.ContainsRune(repo, 0) {
		return "", "", fmt.Errorf("%s does not hold a path", marker)
	}
	return repo, RunKey(real), nil
}

// RunKey is forge-ui's key for a run dir (ui/forge_ui/reader.py run_key): the first 12 hex digits of the
// sha1 of its real path.
func RunKey(realPath string) string {
	sum := sha1.Sum([]byte(realPath))
	return hex.EncodeToString(sum[:])[:12]
}

func isFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular()
}

func exists(path string) bool {
	_, err := os.Lstat(path)
	return err == nil
}

// Register records dir in forge's run registry with forge's own script, so the data server lists it
// (scripts/forge_registry.py register; it never fails and never blocks long). Best effort.
func Register(python []string, forgeRoot, dir string) {
	if len(python) == 0 || forgeRoot == "" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	args := append(append([]string{}, python[1:]...), "-X", "utf8", "-I", filepath.Join(forgeRoot, "scripts", "forge_registry.py"), "register", dir)
	cmd := exec.CommandContext(ctx, python[0], args...)
	_ = cmd.Run()
}
