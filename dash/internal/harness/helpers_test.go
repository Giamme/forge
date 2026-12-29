package harness

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// catalogue is the catalogue built into the app.
func catalogue(t *testing.T) *Catalogue {
	t.Helper()
	cat, err := LoadCatalogue()
	if err != nil {
		t.Fatal(err)
	}
	return cat
}

// unixOnly skips a test that lays out a Unix machine: programs told by their exec bit, symbolic links.
func unixOnly(t *testing.T) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("a Unix layout: programs are told by their exec bit, and installers link them")
	}
}

// write writes a file, its folders made.
func write(t *testing.T, path, content string, mode os.FileMode) string {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), mode); err != nil {
		t.Fatal(err)
	}
	return path
}

// file writes a plain file.
func file(t *testing.T, path, content string) string {
	t.Helper()
	return write(t, path, content, 0o644)
}

// program writes a program that prints out: a shell script.
func program(t *testing.T, path, out string) string {
	t.Helper()
	return write(t, path, "#!/bin/sh\necho '"+out+"'\n", 0o755)
}

// link makes a symbolic link at path to target, its folders made.
func link(t *testing.T, target, path string) string {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, path); err != nil {
		t.Fatal(err)
	}
	return path
}

// resolved is a path with its links resolved (macOS's temporary folders sit behind /private).
func resolved(t *testing.T, path string) string {
	t.Helper()
	real, err := filepath.EvalSymlinks(path)
	if err != nil {
		t.Fatal(err)
	}
	return real
}

// pathList is a PATH of these folders.
func pathList(dirs ...string) string {
	return strings.Join(dirs, string(os.PathListSeparator))
}

// environment is a Getenv of these variables.
func environment(vars map[string]string) func(string) string {
	return func(key string) string { return vars[key] }
}

// versions is a Version that answers what each binary (by its file name) prints, without running it.
func versions(out map[string]string) func(context.Context, string) (string, error) {
	return func(_ context.Context, path string) (string, error) {
		name := strings.TrimSuffix(filepath.Base(path), filepath.Ext(path))
		return out[name], nil
	}
}

// harnessIn is one harness of a scan.
func harnessIn(t *testing.T, scan Scan, id string) Found {
	t.Helper()
	for _, f := range scan.Harnesses {
		if f.ID == id {
			return f
		}
	}
	t.Fatalf("the scan has no %s", id)
	return Found{}
}

// channelName is the name the catalogue gives a harness's channel on a system.
func channelName(t *testing.T, cat *Catalogue, id, channel, goos string) string {
	t.Helper()
	entry, _ := cat.Entry(id)
	ch, ok := entry.Channel(channel, goos)
	if !ok {
		t.Fatalf("%s has no channel %s on %s", id, channel, goos)
	}
	return ch.Name
}

// repoRoot is forge's checkout, three folders up from this package.
func repoRoot(t *testing.T) string {
	t.Helper()
	root, err := filepath.Abs(filepath.Join("..", "..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, "scripts", "forge-dispatch.sh")); err != nil {
		t.Skipf("forge's checkout is not at %s", root)
	}
	return root
}
