package browser

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
	"time"
)

// fake is a computer with the files, commands and variables a test gives it; Start records what it
// was asked to start.
type fake struct {
	files    map[string]bool
	commands map[string]string // command -> path
	links    map[string]string // path -> where it leads
	vars     map[string]string
	mime     string // xdg-mime's answer for web pages
	started  [][]string
}

func (f *fake) machine(goos, home string) Machine {
	return Machine{
		OS:     goos,
		Home:   home,
		Getenv: func(name string) string { return f.vars[name] },
		Exists: func(path string) bool { return f.files[path] },
		LookPath: func(command string) (string, error) {
			if path, ok := f.commands[command]; ok {
				return path, nil
			}
			return "", errors.New("not found")
		},
		Resolve: func(path string) (string, error) {
			if to, ok := f.links[path]; ok {
				return to, nil
			}
			return path, nil
		},
		Query: func(name string, args ...string) (string, error) {
			if name == "xdg-mime" && f.mime != "" {
				return f.mime + "\n", nil
			}
			return "", errors.New("no answer")
		},
		Start: func(argv []string, _ bool) error {
			f.started = append(f.started, argv)
			return nil
		},
	}
}

func files(paths ...string) map[string]bool {
	set := map[string]bool{}
	for _, path := range paths {
		set[path] = true
	}
	return set
}

func TestFindsChromeEdgeBraveOrChromiumWhereEachInstalls(t *testing.T) {
	mac := func(dir, bundle string) string { return filepath.Join(dir, bundle+".app", "Contents", "MacOS", bundle) }
	programFiles, x86, local := `C:\Program Files`, `C:\Program Files (x86)`, `C:\Users\ada\AppData\Local`
	windowsVars := map[string]string{"ProgramFiles": programFiles, "ProgramFiles(x86)": x86, "LOCALAPPDATA": local}
	edge := filepath.Join(x86, "Microsoft", "Edge", "Application", "msedge.exe")
	chrome := filepath.Join(local, "Google", "Chrome", "Application", "chrome.exe")
	cases := []struct {
		name     string
		goos     string
		f        fake
		want     *Chromium
		wantNone bool
	}{
		{"macOS: Chrome first, in either Applications folder", "darwin",
			fake{files: files(mac("/Applications", "Microsoft Edge"), mac("/Users/ada/Applications", "Google Chrome"))},
			&Chromium{Name: "Google Chrome", Path: filepath.Join("/Users/ada/Applications", "Google Chrome.app")}, false},
		{"macOS: Brave", "darwin", fake{files: files(mac("/Applications", "Brave Browser"))},
			&Chromium{Name: "Brave", Path: filepath.Join("/Applications", "Brave Browser.app")}, false},
		{"macOS: only Safari", "darwin", fake{files: files(mac("/Applications", "Safari"))}, nil, true},
		{"Windows: Edge, which every Windows has", "windows", fake{files: files(edge), vars: windowsVars},
			&Chromium{Name: "Microsoft Edge", Path: edge}, false},
		{"Windows: Chrome for this user before Edge", "windows", fake{files: files(edge, chrome), vars: windowsVars},
			&Chromium{Name: "Google Chrome", Path: chrome}, false},
		{"Linux: Chrome before the Chromium snap", "linux",
			fake{commands: map[string]string{"chromium": "/snap/bin/chromium", "google-chrome": "/usr/bin/google-chrome"}},
			&Chromium{Name: "Google Chrome", Path: "/usr/bin/google-chrome"}, false},
		{"Linux: the Chromium snap, when it is the only one", "linux",
			fake{commands: map[string]string{"chromium": "/snap/bin/chromium"}, links: map[string]string{"/snap/bin/chromium": "/usr/bin/snap"}},
			&Chromium{Name: "Chromium", Path: "/snap/bin/chromium", Snap: "chromium"}, false},
		{"Linux: Ubuntu's chromium-browser starts the snap", "linux",
			fake{commands: map[string]string{"chromium-browser": "/usr/bin/chromium-browser"}, files: files("/snap/bin/chromium")},
			&Chromium{Name: "Chromium", Path: "/usr/bin/chromium-browser", Snap: "chromium"}, false},
		{"Linux: Debian's Chromium is no snap", "linux",
			fake{commands: map[string]string{"chromium": "/usr/bin/chromium"}},
			&Chromium{Name: "Chromium", Path: "/usr/bin/chromium"}, false},
		{"Linux: only Firefox", "linux", fake{commands: map[string]string{"firefox": "/usr/bin/firefox"}}, nil, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			found, err := c.f.machine(c.goos, "/Users/ada").FindChromium()
			if err != nil {
				t.Fatal(err)
			}
			if c.wantNone {
				if found != nil {
					t.Fatalf("found %+v, want none", found)
				}
				return
			}
			if !reflect.DeepEqual(found, c.want) {
				t.Fatalf("found %+v, want %+v", found, c.want)
			}
		})
	}
}

