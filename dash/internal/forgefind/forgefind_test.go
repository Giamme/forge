package forgefind

import (
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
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

// Of a user named node, as in the containers that Node gives out, whose home folder is /home/node.
func TestTheNewestNodeIsFoundInAnyHome(t *testing.T) {
	for _, name := range []string{"node", "Zoë's [work] (2) *"} {
		if runtime.GOOS == "windows" && strings.ContainsAny(name, "*") {
			continue
		}
		home := filepath.Join(t.TempDir(), name)
		var want []string
		for _, version := range []string{"v22.3.0", "v18.20.1", "v9.11.2"} {
			node := filepath.Join(home, ".nvm", "versions", "node", version)
			if err := os.MkdirAll(node, 0o755); err != nil {
				t.Fatal(err)
			}
			want = append(want, node)
		}
		if got := NvmNodes(home); !slices.Equal(got, want) {
			t.Errorf("in %s: %q, want %q", home, got, want)
		}
	}
	if got := NvmNodes(t.TempDir()); len(got) != 0 {
		t.Errorf("without nvm: %q", got)
	}
}

// What the package managers put on PATH, word for word where it names forge: npm's cmd-shim for Windows, pnpm 9 and pnpm 12.
func TestWhichForgeAProgramOnPathStarts(t *testing.T) {
	prefix := t.TempDir()
	kept := filepath.Join("node_modules", "@giamme", "forge")
	root, other := fakeForge(t, filepath.Join(prefix, kept), "0.50"), fakeForge(t, filepath.Join(prefix, "lib", kept), "0.50")
	put := func(name, text string) string {
		t.Helper()
		file := filepath.Join(prefix, name)
		if err := os.WriteFile(file, []byte(text), 0o755); err != nil {
			t.Fatal(err)
		}
		return file
	}
	for _, tc := range []struct {
		name, program string
		here, there   bool
	}{
		{"the forge's own script", filepath.Join(root, "forge"), true, false},
		{"npm on Windows", put("forge.cmd", "endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  \"%dp0%\\node_modules\\@giamme\\forge\\bin\\forge.js\" %*\r\n"), true, false},
		{"npm 6 on Windows", put("forge6.cmd", "@\"%~dp0\\node.exe\"  \"%~dp0\\node_modules\\@giamme\\forge\\bin\\forge.js\" %*\r\n"), true, false},
		{"pnpm 9", put("forge9", "#!/bin/sh\n  exec node  \"$basedir/lib/node_modules/@giamme/forge/bin/forge.js\" \"$@\"\n"), false, true},
		{"pnpm 12", put("forge12", "#!/bin/sh\n  exec node  \"$basedir_abs\"/'lib/forge.js' \"$@\"\n# cmd-shim-target="+filepath.Join(root, "bin", "forge.js")+"\n"), true, false},
		{"another forge", put("foundry", "\x7fELF and more of a program"), false, false},
		{"another forge of npm's", put("atlassian.cmd", "\"%_prog%\"  \"%dp0%\\node_modules\\@forge\\cli\\out\\bin\\cli.js\" %*\r\n"), false, false},
		{"none", filepath.Join(prefix, "gone"), false, false},
	} {
		if here, there := Starts(tc.program, root), Starts(tc.program, other); here != tc.here || there != tc.there {
			t.Errorf("%s: starts the one %v, the other %v", tc.name, here, there)
		}
	}
	link := filepath.Join(prefix, "linked")
	if err := os.Symlink(filepath.Join(kept, "bin", "forge.js"), link); err != nil {
		t.Skip(err)
	}
	if !Starts(link, root) || Starts(link, other) {
		t.Error("npm's link is not taken for the forge that it starts")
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

// Python's own site offers its install manager for Windows, whose commands are aliases in the folder WindowsApps, as those of a
// Python from the Store are. The app passed that folder over: started from its icon, it said that there is no Python.
func TestFindPythonTakesTheInstallManagersCommands(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the stand-ins for Python are shell scripts")
	}
	root := t.TempDir()
	apps := filepath.Join(root, "AppData", "Local", "Microsoft", "WindowsApps")
	stand := func(folder, name, script string) string {
		at := filepath.Join(folder, name)
		if err := os.MkdirAll(folder, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(at, []byte("#!/bin/sh\n"+script), 0o755); err != nil {
			t.Fatal(err)
		}
		return at
	}
	python := func(version, own string) string {
		return "printf '" + version + "\\n%s\\n' '" + own + "'\n"
	}
	manager := stand(apps, "py", "[ \"$PYTHON_MANAGER_AUTOMATIC_INSTALL\" = false ] || exit 1\n"+
		python("3.14.1", filepath.Join(root, "pythoncore-3.14-64", "python.exe")))
	store := stand(apps, "python3", "echo 'Python was not found; run without arguments to install from the Microsoft Store' >&2\nexit 49\n")
	classic := stand(filepath.Join(root, "Python312"), "python", python("3.12.9", filepath.Join(root, "Python312", "python.exe")))
	saved := LookPath
	defer func() { LookPath = saved }()
	for name, c := range map[string]struct {
		commands map[string]string
		version  string
	}{
		"the install manager's":              {map[string]string{"py": manager, "python3": store, "python": store}, "3.14.1"},
		"one of its own first":               {map[string]string{"py": manager, "python3": store, "python": classic}, "3.12.9"},
		"only the names that lead to a shop": {map[string]string{"python3": store, "python": store}, ""},
	} {
		LookPath = func(name string) (string, error) {
			if at := c.commands[name]; at != "" {
				return at, nil
			}
			return "", os.ErrNotExist
		}
		found, err := FindPython("windows")
		if c.version == "" {
			if err != ErrNoPython {
				t.Errorf("%s: %+v, %v", name, found, err)
			}
			continue
		}
		if err != nil || found.Version != c.version || len(found.Command) != 1 || !strings.HasSuffix(found.Command[0], "python.exe") {
			t.Errorf("%s: %+v, %v", name, found, err)
		}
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
