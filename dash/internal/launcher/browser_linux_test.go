package launcher

import (
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// fileURL is the address of a page on this computer, a folder's own signs written as an address has them.
func fileURL(path string) string { return (&url.URL{Scheme: "file", Path: path}).String() }

// recorder is a program that writes the arguments it was started with to a file, for a test to read.
func recorder(t *testing.T) (program string, read func() []string) {
	t.Helper()
	dir := t.TempDir()
	saw := filepath.Join(dir, "args")
	program = filepath.Join(dir, "browser")
	script := "#!/bin/sh\ncd \"${0%/*}\" && printf '%s\\n' \"$@\" > args.tmp && mv args.tmp args\n"
	if err := os.WriteFile(program, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	return program, func() []string {
		for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
			if data, err := os.ReadFile(saw); err == nil {
				return strings.Split(strings.TrimSpace(string(data)), "\n")
			}
		}
		t.Fatal("the browser was not started")
		return nil
	}
}

// The app opens in a window of its own: a browser's --app window, on a profile of the app's own. A
// command line can be read by every user of the machine: the browser gets a page that only this user
// can read, never the link with the token.
func TestOpenShowsTheAppInAWindowOfItsOwn(t *testing.T) {
	program, read := recorder(t)
	t.Setenv("FORGE_DASH_CHROME", program)
	state := t.TempDir()
	o := Options{StateDir: state, Stderr: io.Discard}
	o.show(link)
	args := read()
	page := filepath.Join(state, "open.html")
	want := []string{"--app=" + fileURL(page), "--user-data-dir=" + filepath.Join(state, "window"), "--no-first-run"}
	for i, arg := range want {
		if i >= len(args) || args[i] != arg {
			t.Fatalf("the browser was given %q, want it to start with %q", args, want)
		}
	}
	if strings.Contains(strings.Join(args, " "), "secret-token-value") {
		t.Fatalf("the token is on the command line: %q", args)
	}
	info, err := os.Stat(page)
	if err != nil {
		t.Fatal(err)
	}
	if mode := info.Mode().Perm(); mode != 0o600 {
		t.Errorf("the page is %o, want 600", mode)
	}
	body, _ := os.ReadFile(page)
	// html/template writes the link's & and # as they are in an attribute, and the token as it is.
	if !strings.Contains(string(body), `http-equiv="refresh"`) || !strings.Contains(string(body), "token=secret-token-value") {
		t.Errorf("the page: %s", body)
	}
}

// --tab, or a browser FORGE_DASH_CHROME does not name: a tab of the default browser, given the page.
func TestOpenShowsTheAppInATab(t *testing.T) {
	for _, c := range []struct {
		name   string
		tab    bool
		chrome string
		said   string
	}{
		{"--tab", true, "", ""},
		{"FORGE_DASH_CHROME names nothing", false, "/nowhere/chrome", "FORGE_DASH_CHROME names no program: opening a browser tab instead"},
	} {
		t.Run(c.name, func(t *testing.T) {
			program, read := recorder(t)
			t.Setenv("BROWSER", program)
			t.Setenv("FORGE_DASH_CHROME", c.chrome)
			state := t.TempDir()
			var said strings.Builder
			o := Options{StateDir: state, Stderr: &said, Tab: c.tab}
			o.show(link)
			if got := read(); len(got) != 1 || got[0] != fileURL(filepath.Join(state, "open.html")) {
				t.Fatalf("the browser was given %q, want the page", got)
			}
			if c.said != "" && !strings.Contains(said.String(), c.said) {
				t.Errorf("said %q, want %q", said.String(), c.said)
			}
		})
	}
}

// A browser that gives up at once, for want of a display or of a browser that the system knows, is told of, and the next way is
// tried. What $BROWSER names may end with any code: explorer.exe on WSL always ends with 1.
func TestOpenSaysWhenABrowserGivesUp(t *testing.T) {
	gives := func(name, code string) string {
		path := filepath.Join(t.TempDir(), name)
		if err := os.WriteFile(path, []byte("#!/bin/sh\nexit "+code+"\n"), 0o700); err != nil {
			t.Fatal(err)
		}
		return path
	}
	noTab := "could not open a browser (xdg-open: exit status 3): use the link above"
	for _, c := range []struct {
		name, chrome, browser string
		tab                   bool
		said                  string
	}{
		{"a tab", "", "", true, noTab},
		{"a window, then a tab", gives("chrome", "1"), "", false, "could not open a window of chrome (chrome: exit status 1): opening a browser tab instead\n" + noTab},
		{"the one of $BROWSER", "", gives("explorer.exe", "1"), true, ""},
		{"a window that opened", gives("chrome", "0"), "", false, ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Setenv("PATH", filepath.Dir(gives("xdg-open", "3"))+string(os.PathListSeparator)+os.Getenv("PATH"))
			t.Setenv("BROWSER", c.browser)
			t.Setenv("FORGE_DASH_CHROME", c.chrome)
			var said strings.Builder
			o := Options{StateDir: t.TempDir(), Stderr: &said, Tab: c.tab}
			o.show(link)
			if got := strings.ReplaceAll(strings.TrimSpace(said.String()), "forge dash: ", ""); got != c.said {
				t.Errorf("said %q, want %q", got, c.said)
			}
		})
	}
}

func TestTheTabIsWantedByTheFlagOrTheVariable(t *testing.T) {
	t.Setenv("FORGE_DASH_BROWSER", "")
	if TabWanted(false) || !TabWanted(true) {
		t.Fatal("the flag decides")
	}
	t.Setenv("FORGE_DASH_BROWSER", " Tab ")
	if !TabWanted(false) {
		t.Fatal("FORGE_DASH_BROWSER=tab wants a tab")
	}
	if !BrowserWanted(false) && os.Getenv("DISPLAY") != "" {
		t.Fatal("a tab is a browser")
	}
}