func TestTheVariableNamesTheBrowser(t *testing.T) {
	f := fake{vars: map[string]string{ChromeVariable: "vivaldi"}, commands: map[string]string{"vivaldi": "/usr/bin/vivaldi", "google-chrome": "/usr/bin/google-chrome"}}
	found, err := f.machine("linux", "/home/ada").FindChromium()
	if err != nil || found == nil || found.Path != "/usr/bin/vivaldi" || found.Name != "vivaldi" {
		t.Fatalf("found %+v, %v; want vivaldi", found, err)
	}
	f = fake{vars: map[string]string{ChromeVariable: "/Applications/Vivaldi.app"}, files: files("/Applications/Vivaldi.app")}
	found, err = f.machine("darwin", "/Users/ada").FindChromium()
	if err != nil || found == nil || found.Path != "/Applications/Vivaldi.app" || found.Name != "Vivaldi" {
		t.Fatalf("found %+v, %v; want the Vivaldi app", found, err)
	}
	f = fake{vars: map[string]string{ChromeVariable: "/opt/nothing/chrome"}, commands: map[string]string{"google-chrome": "/usr/bin/google-chrome"}}
	if found, err = f.machine("linux", "/home/ada").FindChromium(); !errors.Is(err, ErrNoChrome) || found != nil {
		t.Fatalf("found %+v, %v; want ErrNoChrome, not another browser", found, err)
	}
}

func TestTheWindowIsTheAppsOwnWithAProfileOfItsOwn(t *testing.T) {
	state := t.TempDir()
	const link = "http://127.0.0.1:8766/?token=secret-token-value#/runs/0123456789ab"
	var f fake
	m := f.machine("linux", "/home/ada")
	m.Exists = func(path string) bool { _, err := os.Stat(path); return err == nil }
	if err := m.Window(&Chromium{Name: "Google Chrome", Path: "/usr/bin/google-chrome"}, state, link); err != nil {
		t.Fatal(err)
	}
	page := filepath.Join(state, "open.html")
	want := []string{"/usr/bin/google-chrome", "--app=" + fileURL("linux", page), "--user-data-dir=" + filepath.Join(state, "window"),
		"--no-first-run", "--no-default-browser-check", "--window-size=" + WindowSize, "--password-store=basic"}
	if len(f.started) != 1 || !reflect.DeepEqual(f.started[0], want) {
		t.Fatalf("started %q, want %q", f.started, want)
	}
	// A command line can be read by every user of the machine: it never holds the token.
	if strings.Contains(strings.Join(f.started[0], " "), "secret-token-value") {
		t.Fatalf("the token is on the command line: %q", f.started[0])
	}
	body, err := os.ReadFile(page)
	if err != nil || !strings.Contains(string(body), `http-equiv="refresh"`) || !strings.Contains(string(body), "token=secret-token-value") {
		t.Fatalf("the page: %s (%v)", body, err)
	}
	if runtime.GOOS != "windows" {
		if info, _ := os.Stat(page); info.Mode().Perm() != 0o600 {
			t.Errorf("the page is %o, want 600", info.Mode().Perm())
		}
	}
	// The browser keeps the size the user gives the window: the first size goes only to a new profile.
	if err := os.Mkdir(filepath.Join(state, "window"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := m.Window(&Chromium{Name: "Google Chrome", Path: "/usr/bin/google-chrome"}, state, link); err != nil {
		t.Fatal(err)
	}
	if again := strings.Join(f.started[1], " "); strings.Contains(again, "--window-size") {
		t.Errorf("a profile that exists got a size: %s", again)
	}
}

func TestEachSystemStartsTheWindowItsOwnWay(t *testing.T) {
	var f fake
	mac := f.machine("darwin", "/Users/ada")
	got := mac.windowCommand(&Chromium{Name: "Google Chrome", Path: "/Applications/Google Chrome.app"}, "file:///s/open.html", "/s/window")
	want := []string{"open", "-n", "-a", "/Applications/Google Chrome.app", "--args", "--app=file:///s/open.html",
		"--user-data-dir=/s/window", "--no-first-run", "--no-default-browser-check", "--window-size=" + WindowSize}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("macOS: %q, want %q", got, want)
	}
	windows := f.machine("windows", `C:\Users\ada`)
	edge := `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`
	got = windows.windowCommand(&Chromium{Name: "Microsoft Edge", Path: edge}, "file:///C:/s/open.html", `C:\s\window`)
	want = []string{edge, "--app=file:///C:/s/open.html", `--user-data-dir=C:\s\window`, "--no-first-run", "--no-default-browser-check", "--window-size=" + WindowSize}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("Windows: %q, want %q", got, want)
	}
}

