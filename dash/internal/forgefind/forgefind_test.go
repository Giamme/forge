package forgefind

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// fakeForge makes a folder that holds a forge of that version.
func fakeForge(t *testing.T, dir, version string) string {
	t.Helper()
	for name, body := range map[string]string{
		"forge":                   "#!/usr/bin/env bash\n",
		"VERSION":                 version + "\n",
		"ui/forge_ui/__init__.py": "",
		"bin/forge.js":            "",
	} {
		path := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(body), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

// resolved is dir with its symlinks resolved: PATH entries are followed to the real forge, and a
// temporary folder can sit behind a link (/var -> /private/var on macOS).
func resolved(t *testing.T, dir string) string {
	t.Helper()
	real, err := filepath.EvalSymlinks(dir)
	if err != nil {
		t.Fatal(err)
	}
	return real
}

func env(home, path string) Env {
	return Env{Path: path, Home: home, GOOS: runtime.GOOS}
}

func TestTheLaunchersForgeComesFirst(t *testing.T) {
	launcher := fakeForge(t, t.TempDir(), "0.25")
	onPath := fakeForge(t, t.TempDir(), "0.26")
	e := env(t.TempDir(), onPath)
	e.Hint = launcher
	got := Find(e)
	if got.State != Found || got.Root != launcher || got.Version != "0.25" || got.Source != FromLauncher {
		t.Fatalf("%+v", got)
	}
}

func TestForgeOnPath(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the Windows PATH layout has its own test")
	}
	checkout := fakeForge(t, t.TempDir(), "0.24")
	got := Find(env(t.TempDir(), checkout))
	if got.State != Found || got.Root != resolved(t, checkout) || got.Source != FromPath {
		t.Fatalf("a checkout on PATH: %+v", got)
	}

	// npm: <prefix>/bin/forge -> ../lib/node_modules/@giamme/forge/bin/forge.js
	prefix := t.TempDir()
	pkg := fakeForge(t, filepath.Join(prefix, "lib", "node_modules", "@giamme", "forge"), "0.24.1")
	bin := filepath.Join(prefix, "bin")
	os.MkdirAll(bin, 0o755)
	if err := os.Symlink(filepath.Join("..", "lib", "node_modules", "@giamme", "forge", "bin", "forge.js"), filepath.Join(bin, "forge")); err != nil {
		t.Fatal(err)
	}
	got = Find(env(t.TempDir(), bin))
	real, _ := filepath.EvalSymlinks(pkg)
	if got.State != Found || got.Root != real || got.Version != "0.24.1" {
		t.Fatalf("npm's link on PATH: %+v, want %s", got, real)
	}
}

func TestFoundrysForgeOnPathIsSkipped(t *testing.T) {
	foundry := t.TempDir()
	os.WriteFile(filepath.Join(foundry, "forge"), []byte("binary"), 0o755)
	os.WriteFile(filepath.Join(foundry, "forge.cmd"), []byte("binary"), 0o755)
	ours := fakeForge(t, t.TempDir(), "0.24")
	e := env(t.TempDir(), foundry+string(os.PathListSeparator)+ours)
	if runtime.GOOS == "windows" {
		os.WriteFile(filepath.Join(ours, "forge.cmd"), nil, 0o755)
	}
	got := Find(e)
	if got.State != Found || got.Root != resolved(t, ours) {
		t.Fatalf("%+v, want %s", got, ours)
	}
}

func TestForgeInAKnownFolder(t *testing.T) {
	home := t.TempDir()
	skill := fakeForge(t, filepath.Join(home, ".claude", "skills", "forge"), "0.24")
	got := Find(env(home, ""))
	if got.State != Found || got.Root != skill || got.Source != FromFolder {
		t.Fatalf("%+v", got)
	}
}

func TestTheNewestNvmNodeComesFirst(t *testing.T) {
	home := t.TempDir()
	for _, node := range []string{"v9.11.2", "v22.3.0", "v18.20.1"} {
		fakeForge(t, filepath.Join(home, ".nvm", "versions", "node", node, "lib", "node_modules", "@giamme", "forge"), "0.24")
	}
	got := Find(env(home, ""))
	if want := filepath.Join(home, ".nvm", "versions", "node", "v22.3.0", "lib", "node_modules", "@giamme", "forge"); got.Root != want {
		t.Fatalf("root %s, want %s", got.Root, want)
	}
}

func TestMissingForgeSaysWhereItLooked(t *testing.T) {
	home := t.TempDir()
	got := Find(env(home, t.TempDir()))
	if got.State != Missing || got.Root != "" || got.MinVersion != MinVersion {
		t.Fatalf("%+v", got)
	}
	if len(got.Searched) == 0 {
		t.Fatal("a missing forge must list where it looked")
	}
}

func TestAnOldForgeIsRefused(t *testing.T) {
	old := fakeForge(t, t.TempDir(), "0.23")
	e := env(t.TempDir(), "")
	e.Hint = old
	got := Find(e)
	if got.State != TooOld || got.Version != "0.23" || got.MinVersion != MinVersion || got.Root != old {
		t.Fatalf("%+v", got)
	}
}

func TestAFolderWithoutForgeUIIsNotForge(t *testing.T) {
	dir := fakeForge(t, t.TempDir(), "0.24")
	os.Remove(filepath.Join(dir, "ui", "forge_ui", "__init__.py"))
	if IsRoot(dir) {
		t.Fatal("a forge without forge-ui cannot run the data server")
	}
}

func TestCompareVersions(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want int
	}{
		{"0.24", "0.24", 0}, {"0.24.0", "0.24", 0}, {"0.24.1", "0.24", 1}, {"0.25", "0.24.9", 1},
		{"0.9", "0.24", -1}, {"1.0", "0.99", 1}, {"garbage", "0.24", -1},
	} {
		if got := CompareVersions(c.a, c.b); got != c.want {
			t.Errorf("CompareVersions(%q, %q) = %d, want %d", c.a, c.b, got, c.want)
		}
	}
}

