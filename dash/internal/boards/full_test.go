package boards

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/browser"
)

// TestMain lets this program stand in for the browser of the full check: it opens the page it is given as one does, says what it
// is told to say, and stays until it is ended.
func TestMain(m *testing.M) {
	if says := os.Getenv("FORGE_TEST_PAGE_SAYS"); says != "" {
		standIn(os.Args[len(os.Args)-1], says)
	}
	os.Exit(m.Run())
}

func standIn(address, says string) {
	page, _ := url.Parse(address)
	if says != "nothing" && page != nil {
		told := page.ResolveReference(&url.URL{Path: "~told"})
		if answer, err := http.Post(told.String(), "application/json", strings.NewReader(says)); err == nil {
			_ = answer.Body.Close()
		}
	}
	time.Sleep(time.Minute)
	os.Exit(0)
}

// pageSays is a computer whose browser has the page of the check say something.
func pageSays(t *testing.T, says string) browser.Machine {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("the stand-in browser is started by a shell script")
	}
	if _, err := exec.LookPath("sh"); err != nil {
		t.Skip("no sh")
	}
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	program := filepath.Join(dir, "chrome")
	if err := os.WriteFile(program, []byte("#!/bin/sh\nexec '"+self+"' \"$@\"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("FORGE_TEST_PAGE_SAYS", says)
	return machine(program)
}

func TestTheFullCheckSaysWhatThePageFound(t *testing.T) {
	dir, _, err := New(filepath.Join(t.TempDir(), "design", "boards"), "Shop")
	if err != nil {
		t.Fatal(err)
	}
	m := pageSays(t, `{"drawn": 2, "system_only": true, "score": {"word": "In good order", "text": "All of it."}, "findings": [
	  {"id": "abcde", "kind": "words", "title": "Hard to read", "text": "2 to 1.", "grave": true, "frames": ["home"], "file": "frames/home.html", "at": [".lead"], "as": "dark"}]}`)
	full, err := CheckFull(context.Background(), m, dir, true)
	if err != nil {
		t.Fatal(err)
	}
	if full.Browser != "chrome" || full.Drawn != 2 || !full.SystemOnly || full.Score.Word != "In good order" || len(full.Findings) != 1 {
		t.Fatalf("%+v", full)
	}
	b, _ := Read(dir)
	if got := full.Findings[0].Problem(b).String(); got != "frames/home.html .lead (dark): Hard to read. 2 to 1." {
		t.Errorf("%q", got)
	}
	// Where only one of the frames of a page has it, that one is named.
	b.Frames = append(b.Frames, Frame{ID: "phone", File: "frames/home.html"})
	if got := full.Findings[0].Problem(b).String(); got != "frames/home.html .lead (on home, dark): Hard to read. 2 to 1." {
		t.Errorf("%q", got)
	}
	// One of the page itself names no frame, and none is told.
	if got := (Finding{File: "frames/home.html", At: []string{".row"}, Title: "Drawn again", Text: "3 times."}).Problem(b).String(); got != "frames/home.html .row: Drawn again. 3 times." {
		t.Errorf("a finding with no frame says %q", got)
	}
}

func TestAFullCheckThatComesToNothingSaysWhy(t *testing.T) {
	dir, _, err := New(t.TempDir(), "Shop")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := CheckFull(context.Background(), machine(""), dir, false); !errors.Is(err, ErrNoBrowserToCheck) {
		t.Errorf("no browser: %v", err)
	}
	if _, err := CheckFull(context.Background(), pageSays(t, `{"error": "no such thing"}`), dir, false); err == nil || !strings.Contains(err.Error(), "no such thing") {
		t.Errorf("a page that broke: %v", err)
	}
	// A page that never says a word, and a browser that ends at once.
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	if _, err := CheckFull(ctx, pageSays(t, "nothing"), dir, false); !errors.Is(err, errNoAnswer) {
		t.Errorf("a silent page: %v", err)
	}
	program, _ := fakeBrowser(t)
	if _, err := CheckFull(context.Background(), machine(program), dir, false); err == nil || !strings.Contains(err.Error(), "could not show the page") {
		t.Errorf("a browser that ends: %v", err)
	}
}

// open gets a page of the bench, and answers its status and what it says.
func open(t *testing.T, address string) (int, string) {
	t.Helper()
	answer, err := http.Get(address)
	if err != nil {
		t.Fatal(err)
	}
	defer answer.Body.Close()
	said, _ := io.ReadAll(answer.Body)
	return answer.StatusCode, string(said)
}

func TestTheBenchServesTheBoardAndNothingBeside(t *testing.T) {
	project := t.TempDir()
	boards := filepath.Join(project, "design", "boards")
	system := filepath.Join(project, "design", "system")
	if _, _, err := NewSystem(system, "Ours"); err != nil {
		t.Fatal(err)
	}
	dir, _, err := New(boards, "Shop")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := New(boards, "Shop two"); err != nil {
		t.Fatal(err)
	}
	write(t, project, "secret.css", "a {}")
	write(t, dir, ".hidden.css", "a {}")
	b, _ := Read(dir)
	s, err := newBench(dir, b)
	if err != nil {
		t.Fatal(err)
	}
	defer s.close()
	for path, want := range map[string]string{
		"bench.html":   "bench.js",
		"doc/board.js": "class Board",
		"~kit/css.js":  "export",
		"~project/design/boards/shop/frames/home.html":          "<title>",
		"~project/design/system/tokens.css":                     ":root",
		"~files/read?folder=design/boards&path=shop/board.json": `forge_design_board`,
		"~files/list?folder=design/boards&path=shop&deep=1":     `"href":"~project/design/boards/shop/frames/home.html"`,
		"~files/list?folder=design/system&path=&deep=1":         `"path":"tokens.css"`,
	} {
		if status, said := open(t, s.base+path); status != http.StatusOK || !strings.Contains(said, want) {
			t.Errorf("%s: %d %.200q", path, status, said)
		}
	}
	for _, path := range []string{
		"~project/design/boards/shop-two/board.json",
		"~project/design/boards/shop/.hidden.css",
		"~project/design/boards/shop/../../../secret.css",
		"~project/design/boards/shop/%2e%2e/%2e%2e/%2e%2e/secret.css",
		"~project/secret.css",
		"~files/list?folder=design/boards&path=&deep=1",
		"~files/read?folder=design/boards&path=shop-two/board.json",
		"~files/read?folder=.&path=secret.css",
		"~files/read?folder=design/boards&path=shop/../../../secret.css",
		"nothing.js",
	} {
		if status, said := open(t, s.base+path); status == http.StatusOK {
			t.Errorf("%s: %d %.200q", path, status, said)
		}
	}
	// Without the key, or by another name of this computer, there is nothing.
	at, _ := url.Parse(s.base)
	if status, _ := open(t, "http://"+at.Host+"/bench.html"); status != http.StatusNotFound {
		t.Errorf("without the key: %d", status)
	}
	if status, _ := open(t, strings.Replace(s.base, "127.0.0.1", "localhost", 1)+"bench.html"); status != http.StatusNotFound {
		t.Errorf("by another name: %d", status)
	}
}

func TestTheBenchOfADesignSystemHasTheBoardsThatUseIt(t *testing.T) {
	project := t.TempDir()
	system := filepath.Join(project, "design", "system")
	if _, _, err := NewSystem(system, "Ours"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := New(filepath.Join(project, "design", "boards"), "Shop"); err != nil {
		t.Fatal(err)
	}
	b, _ := Read(system)
	s, err := newBench(system, b)
	if err != nil {
		t.Fatal(err)
	}
	defer s.close()
	if s.name != SystemFolder {
		t.Errorf("it is called %s", s.name)
	}
	if _, said := open(t, s.base+"~files/list?folder=design/boards&path="); !strings.Contains(said, `"path":"shop"`) {
		t.Errorf("the boards: %s", said)
	}
}

func TestAShotInALookIsServedWithWhatWearsIt(t *testing.T) {
	program, argsFile := fakeBrowser(t)
	dir, _, err := New(filepath.Join(t.TempDir(), "design", "boards"), "Phone")
	if err != nil {
		t.Fatal(err)
	}
	write(t, dir, "more.css", `:root[data-density="compact"] { --space-4: 10px }`)
	args := func() string {
		data, _ := os.ReadFile(argsFile)
		_ = os.Remove(argsFile)
		return string(data)
	}
	if _, err := Shot(context.Background(), machine(program), dir, "home", "", 1); err != nil {
		t.Fatal(err)
	}
	if said := args(); !strings.Contains(said, "preferredColorScheme=1") || !strings.Contains(said, "file://") {
		t.Errorf("a plain shot is the page in the light: %s", said)
	}
	picture, err := ShotIn(context.Background(), machine(program), dir, "home", "", 1, Shown{Scheme: "dark", Modes: map[string]string{"density": "compact"}})
	if err != nil || picture.Scheme != "dark" || picture.Modes["density"] != "compact" {
		t.Fatalf("%+v %v", picture, err)
	}
	if said := args(); !strings.Contains(said, "preferredColorScheme=0") || !strings.Contains(said, "wear=density%3Dcompact%26dark") || !strings.Contains(said, "EXCLUDE 127.0.0.1") {
		t.Errorf("in a look: %s", said)
	}
	if _, err := ShotIn(context.Background(), machine(program), dir, "home", "", 1, Shown{Modes: map[string]string{"density": "compcat"}}); err == nil || !strings.Contains(err.Error(), "compcat") {
		t.Errorf("a mode that no sheet knows: %v", err)
	}
	// A frame that says its modes shows them without being asked, and what is asked goes before that.
	write(t, dir, BoardName, `{"forge_design_board": 1, "name": "Phone", "frames": [
	  {"id": "home", "title": "Home", "file": "frames/home.html", "x": 0, "y": 0, "width": 390, "height": 844, "modes": {"scheme": "dark", "density": "compact"}}]}`)
	if picture, err := Shot(context.Background(), machine(program), dir, "home", "", 1); err != nil || picture.Scheme != "dark" || picture.Modes["density"] != "compact" {
		t.Errorf("its own: %+v %v", picture, err)
	}
	if picture, err := ShotIn(context.Background(), machine(program), dir, "home", "", 1, Shown{Scheme: "light"}); err != nil || picture.Scheme != "light" {
		t.Errorf("asked: %+v %v", picture, err)
	}
}

func TestAPageGetsTheScriptInItsHead(t *testing.T) {
	for page, want := range map[string]string{
		"<!doctype html><html><head lang=x><title>A</title>": `<!doctype html><html><head lang=x><script type="module" src="http://a/?b=1&amp;c=2"></script><title>A</title>`,
		"<header>A</header>": `<header>A</header><script type="module" src="http://a/?b=1&amp;c=2"></script>`,
	} {
		if got := string(withScript([]byte(page), "http://a/?b=1&c=2")); got != want {
			t.Errorf("%s", got)
		}
	}
}