// A snap reads no hidden folder of the home folder (~/.local): its files go in the snap's own.
func TestASnapGetsItsFilesInItsOwnFolder(t *testing.T) {
	home := t.TempDir()
	state := filepath.Join(home, ".local", "state", "forge", "dash")
	var f fake
	m := f.machine("linux", home)
	if err := m.Window(&Chromium{Name: "Chromium", Path: "/snap/bin/chromium", Snap: "chromium"}, state, "http://127.0.0.1:8766/?token=t"); err != nil {
		t.Fatal(err)
	}
	dir := filepath.Join(home, "snap", "chromium", "common", "forge-dash")
	args := strings.Join(f.started[0], " ")
	if !strings.Contains(args, "--app="+fileURL("linux", filepath.Join(dir, "open.html"))) || !strings.Contains(args, "--user-data-dir="+filepath.Join(dir, "window")) {
		t.Fatalf("started %s, want the page and the profile in %s", args, dir)
	}
	if _, err := os.Stat(filepath.Join(dir, "open.html")); err != nil {
		t.Fatal(err)
	}

	// Ubuntu's Firefox, the default browser, is a snap too: a tab's page goes in its folder.
	f = fake{mime: "firefox_firefox.desktop", files: files("/snap/firefox")}
	m = f.machine("linux", home)
	if err := m.Tab(state, "http://127.0.0.1:8766/?token=t"); err != nil {
		t.Fatal(err)
	}
	want := []string{"xdg-open", fileURL("linux", filepath.Join(home, "snap", "firefox", "common", "forge-dash", "open.html"))}
	if !reflect.DeepEqual(f.started[0], want) {
		t.Fatalf("started %q, want %q", f.started[0], want)
	}
}

func TestAFolderMayHaveAnyName(t *testing.T) {
	for _, c := range []struct{ goos, path, want string }{
		{"linux", "/home/ada/.local/state/forge/dash/open.html", "file:///home/ada/.local/state/forge/dash/open.html"},
		{"linux", "/home/Zoë Łukasz/C#/50%/open.html", "file:///home/Zo%C3%AB%20%C5%81ukasz/C%23/50%25/open.html"},
		{"windows", `C:\Users\Zoë\open.html`, "file:///C:/Users/Zo%C3%AB/open.html"},
	} {
		if got := fileURL(c.goos, c.path); got != c.want {
			t.Errorf("%s on %s: %s, want %s", c.path, c.goos, got, c.want)
		}
	}
}