func TestFindPythonFindsAUsableOne(t *testing.T) {
	python, err := FindPython(runtime.GOOS)
	if err != nil {
		t.Skip("no Python on this machine: ", err)
	}
	if CompareVersions(python.Version, MinPython) < 0 || !filepath.IsAbs(python.Command[0]) {
		t.Fatalf("%+v", python)
	}
}

// On Windows a Python up to 3.14 writes in the system's old alphabet unless it is told otherwise, and the path of one that a
// person called José installed for themselves came back broken: the app then had no data server.
func TestFindPythonReadsAnyLetterOfItsPath(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the stand-in for Python is a shell script")
	}
	stand := filepath.Join(t.TempDir(), "José 日本", "python3")
	if err := os.MkdirAll(filepath.Dir(stand), 0o755); err != nil {
		t.Fatal(err)
	}
	script := "#!/bin/sh\ncase \"$*\" in \"-X utf8 \"*) printf '3.12.1\\n%s\\n' \"$0\" ;; *) printf '3.12.1\\nJos\\351' ;; esac\n"
	if err := os.WriteFile(stand, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	saved := LookPath
	defer func() { LookPath = saved }()
	LookPath = func(string) (string, error) { return stand, nil }
	python, err := FindPython("linux")
	if err != nil || len(python.Command) != 1 || python.Command[0] != stand {
		t.Fatalf("%q, %v", python.Command, err)
	}
}

func TestFindPythonWithoutPython(t *testing.T) {
	saved := LookPath
	defer func() { LookPath = saved }()
	LookPath = func(string) (string, error) { return "", os.ErrNotExist }
	if _, err := FindPython(runtime.GOOS); err != ErrNoPython {
		t.Fatalf("err = %v", err)
	}
}
