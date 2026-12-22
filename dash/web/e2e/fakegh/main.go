// A stand-in gh for the extensions' end-to-end pass and the lab: it answers as gh does from an invented
// repository (world.mjs, shop.mjs), which a changing command changes, and it reaches no network. The program is
// a shell around that: it unpacks the scripts beside itself and runs them with node. gh-mode beside it makes gh
// fail, signed-out for one, and gh-calls.log keeps the commands that changed something.
package main

import (
	"crypto/sha256"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
)

//go:embed *.mjs diffs flows pictures
var scripts embed.FS

func main() {
	self, err := os.Executable()
	if err != nil {
		os.Exit(2)
	}
	here := filepath.Dir(self)
	code, err := world(here, os.Args[1:])
	if err != nil {
		fmt.Fprintln(os.Stderr, "the stand-in gh:", err)
	}
	os.Exit(code)
}

// world hands a command to cli.mjs.
func world(here string, args []string) (int, error) {
	folder, err := unpack(here)
	if err != nil {
		return 2, err
	}
	cmd := exec.Command("node", append([]string{filepath.Join(folder, "cli.mjs"), here}, args...)...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	err = cmd.Run()
	var ended *exec.ExitError
	if errors.As(err, &ended) {
		return ended.ExitCode(), nil
	}
	if err != nil {
		return 2, err
	}
	return 0, nil
}

// unpack writes the scripts to a folder beside the program, once: several commands run at the same time.
func unpack(here string) (string, error) {
	sum := sha256.New()
	files := map[string][]byte{}
	err := fs.WalkDir(scripts, ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, err := scripts.ReadFile(path)
		files[path] = data
		fmt.Fprintf(sum, "%s %d\n%s", path, len(data), data)
		return err
	})
	if err != nil {
		return "", err
	}
	folder := filepath.Join(here, fmt.Sprintf("gh-scripts-%x", sum.Sum(nil)[:6]))
	if _, err := os.Stat(folder); err == nil {
		return folder, nil
	}
	draft, err := os.MkdirTemp(here, "gh-scripts-")
	if err != nil {
		return "", err
	}
	for path, data := range files {
		to := filepath.Join(draft, filepath.FromSlash(path))
		if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
			return "", err
		}
		if err := os.WriteFile(to, data, 0o600); err != nil {
			return "", err
		}
	}
	if err := os.Rename(draft, folder); err != nil {
		_ = os.RemoveAll(draft) // another command was first
	}
	_, err = os.Stat(folder)
	return folder, err
}