func TestATabOpensThePageInTheDefaultBrowser(t *testing.T) {
	state := t.TempDir()
	page := filepath.Join(state, "open.html")
	list := string(os.PathListSeparator) // $BROWSER is a list, as PATH is
	cases := []struct {
		goos string
		vars map[string]string
		want []string
	}{
		{"linux", nil, []string{"xdg-open", fileURL("linux", page)}},
		{"linux", map[string]string{"BROWSER": "firefox --new-window %s"}, []string{"firefox", "--new-window", fileURL("linux", page)}},
		{"linux", map[string]string{"BROWSER": list + "/usr/bin/w3m" + list}, []string{"/usr/bin/w3m", fileURL("linux", page)}},
		{"darwin", nil, []string{"open", fileURL("darwin", page)}},
		{"windows", nil, []string{"rundll32", "url.dll,FileProtocolHandler", "file:///" + filepath.ToSlash(page)}},
	}
	for _, c := range cases {
		f := fake{vars: c.vars, mime: "firefox.desktop"} // Firefox, no snap
		if err := f.machine(c.goos, "/home/ada").Tab(state, "http://127.0.0.1:8766/?token=t"); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(f.started[0], c.want) {
			t.Errorf("%s %v: started %q, want %q", c.goos, c.vars, f.started[0], c.want)
		}
	}
}

func TestOnlyAnAddressOfAnotherSiteOpens(t *testing.T) {
	for _, address := range []string{
		"https://github.com/Giamme/forge/pull/354",
		"http://example.com/a?b=c#d",
		"HTTPS://EXAMPLE.COM/",
	} {
		if _, err := Outside(address); err != nil {
			t.Errorf("%s: %v", address, err)
		}
	}
	for _, address := range []string{
		"", "file:///etc/passwd", "javascript:alert(1)", "ftp://example.com/", "https://", "//example.com/a",
		"https://user:secret@example.com/", "https://example.com/a b", "vscode://file/etc/passwd",
		"https://example.com/" + strings.Repeat("a", MaxAddress),
	} {
		if _, err := Outside(address); !errors.Is(err, ErrAddress) {
			t.Errorf("%q opened (%v)", address, err)
		}
	}
	var f fake
	if err := f.machine("darwin", "/Users/ada").OpenURL("https://github.com/Giamme/forge"); err != nil {
		t.Fatal(err)
	}
	if err := f.machine("windows", `C:\Users\ada`).OpenURL("https://github.com/Giamme/forge"); err != nil {
		t.Fatal(err)
	}
	if err := f.machine("linux", "/home/ada").OpenURL("file:///etc/passwd"); !errors.Is(err, ErrAddress) {
		t.Fatalf("a file opened: %v", err)
	}
	want := [][]string{{"open", "https://github.com/Giamme/forge"}, {"rundll32", "url.dll,FileProtocolHandler", "https://github.com/Giamme/forge"}}
	if !reflect.DeepEqual(f.started, want) {
		t.Fatalf("started %q, want %q", f.started, want)
	}
}

func TestAShotRunsTheProgramInsideAMacApp(t *testing.T) {
	c := &Chromium{Name: "Google Chrome", Path: "/Applications/Google Chrome.app"}
	if got := c.Program("darwin"); got != filepath.Join("/Applications/Google Chrome.app", "Contents", "MacOS", "Google Chrome") {
		t.Errorf("darwin: %s", got)
	}
	if got := (&Chromium{Path: "/usr/bin/chromium"}).Program("linux"); got != "/usr/bin/chromium" {
		t.Errorf("linux: %s", got)
	}
}

func TestAPictureIsThereWhenItIsWrittenHoweverLongTheBrowserTakesToEnd(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the stand-in browser is a shell script")
	}
	if _, err := exec.LookPath("sh"); err != nil {
		t.Skip("no sh")
	}
	dir := t.TempDir()
	program := filepath.Join(dir, "chrome")
	script := "#!/bin/sh\ntrap '' TERM\nfor a in \"$@\"; do case \"$a\" in --screenshot=*) echo PNG > \"${a#--screenshot=}\"; echo \"4 bytes written to file ${a#--screenshot=}\" >&2;; esac; done\nsleep 60\n"
	if err := os.WriteFile(program, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	out := filepath.Join(dir, "out.png")
	started := time.Now()
	if err := (Machine{OS: runtime.GOOS}).Screenshot(context.Background(), &Chromium{Name: "Chrome", Path: program}, Shot{Page: filepath.Join(dir, "a.html"), Width: 800, Height: 600, Out: out}); err != nil {
		t.Fatal(err)
	}
	if took := time.Since(started); took > 30*time.Second {
		t.Errorf("it waited %v for a browser that had written its picture", took)
	}
	if data, _ := os.ReadFile(out); string(data) != "PNG\n" {
		t.Errorf("wrote %q", data)
	}
}
